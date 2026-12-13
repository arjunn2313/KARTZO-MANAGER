"use client";

import { useState, useTransition } from "react";
import type { DpProduct } from "@/lib/digital";
import { deleteProduct, saveProduct } from "../actions";
import { Card, field, label, rs, rs2, useToast } from "../ui";

type Draft = { id: string | null; name: string; price: string; fee: string; active: boolean };
const empty: Draft = { id: null, name: "", price: "", fee: "5.9", active: true };

export function ProductsView({ products }: { products: DpProduct[] }) {
  const { show, node } = useToast();
  const [pending, start] = useTransition();
  const [draft, setDraft] = useState<Draft | null>(null);
  const price = Number(draft?.price) || 0;
  const fee = Number(draft?.fee) || 0;

  function save() {
    if (!draft) return;
    start(async () => {
      const r = await saveProduct({ id: draft.id, name: draft.name, price, fee_percent: fee, active: draft.active });
      show(r);
      if (r.ok) setDraft(null);
    });
  }

  return (
    <div className="space-y-5">
      {node}
      <Card
        right={
          !draft && (
            <button onClick={() => setDraft(empty)} className="rounded-lg bg-emerald-700 px-3 py-1.5 text-sm font-semibold text-white">
              + Add ebook
            </button>
          )
        }
        title="Your ebooks"
      >
        <ul className="divide-y divide-stone-100">
          {products.map((p) => (
            <li key={p.id} className={`flex flex-wrap items-center gap-x-4 gap-y-1 py-3 ${p.active ? "" : "opacity-50"}`}>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-stone-900">{p.name}</span>
                <span className="text-xs text-stone-500">
                  {rs(p.price)} · fee {p.fee_percent}% ({rs2(Math.round(p.price * p.fee_percent) / 100)}) · you get {rs2(p.price - Math.round(p.price * p.fee_percent) / 100)}
                  {!p.active && " · off"}
                </span>
              </span>
              <button
                onClick={() => setDraft({ id: p.id, name: p.name, price: String(p.price), fee: String(p.fee_percent), active: p.active })}
                className="rounded-lg px-3 py-1.5 text-sm font-medium text-stone-700 ring-1 ring-stone-300 hover:bg-stone-50"
              >
                Edit
              </button>
            </li>
          ))}
          {!products.length && <li className="py-3 text-sm text-stone-500">No ebooks yet.</li>}
        </ul>
      </Card>

      {draft && (
        <Card title={draft.id ? "Edit ebook" : "New ebook"}>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-3">
              <label className={label}>Name</label>
              <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="PPL Workout Plan" className={field} />
            </div>
            <div>
              <label className={label}>Price</label>
              <input value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value.replace(/\D/g, "") })} inputMode="numeric" placeholder="₹199" className={field} />
            </div>
            <div>
              <label className={label}>Platform fee % (Superprofile 5% + GST = 5.9)</label>
              <input value={draft.fee} onChange={(e) => setDraft({ ...draft, fee: e.target.value.replace(/[^\d.]/g, "") })} inputMode="decimal" className={field} />
            </div>
            <label className="flex items-center gap-2 self-end pb-2 text-sm text-stone-700">
              <input type="checkbox" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} className="size-4 accent-emerald-700" />
              Selling now (shows a +1 button)
            </label>
          </div>
          <p className="mt-3 text-xs text-stone-600">
            Each sale: {rs(price)} − fee {rs2(Math.round(price * fee) / 100)} = you get <b>{rs2(price - Math.round(price * fee) / 100)}</b>
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button disabled={pending || !draft.name.trim() || !draft.price} onClick={save} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">
              Save
            </button>
            <button onClick={() => setDraft(null)} className="rounded-lg px-4 py-2 text-sm text-stone-600 ring-1 ring-stone-300">
              Cancel
            </button>
            {draft.id && (
              <button
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const r = await deleteProduct(draft.id!);
                    show(r);
                    if (r.ok) setDraft(null);
                  })
                }
                className="ml-auto rounded-lg px-4 py-2 text-sm text-red-600 ring-1 ring-red-200"
              >
                Delete
              </button>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
