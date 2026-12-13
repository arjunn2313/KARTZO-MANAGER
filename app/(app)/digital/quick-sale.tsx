"use client";

import { useState, useTransition } from "react";
import { shiftDays } from "@/lib/dashboard";
import type { DpProduct } from "@/lib/digital";
import { setDaySales } from "./actions";
import { Card, dayLabel, field, label, rs, rs2, useToast } from "./ui";

/** date → ebook id → { qty, price } already saved */
export type DaySales = Record<string, Record<string, { qty: number; price: number }>>;

/** Pick a day, type each ebook's number of sales for that day, save. Saving a day again replaces it. */
export function QuickSale({ products, today, daySales }: { products: DpProduct[]; today: string; daySales: DaySales }) {
  const { show, node } = useToast();
  const [pending, start] = useTransition();
  const active = products.filter((p) => p.active);
  const [date, setDate] = useState(today);
  const savedFor = (d: string) => daySales[d] ?? {};
  const fill = (d: string) =>
    Object.fromEntries(active.map((p) => [p.id, { qty: savedFor(d)[p.id]?.qty ? String(savedFor(d)[p.id].qty) : "", price: String(savedFor(d)[p.id]?.price ?? p.price) }]));
  const [vals, setVals] = useState<Record<string, { qty: string; price: string }>>(() => fill(today));
  const [shownFor, setShownFor] = useState(today);
  const [shownData, setShownData] = useState(daySales);
  // a different day, or new data after saving → show what's saved for that day
  if (shownFor !== date || shownData !== daySales) {
    setShownFor(date);
    setShownData(daySales);
    setVals(fill(date));
  }

  if (!active.length)
    return (
      <Card title="Add sales">
        <p className="text-sm text-stone-500">Add your ebook on the Ebooks page first.</p>
      </Card>
    );

  const saved = savedFor(date);
  const rows = active.map((p) => {
    const v = vals[p.id] ?? { qty: "", price: String(p.price) };
    const qty = Number(v.qty) || 0;
    const price = v.price === "" ? p.price : Number(v.price) || 0;
    return { p, qty, price, fee: Math.round(price * qty * p.fee_percent) / 100, rawQty: v.qty, rawPrice: v.price };
  });
  const total = rows.reduce((s, r) => s + r.qty, 0);
  const revenue = rows.reduce((s, r) => s + r.qty * r.price, 0);
  const fees = rows.reduce((s, r) => s + r.fee, 0);
  const changed = rows.some((r) => r.qty !== (saved[r.p.id]?.qty ?? 0) || (r.qty > 0 && r.price !== (saved[r.p.id]?.price ?? r.p.price)));
  const hadSaved = Object.values(saved).some((x) => x.qty > 0);
  const set = (id: string, patch: Partial<{ qty: string; price: string }>) => setVals((v) => ({ ...v, [id]: { ...v[id], ...patch } }));

  return (
    <Card title="Add sales" hint="Pick the day, type how many of each ebook sold that day, save. Saving the same day again replaces its count.">
      {node}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          start(async () =>
            show(
              await setDaySales({
                date,
                rows: rows.map((r) => ({ product_id: r.p.id, qty: r.qty, unit_price: r.price })),
              }),
            ),
          );
        }}
        className="space-y-3"
      >
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-44">
            <label className={label}>Day</label>
            <input type="date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} className={field} />
          </div>
          {[
            [today, "Today"],
            [shiftDays(today, -1), "Yesterday"],
          ].map(([d, t]) => (
            <button
              key={d}
              type="button"
              onClick={() => setDate(d)}
              className={`rounded-full px-3 py-1.5 text-sm font-medium ring-1 ${date === d ? "bg-stone-900 text-white ring-stone-900" : "bg-white text-stone-700 ring-stone-200 hover:bg-stone-50"}`}
            >
              {t}
            </button>
          ))}
          <span className="pb-2 text-xs text-stone-500">{dayLabel(date)}</span>
        </div>

        <div className="divide-y divide-stone-100 rounded-xl ring-1 ring-stone-200">
          {rows.map((r) => (
            <div key={r.p.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
              <div className="w-full min-w-0 sm:w-auto sm:flex-1">
                <div className="truncate text-sm font-semibold text-stone-900">{r.p.name}</div>
                <div className="text-xs text-stone-500">
                  {saved[r.p.id]?.qty ? `Saved: ${saved[r.p.id].qty}` : "Nothing saved for this day"}
                  {r.qty > 0 && ` · ${r.qty} × ${rs(r.price)} = ${rs(r.qty * r.price)}`}
                </div>
              </div>
              <div className="flex items-center gap-1 sm:ml-0">
                <Step onClick={() => set(r.p.id, { qty: String(Math.max(0, r.qty - 1) || "") })}>−</Step>
                <input
                  value={r.rawQty}
                  onChange={(e) => set(r.p.id, { qty: e.target.value.replace(/\D/g, "").slice(0, 4) })}
                  inputMode="numeric"
                  placeholder="0"
                  aria-label={`Sales of ${r.p.name}`}
                  className="w-16 rounded-lg border border-stone-300 px-2 py-2 text-center text-lg font-semibold outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
                />
                <Step onClick={() => set(r.p.id, { qty: String(r.qty + 1) })}>+</Step>
              </div>
              <div className="ml-auto w-24 sm:ml-0">
                <div className="relative">
                  <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-xs text-stone-400">₹</span>
                  <input
                    value={r.rawPrice}
                    onChange={(e) => set(r.p.id, { price: e.target.value.replace(/\D/g, "") })}
                    inputMode="numeric"
                    aria-label={`Price of ${r.p.name}`}
                    title="Price each (change for an offer)"
                    className="w-full rounded-lg border border-stone-200 py-2 pr-2 pl-6 text-sm text-stone-700 outline-none focus:border-emerald-600"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-stone-600">
            {total} sale{total === 1 ? "" : "s"} · {rs(revenue)} · fee {rs2(fees)} · you get <b className="text-emerald-700">{rs2(revenue - fees)}</b>
          </span>
          <button disabled={pending || !changed} className="ml-auto rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-40">
            {pending ? "Saving…" : hadSaved ? `Update ${dayLabel(date)}` : `Save ${dayLabel(date)}`}
          </button>
        </div>
      </form>
    </Card>
  );
}

function Step({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="grid size-9 place-items-center rounded-lg bg-white text-lg font-semibold text-stone-700 ring-1 ring-stone-300 hover:bg-stone-50">
      {children}
    </button>
  );
}
