import { Suspense } from "react";
import { DashboardSkeleton } from "@/components/skeleton";
import { resolveRange } from "@/lib/date-range";
import { digitalByProduct, digitalDays, digitalTotals } from "@/lib/digital";
import { loadDaySales, loadDigital } from "@/lib/digital-data";
import { createClient } from "@/lib/supabase/server";
import { requestToday } from "@/lib/today";
import { RangeBar } from "../_dashboard/range-bar";
import { DigitalDashboard } from "./dashboard-view";
import { NotReady } from "./ui";

type Search = Record<string, string | string[] | undefined>;

export default function DigitalPage({ searchParams }: { searchParams: Promise<Search> }) {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Digital products</h1>
        <p className="mt-1 text-sm text-stone-500">Ebook sales, Superprofile fees, KARTZO ad account spend and tool costs. Kept separate from the Kartzo shop.</p>
      </div>
      <Suspense fallback={<DashboardSkeleton />}>
        <Dashboard searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Dashboard({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const today = await requestToday();
  const range = resolveRange(sp, today, "7d");
  const supabase = await createClient();
  // sales saved per day, for the "Add sales" form
  const [d, daySales] = await Promise.all([loadDigital(supabase, range.from, range.to), loadDaySales(supabase, today)]);
  if (!d.ready) return <NotReady />;

  const days = digitalDays(d.sales, d.adsByDay, d.cash, range.from, range.to);
  const totals = digitalTotals(days);
  const byProduct = digitalByProduct(d.products, d.sales, days);
  const lastReading = d.readings.filter((r) => r.date <= today).at(-1) ?? null;

  return (
    <DigitalDashboard
      rangeBar={<RangeBar presets={range.presets} current={{ key: range.key, from: range.from, to: range.to }} />}
      today={today}
      products={d.products}
      daySales={daySales}
      days={[...days].reverse()}
      totals={totals}
      byProduct={byProduct}
      pendingPayout={d.pendingPayout}
      walletMissingToday={!d.readings.some((r) => r.date === today)}
      lastReading={lastReading}
    />
  );
}
