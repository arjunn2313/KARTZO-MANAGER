"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { shiftDays } from "@/lib/dashboard";
import { bumpCode } from "@/lib/orders";
import { lookupPincode } from "@/lib/pincode";
import { quickOrderSchema, type PhoneOrder, type QuickOrderInput, type QuickOrderResult } from "@/lib/quick-order";
import { codFeeFor, parseSlabs, shippingFor } from "@/lib/shipping";
import { isValidPhone, isValidPin, normalizePhone, normalizePin, todayIST } from "@/lib/validation";

type Supabase = Awaited<ReturnType<typeof requireUser>>;

export type BulkResult = { ok: boolean; message: string };
export type CreateOrderResult =
  | { ok: true; orderCode: string; message: string }
  | { ok: false; message: string; field?: string };

/* ---------------- shared pieces ---------------- */

const money = z.number({ error: "Enter a number" }).int("Whole rupees only").min(0, "Can't be negative");
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v));

const itemsSchema = z
  .array(z.object({ product_id: z.uuid("Choose a product"), qty: z.number().int().min(1).max(50) }))
  .min(1, "Add at least one product")
  .max(10);

const customerShape = {
  customer_name: z.string().trim().min(1, "Customer name is required").max(120),
  phone: z.string().transform(normalizePhone).refine(isValidPhone, "Phone must be a 10-digit mobile number"),
  address: z.string().trim().min(5, "Address is required").max(500),
  pincode: z.string().transform(normalizePin).refine(isValidPin, "PIN code must be 6 digits"),
};

/** Optional order ID typed by hand (e.g. KZT2395 for a late-entered Sunday order). Blank = automatic. */
const orderCode = z
  .string()
  .trim()
  .toUpperCase()
  .max(20, "Order ID is too long")
  .refine((v) => v === "" || /^[A-Z0-9][A-Z0-9-]*$/.test(v), "Order ID can only have letters, numbers and -")
  .transform((v) => (v === "" ? null : v));

/** Returns the codes from the list that already belong to another order. */
async function takenCodes(supabase: Supabase, codes: string[], exceptId?: string) {
  if (!codes.length) return [];
  let q = supabase.from("orders").select("order_code").in("order_code", codes);
  if (exceptId) q = q.neq("id", exceptId);
  const { data } = await q;
  return (data ?? []).map((r) => r.order_code as string);
}

const takenBy = z.enum(["staff", "owner", "website"]).optional().default("staff");

function friendly(message: string): { message: string; field?: string } {
  if (message.includes("taken_by")) return { message: "Run DATABASE-UPDATE-13.sql in Supabase first" };
  if (message.includes("orders_order_code_key"))
    return { message: "This order ID is already used on another order", field: "order_code" };
  if (message.includes("orders_tracking_id_key"))
    return { message: "This tracking ID is already used on another order", field: "tracking_id" };
  if (message.includes("create_orders") || message.includes("replace_order_items") || message.includes("order_items"))
    return { message: "Run DATABASE-UPDATE-5.sql in Supabase first" };
  return { message };
}

/** Looks up cost + normal price for each item, so saved orders keep today's numbers. */
async function priceItems(
  supabase: Supabase,
  items: { product_id: string; qty: number }[],
  mode: "paid" | "cod",
) {
  const ids = [...new Set(items.map((i) => i.product_id))];
  const { data, error } = await supabase.from("products").select("id, cost, price_paid, price_cod").in("id", ids);
  if (error) throw new Error(error.message);
  const byId = new Map(data.map((p) => [p.id, p]));
  return items.map((i) => {
    const p = byId.get(i.product_id);
    if (!p) throw new Error("A product in this order no longer exists");
    return {
      product_id: i.product_id,
      qty: i.qty,
      unit_cost: p.cost,
      unit_price: mode === "paid" ? p.price_paid : p.price_cod,
    };
  });
}

/* ---------------- Create one order ---------------- */

const orderSchema = z
  .object({
    order_date: z.iso.date("Pick a date"),
    order_code: orderCode.optional(),
    ...customerShape,
    items: itemsSchema,
    order_type: z.enum(["normal", "replacement"]),
    payment_mode: z.enum(["paid", "cod"]),
    order_value: money,
    advance_paid: money,
    courier_id: z.uuid("Choose a courier"),
    shipping_cost: money,
    rto_charge: money,
    cod_fee: money,
    tracking_id: optionalText(40).transform((v) => (v ? v.toUpperCase() : v)),
    status: z.enum(["new", "dispatched"]),
    notes: optionalText(500),
    taken_by: takenBy,
  })
  .refine((o) => o.advance_paid <= o.order_value, {
    message: "Advance can't be more than the order value",
    path: ["advance_paid"],
  });

