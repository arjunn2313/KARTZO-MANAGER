"use client";

import { useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import { saveStaffPayInfo, setWeekPaid, type Result } from "./actions";

const rs = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
const short = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

/**
 * "Pay <name>": the staff's UPI QR (uploaded once) and a Friday reminder for last week's salary.
 * Weeks run Sunday → Saturday and are paid on the next Friday.
 */
export function PayCard({
  staffName,
  qr,
  upi,
  today,
  lastWeek,
  olderDue,
  onToast,
}: {
  staffName: string;
  qr: string;
  upi: string;
  today: string;
  /** the week before this one, and what's still due for it */
  lastWeek: { start: string; end: string; due: number } | null;
  /** still due from weeks before last week */
  olderDue: number;
  onToast: (r: Result) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [big, setBig] = useState(false);
  const [editUpi, setEditUpi] = useState(false);
  const [upiText, setUpiText] = useState(upi);
  const [pending, startTransition] = useTransition();

  const friday = new Date(today + "T00:00:00Z").getUTCDay() === 5;
  const due = lastWeek?.due ?? 0;
  const label = lastWeek ? `${short(lastWeek.start)} – ${short(lastWeek.end)}` : "";
  const upiLink = upi
    ? `upi://pay?pa=${encodeURIComponent(upi)}&pn=${encodeURIComponent(staffName)}&cu=INR${due ? `&am=${due}` : ""}&tn=${encodeURIComponent(`Salary ${label}`)}`
    : "";

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) return onToast({ ok: false, message: "Choose an image of the QR" });
    if (file.size > 5 * 1024 * 1024) return onToast({ ok: false, message: "Image must be under 5 MB" });
    setUploading(true);
    const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
    const path = `staff/qr-${crypto.randomUUID()}.${ext}`;
    const supabase = createClient();
    const { error } = await supabase.storage.from("product-images").upload(path, file, { cacheControl: "31536000", contentType: file.type });
    if (error) {
      setUploading(false);
      return onToast({ ok: false, message: error.message.includes("Bucket not found") ? "Run DATABASE-UPDATE-2.sql in Supabase first" : error.message });
    }
    const url = supabase.storage.from("product-images").getPublicUrl(path).data.publicUrl;
    onToast(await saveStaffPayInfo({ qr: url }));
    setUploading(false);
  }

  function markPaid() {
    if (!lastWeek) return;
    startTransition(async () => onToast(await setWeekPaid({ from: lastWeek.start, to: lastWeek.end, paid: true, recordExpense: true, label })));
  }

  const btn = "rounded-lg px-3 py-1.5 text-sm font-medium ring-1 disabled:opacity-40";

  return (
    <section className={`rounded-2xl p-4 ring-1 ${due > 0 && friday ? "bg-amber-50 ring-amber-300" : "bg-white ring-stone-200"}`}>
      {/* Friday reminder */}
      {due > 0 && (
        <div className={`mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-3 py-2.5 ${friday ? "bg-amber-100 text-amber-950" : "bg-stone-50 text-stone-700 ring-1 ring-stone-200"}`}>
          <span className="text-lg" aria-hidden>
            {friday ? "⏰" : "🗓"}
          </span>
          <span className="min-w-0 flex-1 text-sm">
            {friday ? <b>It&apos;s Friday: pay {staffName} for last week.</b> : <b>Last week not paid yet.</b>} {label}: <b>{rs(due)}</b>
            {olderDue > 0 && <span className="text-xs"> (+ {rs(olderDue)} still due from earlier weeks)</span>}
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-start gap-4">
        {/* QR */}
        <div className="shrink-0">
          {qr ? (
            <button type="button" onClick={() => setBig(true)} className="block rounded-xl bg-white p-1.5 ring-1 ring-stone-200" title="Tap to enlarge">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qr} alt={`${staffName}'s payment QR`} className="size-28 rounded-lg object-contain" />
            </button>
          ) : (
            <label className="grid size-28 cursor-pointer place-items-center rounded-xl border-2 border-dashed border-stone-300 text-center text-xs text-stone-500 hover:bg-stone-50">
              <span>
                {uploading ? "Uploading…" : (
                  <>
                    <span className="block text-2xl">＋</span>Add {staffName}&apos;s QR
                  </>
                )}
              </span>
              <input type="file" accept="image/*" onChange={onFile} className="hidden" disabled={uploading} />
            </label>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <h2 className="font-semibold text-stone-900">Pay {staffName}</h2>
            <p className="text-xs text-stone-500">
              {qr ? "Tap the QR to make it big and scan it with GPay / PhonePe." : "Upload a photo or screenshot of her UPI QR once, so you don't have to find it in your gallery every week."}
            </p>
          </div>

          {/* UPI ID: opens the UPI app with the amount filled in (on a phone) */}
          {editUpi ? (
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={upiText}
                onChange={(e) => setUpiText(e.target.value)}
                placeholder="name@okaxis"
                className="w-48 rounded-lg border border-stone-300 px-3 py-1.5 text-sm outline-none focus:border-emerald-600"
              />
              <button
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const r = await saveStaffPayInfo({ upi: upiText });
                    onToast(r);
                    if (r.ok) setEditUpi(false);
                  })
                }
                className={`${btn} bg-stone-900 text-white ring-stone-900`}
              >
                Save
              </button>
              <button onClick={() => setEditUpi(false)} className={`${btn} text-stone-600 ring-stone-200`}>
                Cancel
              </button>
            </div>
          ) : upi ? (
            <div className="text-xs text-stone-600">
              UPI ID: <b className="font-mono text-stone-800">{upi}</b>{" "}
              <button onClick={() => setEditUpi(true)} className="text-emerald-700 hover:underline">
                change
              </button>
            </div>
          ) : (
            <button onClick={() => setEditUpi(true)} className="text-xs font-medium text-emerald-700 hover:underline">
              + Add her UPI ID (optional: opens GPay with the amount filled in)
            </button>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            {upi && (
              <a href={upiLink} className={`${btn} bg-emerald-700 text-white ring-emerald-700`}>
                Pay {due ? rs(due) : ""} in UPI app
              </a>
            )}
            {lastWeek && due > 0 && (
              <button onClick={markPaid} disabled={pending} className={`${btn} bg-stone-900 text-white ring-stone-900`}>
                {pending ? "Saving…" : `Mark last week paid (${rs(due)})`}
              </button>
            )}
            {qr && (
              <label className={`${btn} cursor-pointer text-stone-700 ring-stone-300 hover:bg-stone-50`}>
                {uploading ? "Uploading…" : "Change QR"}
                <input type="file" accept="image/*" onChange={onFile} className="hidden" disabled={uploading} />
              </label>
            )}
            {qr && (
              <button onClick={() => startTransition(async () => onToast(await saveStaffPayInfo({ qr: null })))} className={`${btn} text-red-600 ring-red-200`}>
                Remove QR
              </button>
            )}
          </div>
        </div>
      </div>

      {big && qr && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/80 p-6" onClick={() => setBig(false)}>
          <div className="w-full max-w-sm rounded-2xl bg-white p-4 text-center" onClick={(e) => e.stopPropagation()}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} alt={`${staffName}'s payment QR`} className="mx-auto w-full rounded-lg object-contain" />
            <div className="mt-3 text-sm text-stone-700">
              Pay {staffName}
              {due ? (
                <>
                  {" "}
                  <b>{rs(due)}</b> for {label}
                </>
              ) : null}
            </div>
            <button onClick={() => setBig(false)} className="mt-3 w-full rounded-lg bg-stone-900 py-2 text-sm font-semibold text-white">
              Close
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
