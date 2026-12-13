"use client";

import { useState } from "react";
import type { Result } from "./actions";

export const rs = (n: number) => (Math.round(n) < 0 ? "−" : "") + "₹" + Math.abs(Math.round(n)).toLocaleString("en-IN");
export const rs2 = (n: number) => "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const dayLabel = (iso: string) =>
  new Date(iso + "T00:00:00Z").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
export const field =
  "w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 outline-none placeholder:text-stone-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20";
export const label = "mb-1 block text-xs font-medium text-stone-500";

export function useToast() {
  const [toast, setToast] = useState<Result | null>(null);
  const show = (r: Result) => {
    setToast(r);
    setTimeout(() => setToast(null), r.ok ? 2500 : 5000);
  };
  const node = toast ? (
    <div
      role="status"
      className={`fixed right-4 bottom-24 z-50 rounded-xl px-4 py-2.5 text-sm font-medium shadow-lg lg:bottom-6 ${toast.ok ? "bg-stone-900 text-white" : "bg-red-600 text-white"}`}
    >
      {toast.ok ? "✓ " : ""}
      {toast.message}
    </div>
  ) : null;
  return { show, node };
}

export function Card({ title, hint, right, children, className = "" }: { title?: string; hint?: React.ReactNode; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl bg-white p-4 ring-1 ring-stone-200 sm:p-5 ${className}`}>
      {(title || right) && (
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div>
            {title && <h2 className="font-semibold text-stone-900">{title}</h2>}
            {hint && <p className="mt-0.5 text-xs text-stone-500">{hint}</p>}
          </div>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label: l, value, sub, tone = "plain" }: { label: string; value: string; sub?: React.ReactNode; tone?: "plain" | "good" | "bad" | "warn" }) {
  const t = { plain: "bg-white ring-stone-200", good: "bg-emerald-50 ring-emerald-200", bad: "bg-rose-50 ring-rose-200", warn: "bg-amber-50 ring-amber-200" }[tone];
  const v = { plain: "text-stone-900", good: "text-emerald-800", bad: "text-rose-700", warn: "text-amber-900" }[tone];
  return (
    <div className={`rounded-2xl p-4 ring-1 ${t}`}>
      <div className="text-xs text-stone-600">{l}</div>
      <div className={`mt-1 text-xl font-semibold tracking-tight sm:text-2xl ${v}`}>{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-stone-500">{sub}</div>}
    </div>
  );
}

export function NotReady() {
  return (
    <div className="rounded-2xl bg-amber-50 p-6 text-sm text-amber-900 ring-1 ring-amber-200">
      <p className="font-semibold">One step first</p>
      <p className="mt-1">
        Run <b>DATABASE-UPDATE-18.sql</b> in Supabase (SQL Editor → New query → paste → Run), then refresh this page.
      </p>
    </div>
  );
}