export type CreateOrderInput = z.input<typeof orderSchema>;

export async function createOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
  const supabase = await requireUser();
  const parsed = orderSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, message: issue?.message ?? "Check the form", field: issue?.path[0]?.toString() };
  }
  const code0 = parsed.data.order_code;
  if (code0 && (await takenCodes(supabase, [code0])).length)
    return { ok: false, message: `Order ID ${code0} is already used. Leave it blank for an automatic one.`, field: "order_code" };
  try {
    const items = await priceItems(supabase, parsed.data.items, parsed.data.payment_mode);
    const { data, error } = await supabase.rpc("create_orders", { payload: [{ ...parsed.data, items }] });
    if (error) return { ok: false, ...friendly(error.message) };
    const code = (data as string[])[0];
    refresh();
    return { ok: true, orderCode: code, message: `Order ${code} saved` };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

/** Past orders for a phone number, to flag repeat customers / duplicates. */
export async function findOrdersByPhone(rawPhone: string) {
  const supabase = await requireUser();
  const phone = normalizePhone(rawPhone);
  if (!isValidPhone(phone)) return [];
  const { data } = await supabase
    .from("orders")
    .select("order_code, order_date, customer_name, status")
    .eq("phone", phone)
    .order("order_date", { ascending: false })
    .limit(5);
  return data ?? [];
}

/* ---------------- Bulk create (WhatsApp paste) ---------------- */

const bulkRowSchema = z
  .object({
    ...customerShape,
    items: itemsSchema,
    kind: z.enum(["cod", "paid", "replacement"]),
    order_value: z.number().int().min(0),
    advance_paid: z.number().int().min(0),
    tracking_id: z
      .string()
      .trim()
      .toUpperCase()
      .refine((v) => v === "" || /^[A-Z0-9-]{6,25}$/.test(v), "Check the tracking ID")
      .optional()
      .default(""),
    taken_by: takenBy,
  })
  .refine((r) => r.advance_paid <= r.order_value, { message: "Advance more than value", path: ["advance_paid"] });

const bulkSchema = z.object({
  order_date: z.iso.date(),
  first_code: orderCode.optional(),
  courier_id: z.uuid("Choose a courier"),
  status: z.enum(["new", "dispatched"]),
  /** orders that came with a tracking ID are saved as Dispatched */
  tracked_dispatched: z.boolean().optional().default(true),
  rows: z.array(bulkRowSchema).min(1, "Nothing to save").max(300),
});

export type BulkCreateInput = z.input<typeof bulkSchema>;
export type BulkCreateResult = { ok: true; codes: string[] } | { ok: false; message: string; row?: number };

export async function createOrdersBulk(input: BulkCreateInput): Promise<BulkCreateResult> {
  const supabase = await requireUser();
  const parsed = bulkSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const rowIdx = issue?.path[0] === "rows" ? Number(issue.path[1]) : undefined;
    return {
      ok: false,
      message: (rowIdx !== undefined ? `Order ${rowIdx + 1}: ` : "") + (issue?.message ?? "Check the orders"),
      row: rowIdx,
    };
  }
  const { order_date, first_code, courier_id, status, tracked_dispatched, rows } = parsed.data;

  // tracking IDs must be unique: within this paste and against saved orders
  const tracks = rows.map((r) => r.tracking_id).filter(Boolean);
  const dupInPaste = tracks.find((t, i) => tracks.indexOf(t) !== i);
  if (dupInPaste) return { ok: false, message: `Tracking ID ${dupInPaste} is on two orders in this paste` };
  if (tracks.length) {
    const { data: used } = await supabase.from("orders").select("tracking_id, order_code").in("tracking_id", tracks);
    if (used?.length)
      return {
        ok: false,
        message: `Tracking ID already used: ${used.map((u) => `${u.tracking_id} (${u.order_code})`).join(", ")}`,
      };
  }

  // Manual numbering: first order gets first_code, the next ones count up from it
  let codes: (string | null)[] = rows.map(() => null);
  if (first_code) {
    const list = rows.map((_, i) => bumpCode(first_code, i));
    if (list.some((c) => !c)) return { ok: false, message: "First order ID must end in a number, like KZT2395" };
    codes = list;
    const taken = await takenCodes(supabase, list as string[]);
    if (taken.length)
      return {
        ok: false,
        message: `Order ID${taken.length > 1 ? "s" : ""} ${taken.join(", ")} already used. Pick a different starting ID or leave it blank.`,
      };
  }

  const { data: courier, error: cErr } = await supabase
    .from("couriers")
    .select("default_shipping_cost, shipping_cost_outside, default_rto_charge, cod_fee_slabs")
    .eq("id", courier_id)
    .single();
  if (cErr) return { ok: false, message: cErr.message };
  const rates = { ...courier, cod_fee_slabs: parseSlabs(courier.cod_fee_slabs) };

  try {
    const payload = [];
    for (const [idx, r] of rows.entries()) {
      const mode = r.kind === "paid" ? "paid" : "cod";
      const value = r.kind === "replacement" ? 0 : r.order_value;
      const advance = r.kind === "replacement" ? 0 : r.advance_paid;
      payload.push({
        order_date,
        order_code: codes[idx],
        customer_name: r.customer_name,
        phone: r.phone,
        address: r.address,
        pincode: r.pincode,
        order_type: r.kind === "replacement" ? "replacement" : "normal",
        payment_mode: mode,
        order_value: value,
        advance_paid: advance,
        courier_id,
        shipping_cost: shippingFor(rates, r.pincode),
        rto_charge: rates.default_rto_charge,
        cod_fee: r.kind === "cod" ? codFeeFor(rates.cod_fee_slabs, value - advance) : 0,
        status: r.tracking_id && tracked_dispatched ? "dispatched" : status,
        tracking_id: r.tracking_id || null,
        taken_by: r.taken_by,
        items: await priceItems(supabase, r.items, mode),
      });
    }
    // One database call = all or nothing, so a failure never leaves half the batch saved
    const { data, error } = await supabase.rpc("create_orders", { payload });
    if (error) return { ok: false, message: friendly(error.message).message };
    refresh();
    return { ok: true, codes: data as string[] };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

/** Earlier orders (last 60 days) for a list of phones, to flag duplicates before saving. */
export async function findRecentOrdersByPhones(phones: string[]) {
  const supabase = await requireUser();
  const clean = [...new Set(phones.map(normalizePhone).filter(isValidPhone))].slice(0, 300);
  if (!clean.length) return {} as Record<string, { order_code: string; order_date: string; status: string }[]>;
  const since = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
  const { data } = await supabase
    .from("orders")
    .select("phone, order_code, order_date, status")
    .in("phone", clean)
    .gte("order_date", since)
    .order("order_date", { ascending: false });
  const out: Record<string, { order_code: string; order_date: string; status: string }[]> = {};
  for (const o of data ?? []) (out[o.phone!] ??= []).push({ order_code: o.order_code, order_date: o.order_date, status: o.status });
  return out;
}

/* ---------------- Orders list: status + tracking ---------------- */

const idsSchema = z.array(z.uuid()).min(1, "Select at least one order").max(500);
const statusSchema = z.enum(["new", "dispatched", "delivered", "rto", "returned", "cancelled"]);

export async function updateOrderStatus(ids: string[], status: string): Promise<BulkResult> {
  const supabase = await requireUser();
  const idsParsed = idsSchema.safeParse(ids);
  const statusParsed = statusSchema.safeParse(status);
  if (!idsParsed.success || !statusParsed.success) return { ok: false, message: "Invalid selection" };

  const { error } = await supabase.from("orders").update({ status: statusParsed.data }).in("id", idsParsed.data);
  if (error) return { ok: false, message: error.message };

  // Anything that has left the warehouse needs a dispatch date (keeps an existing one)
  if (["dispatched", "delivered", "rto", "returned"].includes(statusParsed.data)) {
    await supabase.from("orders").update({ dispatch_date: todayIST() }).in("id", idsParsed.data).is("dispatch_date", null);
  }

  refresh();
  const n = idsParsed.data.length;
  return { ok: true, message: `${n} order${n > 1 ? "s" : ""} updated` };
}

const trackingSchema = z
  .array(
    z.object({
      id: z.uuid(),
      tracking_id: z
        .string()
        .trim()
        .toUpperCase()
        .max(40)
        .transform((v) => (v === "" ? null : v)),
    }),
  )
  .min(1)
  .max(500);

/** Saves tracking IDs. Orders still 'new' become 'dispatched' when markDispatched is true. */
export async function setTrackingIds(
  items: { id: string; tracking_id: string }[],
  markDispatched: boolean,
): Promise<BulkResult> {
  const supabase = await requireUser();
  const parsed = trackingSchema.safeParse(items);
  if (!parsed.success) return { ok: false, message: "Invalid tracking data" };

  const failed: string[] = [];
  for (const item of parsed.data) {
    const { error } = await supabase.from("orders").update({ tracking_id: item.tracking_id }).eq("id", item.id);
    if (error) failed.push(item.tracking_id ?? "(blank)");
  }

  if (markDispatched) {
    const ok = parsed.data.filter((i) => i.tracking_id && !failed.includes(i.tracking_id)).map((i) => i.id);
    if (ok.length) await supabase.from("orders").update({ status: "dispatched" }).in("id", ok).eq("status", "new");
  }

  refresh();
  if (failed.length)
    return { ok: false, message: `Already used on another order: ${failed.join(", ")}. The rest were saved.` };
  const n = parsed.data.length;
  return { ok: true, message: `Tracking saved for ${n} order${n > 1 ? "s" : ""}` };
}

/* ---------------- RTO / return details ---------------- */

const returnSchema = z.object({
  id: z.uuid(),
  status: z.enum(["rto", "returned"]),
  damaged: z.boolean(),
  refund_amount: z.number().int().min(0),
  return_shipping: z.number().int().min(0),
});

export async function saveReturnDetails(input: z.input<typeof returnSchema>): Promise<BulkResult> {
  const supabase = await requireUser();
  const parsed = returnSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the values" };
  const { id, status, ...details } = parsed.data;

  // 1) change status (database fills defaults), 2) save what you entered
  const { error: e1 } = await supabase.from("orders").update({ status }).eq("id", id);
  if (e1)
    return {
      ok: false,
      message: e1.message.includes("orders_status_check") ? "Run DATABASE-UPDATE-4.sql in Supabase first" : e1.message,
    };
  const { error: e2 } = await supabase
    .from("orders")
    .update({ ...details, return_shipping: status === "rto" ? 0 : details.return_shipping })
    .eq("id", id);
  if (e2) return { ok: false, message: e2.message };

  refresh();
  return { ok: true, message: status === "rto" ? "Marked as RTO" : "Marked as returned" };
}

/* ---------------- Edit order ---------------- */

const editSchema = z
  .object({
    id: z.uuid(),
    order_date: z.iso.date("Pick an order date"),
    order_code: z
      .string()
      .trim()
      .toUpperCase()
      .min(1, "Order ID can't be empty")
      .max(20, "Order ID is too long")
      .regex(/^[A-Z0-9][A-Z0-9-]*$/, "Order ID can only have letters, numbers and -"),
    dispatch_date: z.union([z.iso.date(), z.literal("")]).transform((v) => (v === "" ? null : v)),
    ...customerShape,
    items: z
      .array(
        z.object({
          product_id: z.uuid("Choose a product"),
          qty: z.number().int().min(1).max(50),
          unit_cost: money,
          unit_price: money,
        }),
      )
      .min(1, "Add at least one product")
      .max(10),
    order_type: z.enum(["normal", "replacement"]),
    payment_mode: z.enum(["paid", "cod"]),
    order_value: money,
    advance_paid: money,
    courier_id: z.uuid("Choose a courier"),
    shipping_cost: money,
    rto_charge: money,
    cod_fee: money,
    tracking_id: optionalText(40).transform((v) => (v ? v.toUpperCase() : v)),
    notes: optionalText(500),
    taken_by: takenBy,
  })
  .refine((o) => o.advance_paid <= o.order_value, {
    message: "Advance can't be more than the order value",
    path: ["advance_paid"],
  });

export type EditOrderInput = z.input<typeof editSchema>;

export async function updateOrder(input: EditOrderInput): Promise<BulkResult & { field?: string }> {
  const supabase = await requireUser();
  const parsed = editSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, message: issue?.message ?? "Check the form", field: issue?.path[0]?.toString() };
  }
  const { id, items, ...data } = parsed.data;

  if ((await takenCodes(supabase, [data.order_code], id)).length)
    return { ok: false, message: `Order ID ${data.order_code} is already used on another order`, field: "order_code" };

  const { error: e1 } = await supabase.rpc("replace_order_items", { p_order: id, items });
  if (e1) return { ok: false, ...friendly(e1.message) };

  const { error } = await supabase.from("orders").update(data).eq("id", id);
  if (error) return { ok: false, ...friendly(error.message) };

  refresh();
  return { ok: true, message: "Order updated" };
}

