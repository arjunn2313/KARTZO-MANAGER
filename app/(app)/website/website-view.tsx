"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { deleteProductMatch, fixShopifyOrder, ignoreShopifyOrder, saveShopifySecret } from "./actions";

type Addr = { name?: string; phone?: string; address1?: string; address2?: string; city?: string; province?: string; zip?: string } | null;
type LineItem = { title: string; variant_title?: string | null; quantity: number; current_quantity?: number; price: string };

export type ShopifyRow = {
  shopify_id: number;
  name: string | null;
  received_at: string;
  status: "new" | "imported" | "needs_fix" | "cancelled" | "ignored";
  problem: string | null;
  order_code: string | null;
  fix: { customer_name?: string; phone?: string; pincode?: string; address?: string } | null;
  addr: Addr;
  items: LineItem[] | null;
  total: string | null;
  gateways: string[] | null;
  financial: string | null;
};

type Product = { id: string; name: string };
type Match = { key: string; product_ids: string[] };

const rs = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const variant = (li: LineItem) => (li.variant_title && li.variant_title !== "Default Title" ? li.variant_title : "");
/** Same name the database uses for a Shopify product (kz_shopify_key). */
const keyOf = (li: LineItem) => li.title.trim().toLowerCase() + (variant(li) ? " / " + variant(li).trim().toLowerCase() : "");
const isCod = (r: ShopifyRow) => (r.gateways ?? []).some((g) => /cash on delivery|\(cod\)|^cod$/i.test(g)) && r.financial !== "paid";

const input =
  "mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20";

