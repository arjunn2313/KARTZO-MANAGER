import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { spendByDay, walletPeriods, type Reading, type Recharge } from "./ad-wallet";
import { shiftDays } from "./dashboard";
import type { DpCash, DpProduct, DpSale } from "./digital";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Everything the digital pages need for a date range. `ready` is false until DATABASE-UPDATE-18 is run. */
export async function loadDigital(supabase: Supabase, from: string, to: string) {
  // the wallet needs readings a little outside the range so the edge days are complete
  const lo = shiftDays(from, -40);
  const hi = shiftDays(to, 40);
  const [products, sales, cash, readings, gstRes, allSales, allPayouts] = await Promise.all([
    supabase.from("dp_products").select("id, name, price, fee_percent, active").order("name"),
    supabase.from("dp_sales").select("id, date, product_id, qty, unit_price, fee, note, created_at").gte("date", from).lte("date", to).order("date").order("created_at").limit(20000),
    supabase.from("dp_cash").select("id, date, kind, amount, note").gte("date", lo).lte("date", hi).order("date").limit(20000),
    supabase.from("dp_wallet_readings").select("date, balance").gte("date", lo).lte("date", hi).order("date").limit(5000),
    supabase.from("app_settings").select("value").eq("key", "ad_gst_percent").maybeSingle(),
    // all-time: what Superprofile owes you = everything sold (after fees) − everything paid out
    supabase.from("dp_sales").select("qty, unit_price, fee").limit(100000),
    supabase.from("dp_cash").select("amount").eq("kind", "payout").limit(100000),
  ]);
  if (products.error) return { ready: false as const, error: products.error.message };

  const cashRows = ((cash.data ?? []) as DpCash[]).map((c) => ({ ...c, amount: Number(c.amount) }));
  const recharges: Recharge[] = cashRows.filter((c) => c.kind === "recharge").map((c) => ({ id: c.id, date: c.date, amount: c.amount, note: c.note }));
  const gst = Number(gstRes.data?.value ?? 0) || 0;
  const periods = walletPeriods((readings.data ?? []) as Reading[], recharges, gst);
  const earned = (allSales.data ?? []).reduce((s, r) => s + r.qty * r.unit_price - Number(r.fee), 0);
  const paidOut = (allPayouts.data ?? []).reduce((s, r) => s + r.amount, 0);

  return {
    ready: true as const,
    products: ((products.data ?? []) as DpProduct[]).map((p) => ({ ...p, fee_percent: Number(p.fee_percent) })),
    sales: ((sales.data ?? []) as DpSale[]).map((s) => ({ ...s, fee: Number(s.fee) })),
    cash: cashRows.filter((c) => c.date >= from && c.date <= to),
    readings: (readings.data ?? []) as Reading[],
    recharges,
    periods,
    gst,
    adsByDay: spendByDay(periods),
    /** still with Superprofile (sold after fees, not yet paid to your bank) */
    pendingPayout: Math.round(earned - paidOut),
  };
}

/** Sales saved per day for the last 60 days (for the "Add sales" form): date → ebook → { qty, price }. */
export async function loadDaySales(supabase: Supabase, today: string) {
  const { data } = await supabase.from("dp_sales").select("date, product_id, qty, unit_price").gte("date", shiftDays(today, -60)).limit(20000);
  const out: Record<string, Record<string, { qty: number; price: number }>> = {};
  for (const s of data ?? []) {
    const day = (out[s.date] ??= {});
    const cur = day[s.product_id];
    day[s.product_id] = cur ? { qty: cur.qty + s.qty, price: cur.price } : { qty: s.qty, price: s.unit_price };
  }
  return out;
}
