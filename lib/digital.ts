/** Digital products (ebooks): maths only, no database. */

import { eachDay } from "./dashboard";

export type DpProduct = { id: string; name: string; price: number; fee_percent: number; active: boolean };
export type DpSale = { id: string; date: string; product_id: string; qty: number; unit_price: number; fee: number; note: string | null; created_at?: string };
export type DpCash = { id: string; date: string; kind: "recharge" | "payout" | "expense"; amount: number; note: string | null };

/** Platform fee for a sale row, in ₹ with paise (₹199 × 5.9% = ₹11.74). */
export function saleFee(unitPrice: number, qty: number, feePercent: number) {
  return Math.round(unitPrice * qty * feePercent) / 100;
}

export type DpDay = { date: string; sales: number; revenue: number; fee: number; ads: number; costs: number; net: number };

/** One row per day: sales count, revenue, platform fees, ad spend (from the wallet), tool costs, net. */
export function digitalDays(sales: DpSale[], adsByDay: Map<string, number>, costs: DpCash[], from: string, to: string): DpDay[] {
  const rows = new Map(eachDay(from, to).map((d) => [d, { date: d, sales: 0, revenue: 0, fee: 0, ads: adsByDay.get(d) ?? 0, costs: 0, net: 0 }]));
  for (const s of sales) {
    const r = rows.get(s.date);
    if (!r) continue;
    r.sales += s.qty;
    r.revenue += s.qty * s.unit_price;
    r.fee += Number(s.fee);
  }
  for (const c of costs) {
    const r = rows.get(c.date);
    if (r && c.kind === "expense") r.costs += c.amount;
  }
  for (const r of rows.values()) r.net = r.revenue - r.fee - r.ads - r.costs;
  return [...rows.values()];
}

export function digitalTotals(days: DpDay[]) {
  const t = days.reduce(
    (a, d) => ({ sales: a.sales + d.sales, revenue: a.revenue + d.revenue, fee: a.fee + d.fee, ads: a.ads + d.ads, costs: a.costs + d.costs, net: a.net + d.net }),
    { sales: 0, revenue: 0, fee: 0, ads: 0, costs: 0, net: 0 },
  );
  return {
    ...t,
    /** ad spend for each sale */
    costPerSale: t.sales ? t.ads / t.sales : 0,
    /** revenue for every ₹1 of ads */
    roas: t.ads ? t.revenue / t.ads : 0,
  };
}

export type DpProductLine = { id: string; name: string; sales: number; revenue: number; fee: number; ads: number; net: number };

/**
 * Per ebook. Each day's ad spend goes to the ebooks sold that day (by revenue);
 * with one active ebook, all ad spend is that ebook's. Anything left is "not linked".
 */
export function digitalByProduct(products: DpProduct[], sales: DpSale[], days: DpDay[]) {
  const lines = new Map<string, DpProductLine>(products.map((p) => [p.id, { id: p.id, name: p.name, sales: 0, revenue: 0, fee: 0, ads: 0, net: 0 }]));
  const dayRevenue = new Map<string, Map<string, number>>();
  for (const s of sales) {
    const l = lines.get(s.product_id);
    if (!l) continue;
    l.sales += s.qty;
    l.revenue += s.qty * s.unit_price;
    l.fee += Number(s.fee);
    const m = dayRevenue.get(s.date) ?? new Map<string, number>();
    m.set(s.product_id, (m.get(s.product_id) ?? 0) + s.qty * s.unit_price);
    dayRevenue.set(s.date, m);
  }
  const active = products.filter((p) => p.active);
  let unlinked = 0;
  for (const d of days) {
    if (!d.ads) continue;
    const m = dayRevenue.get(d.date);
    const total = m ? [...m.values()].reduce((a, b) => a + b, 0) : 0;
    if (m && total > 0) for (const [pid, rev] of m) lines.get(pid)!.ads += (d.ads * rev) / total;
    else if (active.length === 1) lines.get(active[0].id)!.ads += d.ads;
    else unlinked += d.ads;
  }
  for (const l of lines.values()) l.net = l.revenue - l.fee - l.ads;
  return { lines: [...lines.values()].filter((l) => l.sales || l.ads).sort((a, b) => b.revenue - a.revenue), unlinked };
}
