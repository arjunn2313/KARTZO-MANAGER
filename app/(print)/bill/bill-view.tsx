"use client";

import { toPng } from "html-to-image";
import { useRef, useState } from "react";

export type BillOrder = {
  id: string;
  order_code: string;
  order_date: string;
  customer_name: string;
  phone: string | null;
  address: string | null;
  pincode: string | null;
  payment_mode: "cod" | "paid";
  order_type: "normal" | "replacement";
  order_value: number;
  advance_paid: number;
  cod_balance: number;
  tracking_id: string | null;
  notes: string | null;
  status: string;
  courier: { name: string } | null;
  items: { qty: number; unit_price: number; product: { name: string } | null }[];
};

type Business = { name: string; address: string; phone: string; note: string };

const rs = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
const dmy = (iso: string) => iso.split("-").reverse().join("-");

/** Works out the bill lines from what was saved: item prices, then discount / shipping so the total is the order amount. */
function billLines(o: BillOrder) {
  const repl = o.order_type === "replacement";
  const lines = o.items.map((i) => ({ name: i.product?.name ?? "Product", qty: i.qty, rate: repl ? 0 : i.unit_price, amount: repl ? 0 : i.unit_price * i.qty }));
  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const m = (o.notes ?? "").match(/extra shipping\s*₹?\s*([\d,]+)/i);
  const shipping = repl ? 0 : m ? Number(m[1].replace(/,/g, "")) : 0;
  const diff = repl ? 0 : o.order_value - subtotal - shipping;
  return {
    repl,
    lines,
    subtotal,
    shipping,
    discount: diff < 0 ? -diff : 0,
    /** paid more than the item prices (e.g. full price on a far prepaid order) */
    delivery: diff > 0 ? diff : 0,
    total: repl ? 0 : o.order_value,
  };
}

export function BillView({ orders, business }: { orders: BillOrder[]; business: Business }) {
  const single = orders.length === 1;
  return (
    <div className="min-h-screen bg-stone-200 py-6 print:bg-white print:py-0">
      <style>{`.bill { -webkit-print-color-adjust: exact; print-color-adjust: exact; } @media print { @page { size: A5; margin: 8mm; } .bill { box-shadow: none !important; } .bill-page { break-after: page; } .bill-page:last-child { break-after: auto; } }`}</style>
      <div className="mx-auto mb-4 flex max-w-[560px] flex-wrap items-center justify-between gap-3 px-4 print:hidden">
        <div className="text-sm text-stone-600">
          {orders.length} bill{orders.length === 1 ? "" : "s"}
          {!single && " · each prints on its own A5 page"}
        </div>
        <button onClick={() => window.print()} className="rounded-lg bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-800">
          Print {single ? "bill" : `all ${orders.length}`}
        </button>
      </div>
      <div className="space-y-6 print:space-y-0">
        {orders.map((o) => (
          <Bill key={o.id} order={o} business={business} />
        ))}
      </div>
    </div>
  );
}

