import { Suspense } from "react";
import { PageSkeleton } from "@/components/skeleton";
import { resolveRange } from "@/lib/date-range";
import { loadDigital } from "@/lib/digital-data";
import { createClient } from "@/lib/supabase/server";
import { requestToday } from "@/lib/today";
import { RangeBar } from "../../_dashboard/range-bar";
import { NotReady } from "../ui";
import { MoneyView } from "./money-view";

type Search = Record<string, string | string[] | undefined>;

export default function DigitalMoneyPage({ searchParams }: { searchParams: Promise<Search> }) {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Payouts &amp; costs</h1>
        <p className="mt-1 text-sm text-stone-500">Money Superprofile sent to your bank, and tools you pay for (ElevenLabs, Canva, ChatGPT …).</p>
      </div>
      <Suspense fallback={<PageSkeleton rows={6} />}>
        <Money searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Money({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const today = await requestToday();
  const range = resolveRange(sp, today, "90d");
  const supabase = await createClient();
  const d = await loadDigital(supabase, range.from, range.to);
  if (!d.ready) return <NotReady />;
  return (
    <MoneyView
      rangeBar={<RangeBar presets={range.presets} current={{ key: range.key, from: range.from, to: range.to }} />}
      today={today}
      entries={[...d.cash].filter((c) => c.kind !== "recharge").reverse()}
      pendingPayout={d.pendingPayout}
    />
  );
}
