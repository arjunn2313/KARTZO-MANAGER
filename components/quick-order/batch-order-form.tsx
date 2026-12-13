"use client";

import { useState, useTransition } from "react";
import { buildAddress, itemref, postbulkBlock } from "@/lib/address";
import { lookupPin, smartFillMessage, type PinResult } from "@/lib/address-actions";
import { copyText } from "@/lib/dispatch";
import { isKeralaPin } from "@/lib/shipping";
import type { QuickCourier, QuickOrderInput, QuickProduct } from "@/lib/quick-order";

const rs = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
const field =
  "w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 outline-none placeholder:text-stone-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20";
const label = "mb-1 block text-xs font-medium text-stone-500";
const officeBase = (o: string) => o.replace(/\s*\(.*?\)\s*$/, "").replace(/\s+/g, " ").trim();

type Row = {
  key: number;
  name: string;
  phone: string;
  pincode: string;
  house: string;
  place: string;
  po: string;
  pin: PinResult;
  warnings: string[];
  /** pincodes to offer when the customer's pincode looks wrong */
  pins: { pincode: string; office: string; district: string }[];
  /** the message said COD / prepaid, different from the batch setting */
  paymentNote: "cod" | "paid" | null;
  open: boolean;
};

type SavedRow = { code: string; name: string; phone: string; block: string; confirm: string };

/** WhatsApp copies of several messages start each one with "[02/11/26, 10:05 pm] Name:" — split there. */
function splitMessages(text: string): string[] {
  const parts = text.split(/\n(?=\s*\[?\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4},?\s+\d{1,2}:\d{2})/);
  return parts.map((p) => p.trim()).filter(Boolean);
}

/**
 * "Many at once": choose product, payment, courier and who took them once,
 * then paste customer messages one after another, check the list and save them together.
 */