/** Change the order date of several orders at once (e.g. a whole paste saved with the wrong date). */
export async function setOrderDates(ids: string[], date: string): Promise<BulkResult> {
  const supabase = await requireUser();
  const idsParsed = idsSchema.safeParse(ids);
  const dateParsed = z.iso.date().safeParse(date);
  if (!idsParsed.success || !dateParsed.success) return { ok: false, message: "Pick a valid date" };
  const { error } = await supabase.from("orders").update({ order_date: dateParsed.data }).in("id", idsParsed.data);
  if (error) return { ok: false, message: error.message };
  refresh();
  const n = idsParsed.data.length;
  return { ok: true, message: `Date changed on ${n} order${n > 1 ? "s" : ""}` };
}

/* ---------------- Status by tracking IDs ---------------- */

export type TrackedOrder = {
  id: string;
  order_code: string;
  customer_name: string;
  tracking_id: string;
  status: string;
  payment_mode: string;
  cod_balance: number;
  order_date: string;
};

/** Looks up orders by a pasted list of tracking IDs. */
export async function findOrdersByTracking(ids: string[]): Promise<{ ok: true; orders: TrackedOrder[] } | { ok: false; message: string }> {
  const supabase = await requireUser();
  const parsed = z.array(z.string().trim().toUpperCase().min(4).max(40)).min(1, "Paste at least one tracking ID").max(1000).safeParse(ids);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the tracking IDs" };
  const unique = [...new Set(parsed.data)];
  const found: TrackedOrder[] = [];
  for (let i = 0; i < unique.length; i += 200) {
    const { data, error } = await supabase
      .from("orders")
      .select("id, order_code, customer_name, tracking_id, status, payment_mode, cod_balance, order_date")
      .in("tracking_id", unique.slice(i, i + 200));
    if (error) return { ok: false, message: error.message };
    found.push(...((data ?? []) as TrackedOrder[]));
  }
  return { ok: true, orders: found };
}

