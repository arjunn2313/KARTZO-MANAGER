"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { saleFee } from "@/lib/digital";

export type Result = { ok: boolean; message: string };

const rupees = z.number({ error: "Enter an amount" }).int("Whole rupees only").min(0, "Can't be negative").max(100_000_000);

function friendly(m: string) {
  if (/dp_(products|sales|cash|wallet_readings)/.test(m) && /does not exist|schema cache/.test(m)) return "Run DATABASE-UPDATE-18.sql in Supabase first";
  if (m.includes("dp_products_name_key")) return "An ebook with this name already exists";
  if (m.includes("dp_sales_product_id_fkey")) return "This ebook has sales, so it can't be deleted. Turn it off instead.";
  return m;
}

/* ---------- sales ---------- */

const saleSchema = z.object({
  date: z.iso.date("Pick a date"),
  product_id: z.uuid("Pick an ebook"),
  qty: z.number().int().min(1, "At least 1 sale").max(1000),
  /** leave out to use the ebook's price */
  unit_price: rupees.optional(),
  note: z.string().trim().max(200).optional(),
});

/** Adds sales (one tap = 1 sale, or a count for the day). The platform fee is worked out from the ebook's fee %. */
export async function addSales(input: z.input<typeof saleSchema>): Promise<Result> {
  const supabase = await requireUser();
  const parsed = saleSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the sale" };
  const s = parsed.data;
  const { data: p, error: pErr } = await supabase.from("dp_products").select("name, price, fee_percent").eq("id", s.product_id).single();
  if (pErr) return { ok: false, message: friendly(pErr.message) };
  const price = s.unit_price ?? p.price;
  const { error } = await supabase.from("dp_sales").insert({
    date: s.date,
    product_id: s.product_id,
    qty: s.qty,
    unit_price: price,
    fee: saleFee(price, s.qty, Number(p.fee_percent)),
    note: s.note || null,
  });
  if (error) return { ok: false, message: friendly(error.message) };
  refresh();
  return { ok: true, message: `+${s.qty} ${p.name} sale${s.qty === 1 ? "" : "s"} saved` };
}

export async function deleteSale(id: string): Promise<Result> {
  const supabase = await requireUser();
  if (!z.uuid().safeParse(id).success) return { ok: false, message: "Invalid sale" };
  const { error } = await supabase.from("dp_sales").delete().eq("id", id);
  if (error) return { ok: false, message: friendly(error.message) };
  refresh();
  return { ok: true, message: "Sale removed" };
}

/* ---------- ebooks ---------- */

const productSchema = z.object({
  id: z.uuid().nullable(),
  name: z.string().trim().min(2, "Enter the ebook's name").max(120),
  price: rupees,
  fee_percent: z.number().min(0).max(99),
  active: z.boolean(),
});

export async function saveProduct(input: z.input<typeof productSchema>): Promise<Result> {
  const supabase = await requireUser();
  const parsed = productSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the ebook" };
  const { id, ...row } = parsed.data;
  const { error } = id ? await supabase.from("dp_products").update(row).eq("id", id) : await supabase.from("dp_products").insert(row);
  if (error) return { ok: false, message: friendly(error.message) };
  refresh();
  return { ok: true, message: id ? "Ebook saved" : "Ebook added" };
}

export async function deleteProduct(id: string): Promise<Result> {
  const supabase = await requireUser();
  if (!z.uuid().safeParse(id).success) return { ok: false, message: "Invalid ebook" };
  const { error } = await supabase.from("dp_products").delete().eq("id", id);
  if (error) return { ok: false, message: friendly(error.message) };
  refresh();
  return { ok: true, message: "Ebook deleted" };
}

/* ---------- KARTZO ad account wallet ---------- */

export async function saveReading(input: { date: string; balance: number }): Promise<Result> {
  const supabase = await requireUser();
  const parsed = z.object({ date: z.iso.date("Pick a date"), balance: rupees }).safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the balance" };
  const { error } = await supabase.from("dp_wallet_readings").upsert(parsed.data, { onConflict: "date" });
  if (error) return { ok: false, message: friendly(error.message) };
  refresh();
  return { ok: true, message: "Balance saved" };
}

export async function deleteReading(date: string): Promise<Result> {
  const supabase = await requireUser();
  if (!z.iso.date().safeParse(date).success) return { ok: false, message: "Invalid date" };
  const { error } = await supabase.from("dp_wallet_readings").delete().eq("date", date);
  if (error) return { ok: false, message: friendly(error.message) };
  refresh();
  return { ok: true, message: "Balance deleted" };
}

/* ---------- recharges, payouts, tool costs ---------- */

const cashSchema = z.object({
  date: z.iso.date("Pick a date"),
  kind: z.enum(["recharge", "payout", "expense"]),
  amount: rupees.min(1, "Enter an amount"),
  note: z.string().trim().max(200),
});

const KIND_LABEL = { recharge: "Recharge", payout: "Payout", expense: "Cost" } as const;

export async function addCash(input: z.input<typeof cashSchema>): Promise<Result> {
  const supabase = await requireUser();
  const parsed = cashSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the entry" };
  const { error } = await supabase.from("dp_cash").insert({ ...parsed.data, note: parsed.data.note || null });
  if (error) return { ok: false, message: friendly(error.message) };
  refresh();
  return { ok: true, message: `${KIND_LABEL[parsed.data.kind]} saved` };
}

export async function deleteCash(id: string): Promise<Result> {
  const supabase = await requireUser();
  if (!z.uuid().safeParse(id).success) return { ok: false, message: "Invalid entry" };
  const { error } = await supabase.from("dp_cash").delete().eq("id", id);
  if (error) return { ok: false, message: friendly(error.message) };
  refresh();
  return { ok: true, message: "Deleted" };
}

const daySchema = z.object({
  date: z.iso.date("Pick a date"),
  rows: z
    .array(z.object({ product_id: z.uuid(), qty: z.number().int().min(0).max(1000), unit_price: rupees.optional() }))
    .min(1)
    .max(50),
});

/**
 * Sets each ebook's sales for one day (the number you type is the day's total).
 * Saving the same day again replaces it, so there are no double entries. 0 clears the day.
 */
export async function setDaySales(input: z.input<typeof daySchema>): Promise<Result> {
  const supabase = await requireUser();
  const parsed = daySchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the counts" };
  const { date, rows } = parsed.data;
  const ids = rows.map((r) => r.product_id);
  const { data: products, error: pErr } = await supabase.from("dp_products").select("id, price, fee_percent").in("id", ids);
  if (pErr) return { ok: false, message: friendly(pErr.message) };
  const byId = new Map((products ?? []).map((p) => [p.id as string, p]));

  const { error: dErr } = await supabase.from("dp_sales").delete().eq("date", date).in("product_id", ids);
  if (dErr) return { ok: false, message: friendly(dErr.message) };
  const inserts = rows
    .filter((r) => r.qty > 0 && byId.has(r.product_id))
    .map((r) => {
      const p = byId.get(r.product_id)!;
      const price = r.unit_price ?? p.price;
      return { date, product_id: r.product_id, qty: r.qty, unit_price: price, fee: saleFee(price, r.qty, Number(p.fee_percent)) };
    });
  if (inserts.length) {
    const { error } = await supabase.from("dp_sales").insert(inserts);
    if (error) return { ok: false, message: friendly(error.message) };
  }
  refresh();
  const total = inserts.reduce((s, r) => s + r.qty, 0);
  return { ok: true, message: total ? `${total} sale${total === 1 ? "" : "s"} saved for this day` : "Day cleared" };
}
