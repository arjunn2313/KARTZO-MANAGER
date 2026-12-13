import type { Metadata } from "next";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { BillView, type BillOrder } from "./bill-view";

export const metadata: Metadata = { title: "Bill" };

type Search = Record<string, string | string[] | undefined>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** /bill?ids=<order ids> or /bill?codes=KZT2461,KZT2462 → customer bills to print or share as an image. */
export default function BillPage({ searchParams }: { searchParams: Promise<Search> }) {
  return (
    <Suspense
      fallback={
        <div role="status" className="flex min-h-screen flex-col items-center justify-center gap-4 bg-stone-200 text-sm text-stone-600">
          <span className="size-9 animate-spin rounded-full border-[3px] border-stone-300 border-t-emerald-600 motion-reduce:animate-none" aria-hidden />
          Preparing bills…
        </div>
      }
    >
      <Bills searchParams={searchParams} />
    </Suspense>
  );
}

async function Bills({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const ids = one(sp.ids).split(",").filter((s) => UUID.test(s)).slice(0, 300);
  const codes = one(sp.codes)
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((s) => /^[A-Z0-9-]{3,20}$/.test(s))
    .slice(0, 300);
  if (!ids.length && !codes.length) return <p className="p-6 text-sm text-stone-600">No orders chosen. Go back to Orders and tick some orders.</p>;

  const supabase = await createClient();
  let q = supabase
    .from("orders")
    .select(
      "id, order_code, order_date, customer_name, phone, address, pincode, payment_mode, order_type, order_value, advance_paid, cod_balance, tracking_id, notes, status, courier:couriers(name), items:order_items(qty, unit_price, product:products(name))",
    );
  q = ids.length ? q.in("id", ids) : q.in("order_code", codes);
  const [orders, settings] = await Promise.all([q, supabase.from("app_settings").select("key, value")]);
  if (orders.error) return <p className="p-6 text-sm text-red-600">{orders.error.message}</p>;

  // keep the order they were chosen in
  const list = (orders.data ?? []) as unknown as BillOrder[];
  const key = ids.length ? ids : codes;
  list.sort((a, b) => key.indexOf(ids.length ? a.id : a.order_code) - key.indexOf(ids.length ? b.id : b.order_code));
  const kv = Object.fromEntries((settings.data ?? []).map((r) => [r.key as string, r.value as string]));

  return (
    <BillView
      orders={list}
      business={{
        name: kv.business_name || "Kartzo",
        address: kv.business_address ?? "",
        phone: kv.business_phone ?? "",
        note: kv.bill_note ?? "",
      }}
    />
  );
}
