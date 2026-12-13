"use client";

import { useState, useTransition } from "react";
import type { DpCash } from "@/lib/digital";
import { addCash, deleteCash } from "../actions";
import { Card, dayLabel, field, label, rs, Stat, useToast } from "../ui";

const TOOLS = ["ElevenLabs", "Canva", "ChatGPT", "Superprofile plan"];

export function MoneyView({ rangeBar, today, entries, pendingPayout }: { rangeBar: React.ReactNode; today: string; entries: DpCash[]; pendingPayout: number }) {
  const { show, node } = useToast();
  const [pending, start] = useTransition();
  const [kind, setKind] = useState<"payout" | "expense">("payout");
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const payouts = entries.filter((e) => e.kind === "payout");
  const costs = entries.filter((e) => e.kind === "expense");
  const sum = (l: DpCash[]) => l.reduce((s, e) => s + e.amount, 0);

  return (
    <div className="space-y-5">
      {node}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat label="Still with Superprofile" value={rs(pendingPayout)} sub="All sales after fees − all payouts" tone={pendingPayout > 0 ? "warn" : "plain"} />
        <Stat label="Payouts in this period" value={rs(sum(payouts))} sub={`${payouts.length} payout${payouts.length === 1 ? "" : "s"}`} />
        <Stat label="Tool costs in this period" value={rs(sum(costs))} sub="Counted in net profit" />
      </div>

      <Card title="Add">
        <form
          className="grid gap-3 sm:grid-cols-[auto_1fr_1fr_2fr_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await addCash({ date, kind, amount: Number(amount), note });
              show(r);
              if (r.ok) {
                setAmount("");
                setNote("");
              }
            });
          }}
        >
          <div className="flex gap-1 rounded-lg bg-stone-100 p-1">
            {(
              [
                ["payout", "Payout"],
                ["expense", "Tool cost"],
              ] as const
            ).map(([k, t]) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={`rounded-md px-3 py-1.5 text-sm font-semibold ${kind === k ? "bg-white text-stone-900 shadow-sm" : "text-stone-500"}`}
              >
                {t}
              </button>
            ))}
          </div>
          <div>
            <label className={label}>Date</label>
            <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className={field} />
          </div>
          <div>
            <label className={label}>Amount</label>
            <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder="₹" className={`${field} font-semibold`} />
          </div>
          <div>
            <label className={label}>{kind === "payout" ? "Note (optional)" : "What for"}</label>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={kind === "payout" ? "Superprofile payout" : "ElevenLabs monthly"} className={field} />
            {kind === "expense" && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {TOOLS.map((t) => (
                  <button key={t} type="button" onClick={() => setNote(t)} className="rounded-full bg-white px-2 py-0.5 text-xs text-stone-600 ring-1 ring-stone-200 hover:bg-stone-50">
                    {t}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button disabled={pending || !amount} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">
            Save
          </button>
        </form>
      </Card>

      {rangeBar}

      <Card title="History">
        {entries.length === 0 ? (
          <p className="text-sm text-stone-500">Nothing in this period.</p>
        ) : (
          <ul className="divide-y divide-stone-100">
            {entries.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-sm">
                <span className="w-28 text-stone-600">{dayLabel(e.date)}</span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${e.kind === "payout" ? "bg-emerald-100 text-emerald-800" : "bg-stone-100 text-stone-700"}`}>
                  {e.kind === "payout" ? "Payout" : "Tool cost"}
                </span>
                <span className="min-w-0 flex-1 truncate text-stone-700">{e.note}</span>
                <b>{rs(e.amount)}</b>
                <button
                  disabled={pending}
                  onClick={() => start(async () => show(await deleteCash(e.id)))}
                  className="rounded-md px-1.5 text-stone-400 hover:bg-red-50 hover:text-red-600"
                  aria-label="Delete"
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