function Bill({ order: o, business }: { order: BillOrder; business: Business }) {
  const ref = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const b = billLines(o);
  const fileName = `Bill-${o.order_code}.png`;
  const cod = !b.repl && o.payment_mode === "cod" && o.cod_balance > 0;
  const paid = b.repl ? 0 : o.order_value - o.cod_balance;

  async function image() {
    if (!ref.current) throw new Error("no bill");
    return toPng(ref.current, { pixelRatio: 2, backgroundColor: "#ffffff", cacheBust: true });
  }
  async function share() {
    setBusy(true);
    setNote(null);
    try {
      const url = await image();
      const blob = await (await fetch(url)).blob();
      const file = new File([blob], fileName, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: `Bill ${o.order_code}` });
      } else {
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        a.click();
        setNote("Image downloaded. Attach it in WhatsApp.");
      }
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") setNote("Couldn't make the image. Use Print instead.");
    }
    setBusy(false);
  }

  return (
    <div className="bill-page mx-auto max-w-[560px] px-4 print:max-w-none print:px-0">
      <div ref={ref} className="bill rounded-xl bg-white p-6 text-stone-900 shadow-sm print:rounded-none print:p-0">
        {/* header */}
        <div className="flex items-start justify-between gap-4 border-b-2 border-stone-900 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="grid size-8 place-items-center rounded-lg bg-emerald-500 text-sm font-bold text-emerald-950">{business.name.slice(0, 1).toUpperCase()}</span>
              <span className="text-xl font-bold tracking-tight">{business.name}</span>
            </div>
            {business.address && <div className="mt-1 text-xs whitespace-pre-line text-stone-600">{business.address}</div>}
            {business.phone && <div className="text-xs text-stone-600">Ph: {business.phone}</div>}
          </div>
          <div className="text-right">
            <div className="text-xs font-semibold tracking-[0.2em] text-stone-500 uppercase">{b.repl ? "Replacement" : "Bill"}</div>
            <div className="mt-0.5 text-base font-bold">{o.order_code}</div>
            <div className="text-xs text-stone-600">Date: {dmy(o.order_date)}</div>
          </div>
        </div>

        {/* customer */}
        <div className="mt-3 grid grid-cols-2 gap-4 text-xs">
          <div>
            <div className="font-semibold tracking-wide text-stone-500 uppercase">Bill to</div>
            <div className="mt-0.5 text-sm font-semibold">{o.customer_name}</div>
            <div className="whitespace-pre-line text-stone-700">{o.address}</div>
            {o.phone && <div className="mt-0.5 text-stone-700">Mob: {o.phone}</div>}
          </div>
          <div className="text-right">
            <div className="font-semibold tracking-wide text-stone-500 uppercase">Payment</div>
            <div className="mt-0.5 text-sm font-semibold">{b.repl ? "No charge" : cod ? "Cash on delivery" : "Prepaid"}</div>
            {o.courier?.name && <div className="mt-2 text-stone-600">Courier: {o.courier.name}</div>}
            {o.tracking_id && <div className="font-mono text-stone-700">{o.tracking_id}</div>}
          </div>
        </div>

        {/* items */}
        <table className="mt-4 w-full text-sm">
          <thead>
            <tr className="border-y border-stone-300 text-left text-[11px] tracking-wide text-stone-500 uppercase">
              <th className="py-1.5 font-semibold">Item</th>
              <th className="py-1.5 text-right font-semibold">Qty</th>
              <th className="py-1.5 text-right font-semibold">Rate</th>
              <th className="py-1.5 text-right font-semibold">Amount</th>
            </tr>
          </thead>
          <tbody>
            {b.lines.map((l, i) => (
              <tr key={i} className="border-b border-stone-100">
                <td className="py-1.5">{l.name}</td>
                <td className="py-1.5 text-right">{l.qty}</td>
                <td className="py-1.5 text-right">{rs(l.rate)}</td>
                <td className="py-1.5 text-right">{rs(l.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* totals */}
        <div className="mt-2 ml-auto w-60 space-y-1 text-sm">
          {(b.discount > 0 || b.shipping > 0 || b.delivery > 0) && <Row label="Subtotal" value={rs(b.subtotal)} />}
          {b.discount > 0 && <Row label="Discount" value={`− ${rs(b.discount)}`} />}
          {b.delivery > 0 && <Row label="Delivery charge" value={`+ ${rs(b.delivery)}`} />}
          {b.shipping > 0 && <Row label="Shipping charge" value={`+ ${rs(b.shipping)}`} />}
          <div className="flex justify-between border-t-2 border-stone-900 pt-1.5 text-base font-bold">
            <span>Total</span>
            <span>{b.repl ? "₹0" : rs(b.total)}</span>
          </div>
          {!b.repl && (
            <>
              {paid > 0 && <Row label={cod ? "Advance paid" : "Paid"} value={rs(paid)} />}
              {cod && (
                <div className="flex justify-between rounded-md bg-stone-900 px-2 py-1 text-sm font-bold text-white">
                  <span>To pay on delivery</span>
                  <span>{rs(o.cod_balance)}</span>
                </div>
              )}
            </>
          )}
        </div>

        {b.repl && <p className="mt-3 text-xs text-stone-600">Free replacement. Nothing to pay.</p>}

        <div className="mt-6 border-t border-dashed border-stone-300 pt-3 text-center text-xs text-stone-500">
          {business.note || `Thank you for shopping with ${business.name}!`}
        </div>
      </div>

      <div className="mt-2 flex items-center justify-end gap-2 print:hidden">
        {note && <span className="mr-auto text-xs text-stone-600">{note}</span>}
        <button onClick={share} disabled={busy} className="rounded-lg bg-[#25D366] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">
          {busy ? "Making image…" : "Share / save image"}
        </button>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between text-stone-700">
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