const byTrackingSchema = z.object({
  ids: idsSchema,
  status: z.enum(["dispatched", "delivered", "rto"]),
  damaged: z.boolean().optional().default(false),
});

/** Changes many orders at once (found by tracking ID). RTO can mark the products as damaged. */
export async function setStatusForOrders(input: z.input<typeof byTrackingSchema>): Promise<BulkResult> {
  const parsed = byTrackingSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid selection" };
  const { ids, status, damaged } = parsed.data;
  const r = await updateOrderStatus(ids, status);
  if (!r.ok) return r;
  if (status === "rto") {
    const supabase = await requireUser();
    const { error } = await supabase.from("orders").update({ damaged }).in("id", ids);
    if (error) return { ok: false, message: error.message };
  }
  const label = status === "delivered" ? "Delivered" : status === "rto" ? "RTO" : "Dispatched";
  return { ok: true, message: `${ids.length} order${ids.length > 1 ? "s" : ""} marked ${label}` };
}

/** Who took these orders: staff (paid per dispatched order) or you. */
export async function setTakenBy(ids: string[], who: "staff" | "owner"): Promise<BulkResult> {
  const supabase = await requireUser();
  const idsParsed = idsSchema.safeParse(ids);
  const whoParsed = z.enum(["staff", "owner"]).safeParse(who);
  if (!idsParsed.success || !whoParsed.success) return { ok: false, message: "Invalid selection" };
  const { error } = await supabase.from("orders").update({ taken_by: whoParsed.data }).in("id", idsParsed.data);
  if (error) return { ok: false, message: friendly(error.message).message };
  refresh();
  const n = idsParsed.data.length;
  return { ok: true, message: `${n} order${n > 1 ? "s" : ""} marked as taken by ${whoParsed.data === "owner" ? "you" : "staff"}` };
}

