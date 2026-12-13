"use client";

import { useState, useTransition } from "react";
import type { Period, Reading, Recharge } from "@/lib/ad-wallet";
import { addCash, deleteCash, deleteReading, saveReading } from "../actions";
import { Card, dayLabel, field, label, rs, useToast } from "../ui";

export function DigitalAdsView({ today, readings, recharges, periods, gst }: { today: string; readings: Reading[]; recharges: Recharge[]; periods: Period[]; gst: number }) {
  const { show, node } = useToast();
  const [pending, start] = useTransition();
  const [rDate, setRDate] = useState(today);
  const [balance, setBalance] = useState("");
  const [cDate, setCDate] = useState(today);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const existing = readings.find((r) => r.date === rDate);
  const last = [...readings].filter((r) => r.date < rDate).at(-1);

  return (
    <div className="space-y-5">
      {node}
      <div className="grid gap-5 md:grid-cols-2">
        <Card title="Morning balance" hint="Ads Manager → Billing → available balance, before any recharge today.">
          <form
            className="grid grid-cols-2 gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              start(async () => {
                const r = await saveReading({ date: rDate, balance: Number(balance) });
                show(r);
                if (r.ok) setBalance("");
              });
            }}
          >
            <div>
              <label className={label}>Date</label>
              <input type="date" value={rDate} max={today} onChange={(e) => setRDate(e.target.value)} className={field} />
            </div>
            <div>
              <label className={label}>Balance {existing ? `(saved ${rs(existing.balance)})` : ""}</label>
              <input value={balance} onChange={(e) => setBalance(e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder="₹" className={`${field} font-semibold`} />
            </div>
            {last && (
              <p className="col-span-2 text-xs text-stone-500">
                Before that: {rs(last.balance)} on {dayLabel(last.date)}
                {balance && Number(balance) <= last.balance ? ` · spend about ${rs(last.balance - Number(balance))} + any recharge` : ""}
              </p>
            )}
            <button disabled={pending || balance === ""} className="col-span-2 rounded-lg bg-emerald-700 py-2 text-sm font-semibold text-white disabled:opacity-40">
              {existing ? "Update" : "Save"} balance
            </button>
          </form>
        </Card>

        <Card title="Recharge" hint={`What you paid${gst ? ` (incl. ${gst}% GST)` : ""}. Add it on the day you recharged.`}>
          <form
            className="grid grid-cols-2 gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              start(async () => {
                const r = await addCash({ date: cDate, kind: "recharge", amount: Number(amount), note });
                show(r);
                if (r.ok) {
                  setAmount("");
                  setNote("");
                }
              });
            }}
          >
            <div>
              <label className={label}>Date</label>
              <input type="date" value={cDate} max={today} onChange={(e) => setCDate(e.target.value)} className={field} />
            </div>
            <div>
              <label className={label}>Amount</label>
              <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder="₹" className={`${field} font-semibold`} />
            </div>
            <div className="col-span-2">
              <label className={label}>Note (optional)</label>
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="UPI / card" className={field} />
            </div>
            <button disabled={pending || !amount} className="col-span-2 rounded-lg bg-stone-900 py-2 text-sm font-semibold text-white disabled:opacity-40">
              Add recharge
            </button>
          </form>
        </Card>
      </div>

      <Card title="Spend" hint="One line per gap between two morning balances (a skipped morning is split evenly).">
        {periods.length === 0 ? (
          <p className="text-sm text-stone-500">Needs two morning balances to show spend.</p>
        ) : (
          <ul className="divide-y divide-stone-100">
            {periods.map((p) => (
              <li key={p.from} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-sm">
                <span className="w-40 font-medium text-stone-900">{p.days === 1 ? dayLabel(p.from) : `${dayLabel(p.from)} – ${dayLabel(p.to)}`}</span>
                <span className="flex-1 text-xs text-stone-500">
                  {rs(p.opening)}
                  {p.rechargePaid ? ` + ${rs(p.rechargeCredited)} recharge` : ""} − {rs(p.closing)}
                </span>
                <b className="text-stone-900">{rs(p.cost)}</b>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="grid gap-5 md:grid-cols-2">
        <Card title="Balances">
          <ul className="max-h-80 divide-y divide-stone-100 overflow-y-auto text-sm">
            {[...readings].reverse().map((r) => (
              <li key={r.date} className="flex items-center justify-between gap-3 py-2">
                <span>{dayLabel(r.date)}</span>
                <span className="flex items-center gap-3">
                  <b>{rs(r.balance)}</b>
                  <button onClick={() => start(async () => show(await deleteReading(r.date)))} className="text-xs text-stone-400 hover:text-red-600" aria-label="Delete balance">
                    ✕
                  </button>
                </span>
              </li>
            ))}
            {!readings.length && <li className="py-2 text-stone-500">None yet.</li>}
          </ul>
        </Card>
        <Card title="Recharges">
          <ul className="max-h-80 divide-y divide-stone-100 overflow-y-auto text-sm">
            {[...recharges].reverse().map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 py-2">
                <span>
                  {dayLabel(r.date)} {r.note && <span className="text-xs text-stone-500">· {r.note}</span>}
                </span>
                <span className="flex items-center gap-3">
                  <b>{rs(r.amount)}</b>
                  <button onClick={() => start(async () => show(await deleteCash(r.id!)))} className="text-xs text-stone-400 hover:text-red-600" aria-label="Delete recharge">
                    ✕
                  </button>
                </span>
              </li>
            ))}
            {!recharges.length && <li className="py-2 text-stone-500">None yet.</li>}
          </ul>
        </Card>
      </div>
    </div>
  );
}
