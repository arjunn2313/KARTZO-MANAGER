"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";

/** today: pass it to also show the "Pick a day" control (the page must read ?day=). */
type Current = { key: string; from: string; to: string; today?: string };

/** A full YYYY-MM-DD date (typing a year digit by digit gives "0002-…" first; that must not count). */
const fullDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= "2000-01-01";

function addDays(iso: string, n: number) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function weekday(iso: string) {
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" });
}

export function RangeBar({ presets, current }: { presets: { key: string; label: string }[]; current: Current }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const dayMode = current.key === "day";

  function go(params: Record<string, string>) {
    const q = new URLSearchParams(params).toString();
    startTransition(() => router.replace(`${pathname}?${q}`, { scroll: false }));
  }

  return (
    <div className={`flex flex-col gap-2 transition sm:flex-row sm:flex-wrap sm:items-center ${pending ? "opacity-60" : ""}`}>
      {/* phones: one row that scrolls sideways; bigger screens: wraps */}
      <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
        {presets.map((p) => (
          <Chip key={p.key} active={current.key === p.key} onClick={() => go({ range: p.key })}>
            {p.label}
          </Chip>
        ))}
        {current.today && (
          <Chip active={dayMode} onClick={() => !dayMode && go({ day: current.to })}>
            Pick a day
          </Chip>
        )}
      </div>

      {dayMode && current.today ? (
        <DayPicker key={current.from} day={current.from} today={current.today} go={go} />
      ) : (
        <RangePicker key={`${current.from}|${current.to}`} current={current} go={go} />
      )}
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-sm transition ${
        active ? "bg-stone-900 text-white" : "bg-white text-stone-600 ring-1 ring-stone-200 hover:bg-stone-50"
      }`}
    >
      {children}
    </button>
  );
}

/** One day: ‹ date › — every arrow press or picked date shows that day's sales. */
function DayPicker({ day, today, go }: { day: string; today: string; go: (p: Record<string, string>) => void }) {
  const [value, setValue] = useState(day);
  const show = (d: string) => fullDate(d) && d <= today && go({ day: d });
  const arrow = "grid size-8 place-items-center rounded-full text-lg leading-none hover:bg-white/15 disabled:opacity-30";
  return (
    <div className="flex w-fit max-w-full items-center gap-1 rounded-full bg-stone-900 px-1 py-0.5 text-sm text-white ring-1 ring-stone-900">
      <button onClick={() => show(addDays(day, -1))} className={arrow} aria-label="Previous day">
        ‹
      </button>
      <span className="pl-1 text-xs font-semibold text-stone-300">{weekday(day)}</span>
      <input
        type="date"
        value={value}
        max={today}
        onChange={(e) => {
          setValue(e.target.value);
          show(e.target.value);
        }}
        className="bg-transparent px-1 py-1 outline-none [color-scheme:dark]"
        aria-label="Day"
      />
      <button onClick={() => show(addDays(day, 1))} disabled={day >= today} className={arrow} aria-label="Next day">
        ›
      </button>
    </div>
  );
}

/** From – To: nothing reloads until both dates are set and Apply is pressed. */
function RangePicker({ current, go }: { current: Current; go: (p: Record<string, string>) => void }) {
  const [from, setFrom] = useState(current.from);
  const [to, setTo] = useState(current.to);
  const custom = current.key === "custom";
  const valid = fullDate(from) && fullDate(to);
  const changed = from !== current.from || to !== current.to;
  const dark = custom && !changed;

  function apply() {
    if (!valid) return;
    const [a, b] = from <= to ? [from, to] : [to, from];
    go({ from: a, to: b });
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
      className={`flex w-fit max-w-full items-center gap-1 rounded-full py-0.5 pr-0.5 pl-2 text-sm ring-1 ${
        dark ? "bg-stone-900 text-white ring-stone-900" : "bg-white text-stone-600 ring-stone-200"
      }`}
    >
      <input
        type="date"
        value={from}
        max={current.today}
        onChange={(e) => setFrom(e.target.value)}
        className={`bg-transparent px-1 py-1 outline-none ${dark ? "[color-scheme:dark]" : "[color-scheme:light]"}`}
        aria-label="From date"
      />
      <span>–</span>
      <input
        type="date"
        value={to}
        max={current.today}
        onChange={(e) => setTo(e.target.value)}
        className={`bg-transparent px-1 py-1 outline-none ${dark ? "[color-scheme:dark]" : "[color-scheme:light]"}`}
        aria-label="To date"
      />
      {changed ? (
        <button
          type="submit"
          disabled={!valid}
          className="rounded-full bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
        >
          Apply
        </button>
      ) : (
        <span className="w-1" />
      )}
    </form>
  );
}
