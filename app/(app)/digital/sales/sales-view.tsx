"use client";

import { useTransition } from "react";
import { Pager, usePaged } from "@/components/pager";
import type { DpProduct, DpSale } from "@/lib/digital";
import { deleteSale } from "../actions";
import { QuickSale, type DaySales } from "../quick-sale";
import { Card, dayLabel, rs, rs2, useToast } from "../ui";

export function SalesView({ rangeBar, today, products, sales, daySales }: { rangeBar: React.ReactNode; today: string; products: DpProduct[]; sales: DpSale[]; daySales: DaySales }) {
  const { show, node } = useToast();
  const [pending, start] = useTransition();
  const name = new Map(products.map((p) => [p.id, p.name]));
  const { pageItems, pager } = usePaged(sales, "digital-sales", 50);
  const count = sales.reduce((s, x) => s + x.qty, 0);
  const revenue = sales.reduce((s, x) => s + x.qty * x.unit_price, 0);
  const fees = sales.reduce((s, x) => s + x.fee, 0);

  return (
    <div className="space-y-5">
      {node}
      <div id="add" className="scroll-mt-20">
        <QuickSale products={products} today={today} daySales={daySales} />
      </div>
      {rangeBar}
      <Card title={`${count} sale${count === 1 ? "" : "s"} · ${rs(revenue)}`} hint={`Fees ${rs2(fees)} · you receive ${rs2(revenue - fees)}`}>
        {sales.length === 0 ? (
          <p className="text-sm text-stone-500">No sales in this period.</p>
        ) : (
          <>
            <ul className="divide-y divide-stone-100">
              {pageItems.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-sm">
                  <span className="w-28 text-stone-600">{dayLabel(s.date)}</span>
                  <span className="min-w-0 flex-1 truncate font-medium text-stone-900">
                    {name.get(s.product_id) ?? "Ebook"}
                    {s.qty > 1 && <span className="ml-1 rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-700">× {s.qty}</span>}
                    {s.note && <span className="ml-2 text-xs font-normal text-stone-500">{s.note}</span>}
                  </span>
                  <span className="text-xs text-stone-500">fee {rs2(s.fee)}</span>
                  <b className="w-20 text-right">{rs(s.qty * s.unit_price)}</b>
                  <button
                    disabled={pending}
                    onClick={() => start(async () => show(await deleteSale(s.id)))}
                    className="rounded-md px-1.5 text-stone-400 hover:bg-red-50 hover:text-red-600"
                    aria-label="Delete sale"
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
            <Pager {...pager} />
          </>
        )}
      </Card>
    </div>
  );
}