export function BatchOrderForm({
  products,
  couriers,
  business,
  staffName,
  saveAll,
}: {
  products: QuickProduct[];
  couriers: QuickCourier[];
  business: string;
  staffName: string;
  saveAll: (inputs: QuickOrderInput[]) => Promise<{ ok: true; codes: string[] } | { ok: false; message: string }>;
}) {
  const [qty, setQty] = useState<Record<string, number>>({});
  const [mode, setMode] = useState<"cod" | "paid">("cod");
  const [kind, setKind] = useState<"normal" | "replacement">("normal");
  const [offer, setOffer] = useState("");
  const [price, setPrice] = useState<"discount" | "full">("discount");
  const [extra, setExtra] = useState("");
  const [courierId, setCourierId] = useState<string | null>(couriers[0]?.id ?? null);
  const [who, setWho] = useState<"owner" | "staff">("owner");
  const [paste, setPaste] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [nextKey, setNextKey] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedRow[] | null>(null);
  const [copied, setCopied] = useState(false);
  const [adding, startAdd] = useTransition();
  const [saving, startSave] = useTransition();
  const [, startLookup] = useTransition();

  const chosen = products.filter((p) => (qty[p.id] ?? 0) > 0).map((p) => ({ ...p, qty: qty[p.id] }));
  const repl = kind === "replacement";
  const list = chosen.reduce((s, p) => s + (mode === "paid" && price === "discount" ? p.price_paid : p.price_cod) * p.qty, 0);
  const extraN = repl ? 0 : Number(extra) || 0;
  const value = repl ? 0 : (offer === "" ? list : Number(offer) || 0) + extraN;
  const ref = itemref(chosen) + (repl ? " (REPLACEMENT)" : "");

  const addressOf = (r: Row) =>
    buildAddress({ house: r.house, place: r.place, po: r.po, district: r.pin?.info.district ?? "", state: r.pin?.info.state ?? "", pincode: r.pincode });
  const problemsOf = (r: Row) => {
    const p: string[] = [];
    if (r.name.trim().length < 2) p.push("name");
    if (!/^[6-9]\d{9}$/.test(r.phone)) p.push("phone");
    if (!r.pin) p.push("pincode");
    if (!r.house.trim() && !r.place.trim()) p.push("house / place");
    if (!r.po.trim()) p.push("post office");
    else if (r.pin && !r.pin.info.offices.some((o) => officeBase(o).toLowerCase() === r.po.trim().toLowerCase())) p.push("post office doesn't match pincode");
    return p;
  };

  function addFromPaste() {
    const messages = splitMessages(paste);
    if (!messages.length) return;
    startAdd(async () => {
      const added: Row[] = [];
      let k = nextKey;
      for (const m of messages) {
        const g = await smartFillMessage(m);
        added.push({
          key: k++,
          name: g.name,
          phone: g.phone,
          pincode: g.pincode,
          house: g.house,
          place: g.place,
          po: g.po,
          pin: g.pin,
          warnings: g.warnings,
          pins: g.pinSuggestions,
          paymentNote: g.payment,
          open: false,
        });
      }
      setNextKey(k);
      setRows((r) => [...r, ...added]);
      setPaste("");
    });
  }

  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  function applySuggestion(key: number, s: { pincode: string; office: string }) {
    update(key, { pincode: s.pincode, po: s.office, pin: null, warnings: [], pins: [] });
    startLookup(async () => update(key, { pin: await lookupPin(s.pincode) }));
  }
  function changePin(key: number, v: string) {
    const p = v.replace(/\D/g, "").slice(0, 6);
    update(key, { pincode: p, pin: null });
    if (p.length === 6) startLookup(async () => update(key, { pin: await lookupPin(p) }));
  }

  const ready = rows.filter((r) => !problemsOf(r).length);
  const blocked = rows.length - ready.length;
  const setupProblem = !chosen.length ? "Pick the product" : couriers.length && !courierId ? "Pick the courier" : null;

  function save() {
    setError(null);
    startSave(async () => {
      const inputs: QuickOrderInput[] = rows.map((r) => ({
        customer_name: r.name,
        phone: r.phone,
        pincode: r.pincode,
        address: addressOf(r),
        order_type: kind,
        payment_mode: repl ? "paid" : mode,
        order_value: value,
        advance_paid: repl ? 0 : mode === "paid" ? value : 0,
        notes: [extraN > 0 ? `Extra shipping ${rs(extraN)}` : "", !repl && mode === "paid" && price === "full" ? "Prepaid at full price" : ""].filter(Boolean).join(" · "),
        courier_id: courierId,
        taken_by: who,
        items: chosen.map((p) => ({ product_id: p.id, qty: p.qty })),
      }));
      const r = await saveAll(inputs);
      if (!r.ok) return setError(r.message);
      const pay = repl ? "Free replacement — nothing to pay" : mode === "cod" ? `${rs(value)} — pay when the parcel arrives` : `${rs(value)} — paid ✓`;
      setSaved(
        rows.map((row, i) => {
          const address = addressOf(row);
          return {
            code: r.codes[i],
            name: row.name,
            phone: row.phone,
            block: postbulkBlock({ name: row.name, address, phone: row.phone, paymentMode: repl ? "paid" : mode, codAmount: repl || mode === "paid" ? 0 : value, itemref: ref }),
            confirm: [
              `Hi ${row.name.trim()} 🙏`,
              `Thank you for ordering from ${business}. Please check your order details:`,
              ``,
              `📦 ${ref}`,
              `💰 ${pay}`,
              `📍 ${row.name.trim().toUpperCase()}`,
              address,
              `📞 ${row.phone}`,
              ``,
              `Reply *OK* if everything is correct. If anything is wrong, tell us now so your parcel isn't delayed.`,
            ].join("\n"),
          };
        }),
      );
      setRows([]);
      window.scrollTo({ top: 0 });
    });
  }

  /* ---------- saved ---------- */
  if (saved)
    return (
      <div className="space-y-4">
        <div className="rounded-2xl bg-emerald-700 p-5 text-white">
          <div className="text-sm text-emerald-100">Saved ✓</div>
          <div className="mt-1 text-2xl font-semibold tracking-tight">
            {saved.length} order{saved.length === 1 ? "" : "s"}: {saved[0].code}
            {saved.length > 1 ? ` – ${saved[saved.length - 1].code}` : ""}
          </div>
          <p className="mt-1 text-sm text-emerald-100">Send each customer their confirmation.</p>
        </div>
        <button
          type="button"
          onClick={async () => {
            if (await copyText(saved.map((s) => s.block).join("\n\n"))) {
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }
          }}
          className="w-full rounded-xl bg-white py-2.5 text-sm font-semibold text-stone-800 ring-1 ring-stone-300"
        >
          {copied ? "Copied ✓" : `Copy all ${saved.length} for group`}
        </button>
        <a
          href={`/bill?codes=${saved.map((x) => x.code).join(",")}`}
          target="_blank"
          rel="noreferrer"
          className="block w-full rounded-xl bg-white py-2.5 text-center text-sm font-semibold text-stone-800 ring-1 ring-stone-300"
        >
          Bills for all {saved.length} →
        </a>
        <ul className="divide-y divide-stone-100 rounded-2xl bg-white ring-1 ring-stone-200">
          {saved.map((s) => (
            <li key={s.code} className="flex items-center gap-3 px-4 py-2.5">
              <span className="min-w-0 flex-1 truncate text-sm">
                <b className="text-stone-900">{s.code}</b> <span className="text-stone-600">{s.name}</span>
              </span>
              <a
                href={`https://wa.me/91${s.phone}?text=${encodeURIComponent(s.confirm)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 rounded-lg bg-[#25D366] px-3 py-1.5 text-xs font-semibold text-white"
              >
                Send confirmation
              </a>
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => setSaved(null)} className="w-full rounded-xl bg-stone-900 py-3 text-sm font-semibold text-white">
          + Add more ({chosen.length ? ref : "same settings"})
        </button>
      </div>
    );

  /* ---------- form ---------- */
  return (
    <div className="space-y-4">
      {/* 1. shared settings */}
      <section className="rounded-2xl bg-white p-4 ring-1 ring-stone-200">
        <h2 className="text-sm font-semibold text-stone-900">1. Same for all these orders</h2>
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap gap-2">
            {products.map((p) => {
              const n = qty[p.id] ?? 0;
              return (
                <div key={p.id} className={`flex items-center gap-1 rounded-xl py-1 pr-1 pl-3 ring-1 ${n ? "bg-emerald-50 ring-emerald-300" : "ring-stone-200"}`}>
                  <button type="button" onClick={() => setQty({ ...qty, [p.id]: n || 1 })} className="text-sm font-semibold text-stone-800">
                    {p.name}
                  </button>
                  {n ? (
                    <>
                      <Step onClick={() => setQty({ ...qty, [p.id]: n - 1 })}>−</Step>
                      <span className="w-5 text-center text-sm font-semibold">{n}</span>
                      <Step onClick={() => setQty({ ...qty, [p.id]: Math.min(50, n + 1) })}>+</Step>
                    </>
                  ) : (
                    <Step onClick={() => setQty({ ...qty, [p.id]: 1 })}>+</Step>
                  )}
                </div>
              );
            })}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className={label}>Order type</label>
              <Segment value={kind} onChange={(v) => setKind(v as "normal" | "replacement")} options={[["normal", "New order"], ["replacement", "Replacement"]]} />
            </div>
            <div>
              <label className={label}>Taken by</label>
              <Segment value={who} onChange={(v) => setWho(v as "owner" | "staff")} options={[["owner", "Me"], ["staff", staffName || "Staff"]]} />
            </div>
            {!repl && (
              <div>
                <label className={label}>Payment</label>
                <Segment
                  value={mode}
                  onChange={(v) => {
                    setMode(v as "cod" | "paid");
                    setOffer("");
                  }}
                  options={[["cod", "COD"], ["paid", "Prepaid"]]}
                />
                {mode === "paid" && (
                  <div className="mt-2">
                    <Segment
                      value={price}
                      onChange={(v) => {
                        setPrice(v as "discount" | "full");
                        setOffer("");
                      }}
                      options={[["discount", "Discount price"], ["full", "Full price"]]}
                    />
                  </div>
                )}
              </div>
            )}
            {!repl && (
              <div>
                <label className={label}>Amount per order {offer !== "" ? `(normal ${rs(list)})` : ""}</label>
                <div className="relative">
                  <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-stone-400">₹</span>
                  <input
                    value={offer === "" ? (list ? String(list) : "") : offer}
                    onChange={(e) => {
                      const v = e.target.value.replace(/\D/g, "");
                      setOffer(v === String(list) ? "" : v);
                    }}
                    inputMode="numeric"
                    className={`${field} pl-7 font-semibold`}
                  />
                </div>
                <div className="mt-2 flex items-center gap-1.5">
                  <span className="text-xs text-stone-500">Extra shipping</span>
                  {[0, 30, 50, 100].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setExtra(n ? String(n) : "")}
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${extraN === n ? "bg-stone-900 text-white ring-stone-900" : "bg-white text-stone-600 ring-stone-200"}`}
                    >
                      {n ? `+${n}` : "None"}
                    </button>
                  ))}
                  <input
                    value={extra}
                    onChange={(e) => setExtra(e.target.value.replace(/\D/g, ""))}
                    inputMode="numeric"
                    placeholder="₹"
                    className="w-16 rounded-md border border-stone-300 px-2 py-0.5 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
              </div>
            )}
            {couriers.length > 1 && (
              <div className="sm:col-span-2">
                <label className={label}>Courier</label>
                <Segment value={courierId ?? ""} onChange={setCourierId} options={couriers.map((c) => [c.id, c.name])} />
              </div>
            )}
          </div>
          {chosen.length > 0 && (
            <p className="rounded-lg bg-stone-50 px-3 py-2 text-xs text-stone-600 ring-1 ring-stone-200">
              Each order: <b className="text-stone-900">{ref}</b> · {repl ? "replacement, nothing to collect" : mode === "cod" ? `COD ${rs(value)}` : `Prepaid ${rs(value)}${price === "full" ? " (full price)" : ""}`}
              {extraN > 0 ? ` incl. ${rs(extraN)} shipping` : ""} ·
              taken by {who === "owner" ? "me" : staffName || "staff"}
            </p>
          )}
        </div>
      </section>

      {/* 2. paste */}
      <section className="rounded-2xl bg-white p-4 ring-1 ring-stone-200">
        <h2 className="text-sm font-semibold text-stone-900">2. Paste each customer&apos;s message</h2>
        <p className="mt-0.5 text-xs text-stone-500">
          Paste one message and tap Add, then the next. Several messages copied together from WhatsApp (with the date and time on top) are split for you.
        </p>
        <textarea
          value={paste}
          onChange={(e) => setPaste(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) addFromPaste();
          }}
          rows={4}
          placeholder={"Muneer\nAlfiya manzil, Edakulangara po\nKarunagappally, Kollam 690523\n9947123253"}
          className={`${field} mt-2`}
        />
        <button
          type="button"
          onClick={addFromPaste}
          disabled={!paste.trim() || adding}
          className="mt-2 w-full rounded-lg bg-stone-900 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
        >
          {adding ? "Reading…" : "Add to list ↓"} <span className="font-normal text-white/60">(Ctrl + Enter)</span>
        </button>
      </section>

      {/* 3. list */}
      {rows.length > 0 && (
        <section className="rounded-2xl bg-white ring-1 ring-stone-200">
          <div className="flex items-center justify-between gap-3 border-b border-stone-100 px-4 py-3">
            <h2 className="text-sm font-semibold text-stone-900">3. Check the list ({rows.length})</h2>
            {blocked > 0 && <span className="text-xs font-medium text-red-600">{blocked} need fixing</span>}
          </div>
          <ul className="divide-y divide-stone-100">
            {rows.map((r, i) => {
              const probs = problemsOf(r);
              const poKnown = !r.pin || !r.po || r.pin.info.offices.some((o) => officeBase(o).toLowerCase() === r.po.trim().toLowerCase());
              return (
                <li key={r.key} className={probs.length ? "bg-red-50/40" : ""}>
                  <div className="flex items-start gap-3 px-4 py-3">
                    <span className="mt-0.5 w-5 text-right text-xs text-stone-400">{i + 1}</span>
                    <button type="button" onClick={() => update(r.key, { open: !r.open })} className="min-w-0 flex-1 text-left">
                      <div className="text-sm">
                        <b className="text-stone-900">{r.name || "No name"}</b> <span className="font-mono text-xs text-stone-500">{r.phone || "no phone"}</span>
                      </div>
                      {r.pin && !isKeralaPin(r.pincode) && (
                        <span className="mr-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">FAR · {r.pin.info.state}</span>
                      )}
                      <div className="truncate text-xs text-stone-500">
                        {[r.house, r.place.replace(/\n/g, ", "), r.po && `${r.po} PO`, r.pin ? `${r.pin.info.district} - ${r.pincode}` : r.pincode].filter(Boolean).join(", ")}
                      </div>
                      {(probs.length > 0 || r.warnings.length > 0 || !poKnown || (r.paymentNote && !repl && r.paymentNote !== mode)) && (
                        <div className="mt-1 space-y-0.5 text-[11px]">
                          {probs.length > 0 && <div className="font-medium text-red-600">Missing / wrong: {probs.join(", ")}</div>}
                          {r.warnings.map((w) => (
                            <div key={w} className="text-red-600">
                              {w}
                            </div>
                          ))}
                          {!poKnown && <div className="text-amber-700">“{r.po}” isn&apos;t a post office of {r.pincode}: tap the row to pick the right one</div>}
                          {r.paymentNote && !repl && r.paymentNote !== mode && (
                            <div className="text-amber-700">The message says {r.paymentNote === "cod" ? "COD" : "prepaid"}, this list is {mode === "cod" ? "COD" : "prepaid"}</div>
                          )}
                        </div>
                      )}
                    </button>
                    {r.pins.length > 0 && (
                      <span className="flex shrink-0 flex-col gap-1">
                        {r.pins.slice(0, 2).map((s) => (
                          <button
                            key={s.pincode + s.office}
                            type="button"
                            onClick={() => applySuggestion(r.key, s)}
                            className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-800 ring-1 ring-sky-300"
                          >
                            Use {s.pincode} · {s.office}
                          </button>
                        ))}
                      </span>
                    )}
                    <span className={`mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${probs.length ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-800"}`}>
                      {probs.length ? "Fix" : "OK"}
                    </span>
                    <button type="button" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} className="shrink-0 rounded-md px-1.5 text-stone-400 hover:bg-stone-100" aria-label="Remove">
                      ✕
                    </button>
                  </div>
                  {r.open && (
                    <div className="grid gap-2 px-4 pb-4 sm:grid-cols-2 sm:pl-12">
                      <div>
                        <label className={label}>Name</label>
                        <input value={r.name} onChange={(e) => update(r.key, { name: e.target.value })} className={field} />
                      </div>
                      <div>
                        <label className={label}>Mobile</label>
                        <input
                          value={r.phone}
                          onChange={(e) => update(r.key, { phone: e.target.value.replace(/\D/g, "").slice(-10) })}
                          inputMode="numeric"
                          className={`${field} font-mono`}
                        />
                      </div>
                      <div>
                        <label className={label}>Pincode {r.pin ? `· ${r.pin.info.district}` : ""}</label>
                        <input value={r.pincode} onChange={(e) => changePin(r.key, e.target.value)} inputMode="numeric" className={`${field} font-mono`} />
                      </div>
                      <div>
                        <label className={label}>House</label>
                        <input value={r.house} onChange={(e) => update(r.key, { house: e.target.value })} className={field} />
                      </div>
                      <div>
                        <label className={label}>Place (one per line)</label>
                        <textarea value={r.place} onChange={(e) => update(r.key, { place: e.target.value })} rows={2} className={field} />
                      </div>
                      <div>
                        <label className={label}>Post office</label>
                        <input value={r.po} onChange={(e) => update(r.key, { po: e.target.value })} className={field} />
                        {r.pin && (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {r.pin.info.offices.map((o) => (
                              <button
                                key={o}
                                type="button"
                                onClick={() => update(r.key, { po: officeBase(o) })}
                                className={`rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${
                                  r.po.toLowerCase() === officeBase(o).toLowerCase() ? "bg-emerald-700 text-white ring-emerald-700" : "bg-white text-stone-700 ring-stone-200"
                                }`}
                              >
                                {officeBase(o)}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* save */}
      {rows.length > 0 && (
        <div className="rounded-2xl bg-white p-4 ring-1 ring-stone-200">
          {error && <p className="mb-2 text-sm font-medium text-red-600">{error}</p>}
          {!error && (setupProblem || blocked > 0) && (
            <p className="mb-2 text-xs text-stone-500">{setupProblem ?? `Fix the ${blocked} order${blocked === 1 ? "" : "s"} marked “Fix” (tap to edit) or remove them.`}</p>
          )}
          <button
            type="button"
            onClick={save}
            disabled={saving || !!setupProblem || blocked > 0}
            className="w-full rounded-xl bg-emerald-700 py-3 text-base font-semibold text-white disabled:opacity-40"
          >
            {saving ? "Saving…" : `Save all ${rows.length} order${rows.length === 1 ? "" : "s"}`}
          </button>
        </div>
      )}
    </div>
  );
}

function Segment({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: (readonly [string, string])[] }) {
  return (
    <div className="flex gap-1 rounded-lg bg-stone-100 p-1">
      {options.map(([k, text]) => (
        <button
          key={k}
          type="button"
          onClick={() => onChange(k)}
          className={`flex-1 truncate rounded-md px-2 py-1.5 text-sm font-semibold ${value === k ? "bg-white text-stone-900 shadow-sm" : "text-stone-500"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

function Step({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="grid size-7 place-items-center rounded-lg bg-white text-base font-semibold text-stone-700 ring-1 ring-stone-300">
      {children}
    </button>
  );
}