/* ---------------- Smart order form (same form as the staff link) ---------------- */

type CourierRow = { default_shipping_cost: number; shipping_cost_outside: number | null; default_rto_charge: number; cod_fee_slabs: unknown };

/** Turns smart-form orders into create_orders rows (prices and costs from the product list, shipping from the courier). */
async function quickPayload(supabase: Supabase, list: QuickOrderInput[]) {
  const orders = [];
  for (const [i, raw] of list.entries()) {
    const parsed = quickOrderSchema.safeParse(raw);
    const tag = list.length > 1 ? `Order ${i + 1}: ` : "";
    if (!parsed.success) throw new Error(tag + (parsed.error.issues[0]?.message ?? "Check the order"));
    const o = parsed.data;
    if (!lookupPincode(o.pincode)) throw new Error(`${tag}pincode ${o.pincode} doesn't exist`);
    if (!o.courier_id) throw new Error(`${tag}choose a courier`);
    orders.push(o);
  }
  const courierIds = [...new Set(orders.map((o) => o.courier_id!))];
  const { data: cs, error } = await supabase
    .from("couriers")
    .select("id, default_shipping_cost, shipping_cost_outside, default_rto_charge, cod_fee_slabs")
    .in("id", courierIds);
  if (error) throw new Error(error.message);
  const rates = new Map((cs as (CourierRow & { id: string })[]).map((c) => [c.id, { ...c, cod_fee_slabs: parseSlabs(c.cod_fee_slabs) }]));

  const today = todayIST();
  const payload = [];
  for (const o of orders) {
    const r = rates.get(o.courier_id!);
    if (!r) throw new Error("Courier not found");
    const replacement = o.order_type === "replacement";
    const mode = replacement ? "paid" : o.payment_mode;
    const value = replacement ? 0 : o.order_value;
    const advance = replacement ? 0 : mode === "paid" ? value : o.advance_paid;
    const items = (await priceItems(supabase, o.items, mode)).map((i) => (replacement ? { ...i, unit_price: 0 } : i));
    payload.push({
      order_date: today,
      customer_name: o.customer_name.toUpperCase(),
      phone: o.phone,
      address: o.address.toUpperCase(),
      pincode: o.pincode,
      order_type: o.order_type,
      payment_mode: mode,
      order_value: value,
      advance_paid: advance,
      courier_id: o.courier_id,
      shipping_cost: shippingFor(r, o.pincode),
      rto_charge: r.default_rto_charge,
      cod_fee: mode === "cod" ? codFeeFor(r.cod_fee_slabs, value - advance) : 0,
      status: "new",
      notes: o.notes || null,
      taken_by: o.taken_by ?? "owner",
      items,
    });
  }
  return payload;
}

