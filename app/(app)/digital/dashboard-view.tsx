"use client";

import Link from "next/link";
import { StackedColumns } from "@/components/charts/stacked-columns";
import type { DpDay, DpProduct, DpProductLine, digitalTotals } from "@/lib/digital";
import { QuickSale, type DaySales } from "./quick-sale";
import { Card, dayLabel, rs, Stat } from "./ui";

type Totals = ReturnType<typeof digitalTotals>;

const net = (n: number) => (
  <span className={`font-semibold ${Math.round(n) < 0 ? "text-rose-600" : Math.round(n) > 0 ? "text-emerald-700" : "text-stone-400"}`}>{rs(n)}</span>
);

export function DigitalDashboard({
  rangeBar,
  today,
  products,
  daySales,
  days,
  totals: t,
  byProduct,
  pendingPayout,
  walletMissingToday,
  lastReading,
}: {
  rangeBar: React.ReactNode;
  today: string;
  products: DpProduct[];
  daySales: DaySales;
  /** newest first */
  days: DpDay[];
  totals: Totals;
  byProduct: { lines: DpProductLine[]; unlinked: number };
  pendingPayout: number;
  walletMissingToday: boolean;
  lastReading: { date: string; balance: number } | null;
}) {
  const chart = [...days].reverse().map((d) => ({ date: d.date, label: dayLabel(d.date).split(", ")[1] ?? d.date, values: { sales: d.sales } }));
  const shown = days.filter((d) => d.sales || d.ads || d.costs);

  return (
    <div className="space-y-5">
      <QuickSale products={products} today={today} daySales={daySales} />

      {walletMissingToday && (
        <Link href="/digital/ads" className="flex items-center gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-950 ring-1 ring-amber-200 hover:bg-amber-100">
          <span aria-hidden>📣</span>
          <span className="flex-1">
            Type this morning&apos;s <b>KARTZO ad account balance</b> to count yesterday&apos;s ad spend.
            {lastReading && <span className="text-amber-800"> Last: {rs(lastReading.balance)} on {dayLabel(lastReading.date)}.</span>}
          </span>
          <span className="font-semibold text-amber-800">Ad wallet →</span>
        </Link>
      )}

      {rangeBar}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Sales" value={String(t.sales)} sub={`Revenue ${rs(t.revenue)}`} />
        <Stat label="Ad spend" value={rs(t.ads)} sub={t.sales ? `${rs(t.costPerSale)} per sale` : "No sales yet"} />
        <Stat label="ROAS" value={t.ads ? `${t.roas.toFixed(2)}×` : "—"} sub={t.ads ? `₹${t.roas.toFixed(2)} back for every ₹1 of ads` : "Needs ad spend"} tone={!t.ads ? "plain" : t.roas >= 1 ? "good" : "bad"} />
        <Stat label={t.net < 0 ? "Net loss" : "Net profit"} value={rs(Math.abs(t.net))} sub={`after fees ${rs(t.fee)}, ads${t.costs ? ` and tools ${rs(t.costs)}` : ""}`} tone={t.net < 0 ? "bad" : t.net > 0 ? "good" : "plain"} />
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Card title="Sales per day">
          <StackedColumns points={chart} series={[{ key: "sales", name: "Sales", color: "#1baf7a" }]} height={200} unit="sales" allLabels={chart.length <= 10} showValues hideAxis={chart.length <= 31} />
        </Card>
        <div className="space-y-5">
          <Link href="/digital/money" className="block rounded-2xl bg-white p-4 ring-1 ring-stone-200 hover:bg-stone-50">
            <div className="text-xs text-stone-600">Still with Superprofile</div>
            <div className="mt-1 text-2xl font-semibold tracking-tight text-stone-900">{rs(pendingPayout)}</div>
            <div className="mt-0.5 text-[11px] text-stone-500">All sales after fees, minus payouts received. Record a payout →</div>
          </Link>
          <Card title="By ebook">
            {byProduct.lines.length === 0 ? (
              <p className="text-sm text-stone-500">No sales in this period.</p>
            ) : (
              <ul className="divide-y divide-stone-100">
                {byProduct.lines.map((l) => (
                  <li key={l.id} className="py-2">
                    <div className="flex items-center justify-between gap-3">
                      <span className="truncate text-sm font-medium text-stone-900">{l.name}</span>
                      {net(l.net)}
                    </div>
                    <div className="text-xs text-stone-500">
                      {l.sales} sales · {rs(l.revenue)} · ads {rs(l.ads)}
                      {l.sales ? ` (${rs(l.ads / l.sales)}/sale)` : ""} · fees {rs(l.fee)}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {byProduct.unlinked > 0 && <p className="mt-2 text-xs text-stone-500">{rs(byProduct.unlinked)} ad spend on days with no sales isn&apos;t linked to an ebook.</p>}
          </Card>
        </div>
      </div>

      <Card title="Day by day">
        {shown.length === 0 ? (
          <p className="text-sm text-stone-500">Nothing in this period yet.</p>
        ) : (
          <div className="-mx-4 overflow-x-auto sm:mx-0">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-b border-stone-200 text-left text-xs text-stone-500">
                  <th className="px-4 py-2 font-medium sm:px-2">Day</th>
                  <th className="px-2 py-2 text-right font-medium">Sales</th>
                  <th className="px-2 py-2 text-right font-medium">Revenue</th>
                  <th className="px-2 py-2 text-right font-medium">Fees</th>
                  <th className="px-2 py-2 text-right font-medium">Ads</th>
                  <th className="px-2 py-2 text-right font-medium">Tools</th>
                  <th className="px-4 py-2 text-right font-medium sm:px-2">Net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {shown.map((d) => (
                  <tr key={d.date} className={d.date === today ? "bg-emerald-50/50" : ""}>
                    <td className="px-4 py-2 whitespace-nowrap text-stone-800 sm:px-2">{dayLabel(d.date)}</td>
                    <td className="px-2 py-2 text-right">{d.sales}</td>
                    <td className="px-2 py-2 text-right">{rs(d.revenue)}</td>
                    <td className="px-2 py-2 text-right text-stone-500">{rs(d.fee)}</td>
                    <td className="px-2 py-2 text-right text-stone-500">{d.date === today && !d.ads ? "…" : rs(d.ads)}</td>
                    <td className="px-2 py-2 text-right text-stone-500">{d.costs ? rs(d.costs) : "—"}</td>
                    <td className="px-4 py-2 text-right sm:px-2">{net(d.net)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-stone-200 font-semibold">
                  <td className="px-4 py-2 sm:px-2">Total</td>
                  <td className="px-2 py-2 text-right">{t.sales}</td>
                  <td className="px-2 py-2 text-right">{rs(t.revenue)}</td>
                  <td className="px-2 py-2 text-right">{rs(t.fee)}</td>
                  <td className="px-2 py-2 text-right">{rs(t.ads)}</td>
                  <td className="px-2 py-2 text-right">{rs(t.costs)}</td>
                  <td className="px-4 py-2 text-right sm:px-2">{net(t.net)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <p className="mt-3 text-xs text-stone-500">Today&apos;s ad spend is known tomorrow morning, after you type the KARTZO ad account balance.</p>
      </Card>
    </div>
  );
}
