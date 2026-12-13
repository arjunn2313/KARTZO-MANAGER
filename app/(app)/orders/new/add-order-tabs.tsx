"use client";

import { useState } from "react";
import { BatchOrderForm } from "@/components/quick-order/batch-order-form";
import { QuickOrderForm } from "@/components/quick-order/quick-order-form";
import {
  createQuickOrder,
  createQuickOrders,
  phoneOrdersForForm,
} from "../actions";
import {
  OrderForm,
  type CourierOption,
  type ProductOption,
} from "./order-form";
import { PasteOrders } from "./paste-orders";

export function AddOrderTabs(props: {
  products: ProductOption[];
  couriers: CourierOption[];
  today: string;
  staffName: string;
  business: string;
}) {
  const [tab, setTab] = useState<"smart" | "paste" | "single">("smart");
  const [many, setMany] = useState(false);
  const indiaPostFirst = [...props.couriers].sort(
    (a, b) =>
      Number(/india\s*post/i.test(b.name)) -
      Number(/india\s*post/i.test(a.name)),
  );

  if (props.products.length === 0 || props.couriers.length === 0) {
    return (
      <p className="rounded-xl bg-amber-50 p-5 text-sm text-amber-900 ring-1 ring-amber-200">
        Add at least one active product (Products page) and courier (Settings
        page) first.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <div className="inline-flex rounded-lg bg-stone-200/70 p-1">
        {(
          [
            ["smart", "Smart order"],
            ["paste", "Paste from WhatsApp"],
            ["single", "Single order"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`rounded-md px-4 py-1.5 text-sm font-medium transition ${
              tab === key
                ? "bg-white text-stone-900 shadow-sm"
                : "text-stone-600 hover:text-stone-900"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "smart" ? (
        <div className="max-w-2xl space-y-4">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-white p-1 ring-1 ring-stone-200 sm:max-w-sm">
            {(
              [
                [false, "One by one"],
                [true, "Many at once"],
              ] as const
            ).map(([v, text]) => (
              <button
                key={text}
                type="button"
                onClick={() => setMany(v)}
                className={`rounded-lg py-2 text-sm font-semibold ${many === v ? "bg-stone-900 text-white" : "text-stone-500 hover:text-stone-800"}`}
              >
                {text}
              </button>
            ))}
          </div>
          {many ? (
            <BatchOrderForm
              products={props.products}
              couriers={indiaPostFirst.map((c) => ({ id: c.id, name: c.name }))}
              business={props.business}
              staffName={props.staffName}
              saveAll={createQuickOrders}
            />
          ) : (
            <QuickOrderForm
              products={props.products}
              couriers={indiaPostFirst.map((c) => ({ id: c.id, name: c.name }))}
              business={props.business}
              create={createQuickOrder}
              phoneOrders={phoneOrdersForForm}
              takenBy={{ staffName: props.staffName }}
              floatingSave={false}
            bills
            />
          )}
        </div>
      ) : tab === "paste" ? (
        <PasteOrders {...props} />
      ) : (
        <OrderForm {...props} />
      )}
    </div>
  );
}