export function WebsiteView(props: {
  ready: boolean;
  webhookUrl: string;
  local: boolean;
  secretSet: boolean;
  lastWebhook: string | null;
  orders: ShopifyRow[];
  products: Product[];
  matches: Match[];
}) {
  if (!props.ready)
    return (
      <p className="rounded-xl bg-amber-50 p-5 text-sm text-amber-900 ring-1 ring-amber-200">
        Run <b>DATABASE-UPDATE-19.sql</b> in Supabase first (SQL Editor → New query → paste → Run), then refresh this page.
      </p>
    );

  const waiting = props.orders.filter((o) => o.status === "needs_fix");
  return (
    <div className="space-y-5">
      <Setup {...props} />

      {waiting.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">
            Needs your help <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-sm text-amber-800">{waiting.length}</span>
          </h2>
          {waiting.map((o) => (
            <FixCard key={o.shopify_id} order={o} products={props.products} matches={props.matches} />
          ))}
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Recent website orders</h2>
        {props.orders.length === 0 ? (
          <p className="rounded-xl bg-white p-5 text-sm text-stone-500 ring-1 ring-stone-200">
            No orders from the website yet. New orders show up here a few seconds after they are placed.
          </p>
        ) : (
          <div className="overflow-hidden rounded-xl bg-white ring-1 ring-stone-200">
            <ul className="divide-y divide-stone-100">
              {props.orders.map((o) => (
                <OrderLine key={o.shopify_id} o={o} />
              ))}
            </ul>
          </div>
        )}
      </section>

      <Matches matches={props.matches} products={props.products} />
    </div>
  );
}

function Setup({ webhookUrl, local, secretSet, lastWebhook }: { webhookUrl: string; local: boolean; secretSet: boolean; lastWebhook: string | null }) {
  const connected = secretSet && !!lastWebhook;
  const [open, setOpen] = useState(!connected);
  const [secret, setSecret] = useState("");
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  return (
    <section className="rounded-xl bg-white p-4 ring-1 ring-stone-200">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center justify-between gap-3 text-left">
        <div className="flex items-center gap-3">
          <span className={`size-2.5 rounded-full ${connected ? "bg-emerald-500" : secretSet ? "bg-amber-400" : "bg-stone-300"}`} />
          <div>
            <div className="font-semibold">Shopify connection</div>
            <div className="text-sm text-stone-500">
              {connected
                ? `Connected · last message from Shopify ${when(lastWebhook!)}`
                : secretSet
                  ? "Key saved · waiting for the first message from Shopify"
                  : "Not set up yet"}
            </div>
          </div>
        </div>
        <span className="text-sm font-medium text-emerald-700">{open ? "Hide" : "Setup steps"}</span>
      </button>

      {open && (
        <ol className="mt-4 space-y-4 border-t border-stone-100 pt-4 text-sm text-stone-700">
          <Step n={1}>
            In Shopify admin, go to <b>Settings → Notifications</b>, scroll to the bottom and open <b>Webhooks</b>. Click <b>Create webhook</b>.
          </Step>
          <Step n={2}>
            Event: <b>Order creation</b> · Format: <b>JSON</b> · URL: paste this · API version: the newest one · <b>Save</b>.
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <code className="max-w-full truncate rounded-lg bg-stone-100 px-3 py-2 font-mono text-xs text-stone-800">{webhookUrl}</code>
              <button
                onClick={() => {
                  navigator.clipboard?.writeText(webhookUrl);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
                className="rounded-lg bg-stone-900 px-3 py-2 text-xs font-semibold text-white"
              >
                {copied ? "Copied ✓" : "Copy"}
              </button>
            </div>
            {local && (
              <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200">
                This is your laptop&apos;s address, which Shopify can&apos;t reach. Open this page on your live Kartzo site (the Vercel link) and copy
                the address from there.
              </p>
            )}
          </Step>
          <Step n={3}>
            Click <b>Create webhook</b> again: Event <b>Order cancellation</b>, same URL. (Cancelled website orders then become Cancelled here
            too, if they haven&apos;t been dispatched.)
          </Step>
          <Step n={4}>
            Under the webhook list Shopify says <i>&quot;Your webhooks will be signed with …&quot;</i>. Copy that long key and paste it here:
            <div className="mt-2 flex max-w-xl gap-2">
              <input
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                placeholder={secretSet ? "Saved. Paste again only to change it" : "Paste the key from Shopify"}
                className={input + " mt-0 font-mono"}
              />
              <button
                disabled={pending || !secret.trim()}
                onClick={() =>
                  start(async () => {
                    const r = await saveShopifySecret(secret);
                    setMsg({ ok: r.ok, text: r.message });
                    if (r.ok) setSecret("");
                  })
                }
                className="shrink-0 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {pending ? "Saving…" : "Save"}
              </button>
            </div>
            {msg && <p className={`mt-1 text-xs ${msg.ok ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</p>}
          </Step>
          <Step n={5}>
            Back in Shopify, click <b>⋯ → Send test</b> on the Order creation webhook, then refresh this page. The dot above turns green.
          </Step>
        </ol>
      )}
    </section>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-800">{n}</span>
      <div className="min-w-0 flex-1 pt-0.5">{children}</div>
    </li>
  );
}

const STATUS: Record<ShopifyRow["status"], { label: string; cls: string }> = {
  new: { label: "Adding…", cls: "bg-stone-100 text-stone-600" },
  imported: { label: "Added", cls: "bg-emerald-100 text-emerald-800" },
  needs_fix: { label: "Needs fix", cls: "bg-amber-100 text-amber-800" },
  cancelled: { label: "Cancelled", cls: "bg-red-100 text-red-700" },
  ignored: { label: "Ignored", cls: "bg-stone-100 text-stone-500" },
};

function OrderLine({ o }: { o: ShopifyRow }) {
  const s = STATUS[o.status];
  const items = (o.items ?? []).filter((li) => (li.current_quantity ?? li.quantity) > 0);
  return (
    <li className="px-4 py-3 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-semibold">{o.fix?.customer_name || o.addr?.name || "—"}</span>
            <span className="text-xs text-stone-400">Shopify {o.name}</span>
          </div>
          <div className="truncate text-xs text-stone-500">
            {items.map((li) => `${li.quantity}× ${li.title}${variant(li) ? ` (${variant(li)})` : ""}`).join(", ")}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="font-semibold">{rs(Number(o.total ?? 0))}</div>
          <div className="text-xs text-stone-500">{isCod(o) ? "COD" : "Prepaid"}</div>
        </div>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
        <span className={`rounded-full px-2 py-0.5 font-semibold ${s.cls}`}>{s.label}</span>
        {o.order_code && (
          <Link href={`/orders?range=90d&q=${o.order_code}`} className="font-semibold text-emerald-700 hover:underline">
            Kartzo {o.order_code} →
          </Link>
        )}
        <span className="ml-auto text-stone-400">{when(o.received_at)}</span>
      </div>
    </li>
  );
}

function FixCard({ order: o, products, matches }: { order: ShopifyRow; products: Product[]; matches: Match[] }) {
  const a = o.addr ?? {};
  const [name, setName] = useState(o.fix?.customer_name ?? a.name ?? "");
  const [phone, setPhone] = useState(o.fix?.phone ?? a.phone ?? "");
  const [pin, setPin] = useState(o.fix?.pincode ?? a.zip ?? "");
  const [address, setAddress] = useState(
    o.fix?.address ?? [a.address1, a.address2, a.city, a.province].map((x) => (x ?? "").trim()).filter(Boolean).join("\n"),
  );

  // Shopify products Kartzo doesn't know yet
  const known = new Set(matches.map((m) => m.key));
  const names = new Set(products.map((p) => p.name.trim().toLowerCase()));
  const unknown = [
    ...new Map(
      (o.items ?? [])
        .filter((li) => (li.current_quantity ?? li.quantity) > 0)
        .filter((li) => !known.has(keyOf(li)) && !known.has(li.title.trim().toLowerCase()) && !names.has(li.title.trim().toLowerCase()))
        .map((li) => [keyOf(li), li] as const),
    ).values(),
  ];
  const [picks, setPicks] = useState<Record<string, string[]>>(() => Object.fromEntries(unknown.map((li) => [keyOf(li), [""]])));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const allPicked = unknown.every((li) => (picks[keyOf(li)] ?? []).some(Boolean));

  function save() {
    start(async () => {
      const r = await fixShopifyOrder({
        id: o.shopify_id,
        customer_name: name,
        phone,
        pincode: pin,
        address,
        map: unknown.map((li) => ({ key: keyOf(li), product_ids: [...new Set((picks[keyOf(li)] ?? []).filter(Boolean))] })).filter((m) => m.product_ids.length),
      });
      setMsg({ ok: r.ok, text: r.message });
    });
  }

  return (
    <div className="rounded-xl bg-white p-4 ring-1 ring-amber-300">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="font-semibold">
            Shopify {o.name} · {rs(Number(o.total ?? 0))} {isCod(o) ? "COD" : "Prepaid"}
          </div>
          <div className="text-xs text-stone-500">{when(o.received_at)}</div>
        </div>
        <div className="rounded-lg bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900">{o.problem}</div>
      </div>

      {unknown.length > 0 && (
        <div className="mt-3 space-y-3 rounded-lg bg-stone-50 p-3">
          <p className="text-xs text-stone-600">
            Which Kartzo product is this? Kartzo remembers it, so you only do this once per website product. For a combo, add each product.
          </p>
          {unknown.map((li) => {
            const k = keyOf(li);
            const list = picks[k] ?? [""];
            return (
              <div key={k} className="space-y-1.5">
                <div className="text-sm font-medium">
                  {li.title}
                  {variant(li) && <span className="text-stone-500"> · {variant(li)}</span>}
                  <span className="text-stone-500"> · ₹{Number(li.price).toLocaleString("en-IN")}</span>
                </div>
                {list.map((v, i) => (
                  <div key={i} className="flex gap-2">
                    <select
                      value={v}
                      onChange={(e) => setPicks({ ...picks, [k]: list.map((x, j) => (j === i ? e.target.value : x)) })}
                      className={input + " mt-0"}
                    >
                      <option value="">Pick the Kartzo product…</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    {i > 0 && (
                      <button onClick={() => setPicks({ ...picks, [k]: list.filter((_, j) => j !== i) })} className="px-2 text-stone-400 hover:text-red-600" aria-label="Remove">
                        ✕
                      </button>
                    )}
                  </div>
                ))}
                {list.length < 4 && (
                  <button onClick={() => setPicks({ ...picks, [k]: [...list, ""] })} className="text-xs font-medium text-emerald-700">
                    + Combo: add another product
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <label className="block text-xs font-medium text-stone-500">
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} className={input} />
        </label>
        <label className="block text-xs font-medium text-stone-500">
          Phone
          <input value={phone} inputMode="tel" onChange={(e) => setPhone(e.target.value)} className={input} />
        </label>
        <label className="block text-xs font-medium text-stone-500">
          Pincode
          <input value={pin} inputMode="numeric" onChange={(e) => setPin(e.target.value)} className={input} />
        </label>
        <label className="block text-xs font-medium text-stone-500 sm:col-span-3">
          Address
          <textarea value={address} rows={3} onChange={(e) => setAddress(e.target.value)} className={input} />
        </label>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-end gap-3">
        {msg && <span className={`mr-auto text-sm ${msg.ok ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</span>}
        <button
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await ignoreShopifyOrder(o.shopify_id);
              setMsg({ ok: r.ok, text: r.message });
            })
          }
          className="rounded-lg px-3 py-2 text-sm text-stone-500 hover:bg-stone-100"
        >
          Ignore
        </button>
        <button
          disabled={pending || !allPicked}
          onClick={save}
          className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
        >
          {pending ? "Adding…" : "Save & add to Kartzo"}
        </button>
      </div>
    </div>
  );
}

function Matches({ matches, products }: { matches: Match[]; products: Product[] }) {
  const [pending, start] = useTransition();
  if (matches.length === 0) return null;
  const nameOf = new Map(products.map((p) => [p.id, p.name]));
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-lg font-semibold">Product matches</h2>
        <p className="text-sm text-stone-500">Website product → Kartzo product. Remove one to choose again on the next order.</p>
      </div>
      <ul className={`divide-y divide-stone-100 overflow-hidden rounded-xl bg-white ring-1 ring-stone-200 ${pending ? "opacity-60" : ""}`}>
        {matches.map((m) => (
          <li key={m.key} className="flex items-center gap-3 px-4 py-2.5 text-sm">
            <span className="min-w-0 flex-1 truncate capitalize">{m.key}</span>
            <span className="text-stone-400">→</span>
            <span className="min-w-0 flex-1 truncate font-medium">{m.product_ids.map((id) => nameOf.get(id) ?? "Removed product").join(" + ")}</span>
            <button onClick={() => start(async () => void (await deleteProductMatch(m.key)))} className="text-xs text-stone-400 hover:text-red-600">
              Remove
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