/** Saves one order from the smart order form, by you (or for your staff). */
export async function createQuickOrder(input: QuickOrderInput): Promise<QuickOrderResult> {
  const r = await createQuickOrders([input]);
  return r.ok ? { ok: true, code: r.codes[0] } : r;
}

/** Saves several smart-form orders at once (all or nothing). */
export async function createQuickOrders(inputs: QuickOrderInput[]): Promise<{ ok: true; codes: string[] } | { ok: false; message: string }> {
  const supabase = await requireUser();
  if (!inputs.length) return { ok: false, message: "Nothing to save" };
  if (inputs.length > 200) return { ok: false, message: "Save at most 200 orders at a time" };
  try {
    const payload = await quickPayload(supabase, inputs);
    const { data, error } = await supabase.rpc("create_orders", { payload });
    if (error) return { ok: false, message: friendly(error.message).message };
    refresh();
    return { ok: true, codes: data as string[] };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

/** Earlier orders from this phone (last 30 days), for the smart order form. */
export async function phoneOrdersForForm(phone: string): Promise<PhoneOrder[]> {
  const supabase = await requireUser();
  if (!isValidPhone(phone)) return [];
  const { data } = await supabase
    .from("orders")
    .select("order_code, order_date, status")
    .eq("phone", phone)
    .gte("order_date", shiftDays(todayIST(), -30))
    .order("order_date", { ascending: false })
    .limit(5);
  return (data ?? []).map((r) => ({ code: r.order_code, date: r.order_date, status: r.status }));
}
