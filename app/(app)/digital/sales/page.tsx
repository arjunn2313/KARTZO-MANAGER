import { Suspense } from "react";
import { PageSkeleton } from "@/components/skeleton";
import { resolveRange } from "@/lib/date-range";
import { loadDaySales, loadDigital } from "@/lib/digital-data";
import { createClient } from "@/lib/supabase/server";
import { requestToday } from "@/lib/today";
import { RangeBar } from "../../_dashboard/range-bar";
import { NotReady } from "../ui";
import { SalesView } from "./sales-view";

type Search = Record<string, string | string[] | undefined>;

export default function DigitalSalesPage({ searchParams }: { searchParams: Promise<Search> }) {
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold tracking-tight">Ebook sales</h1>
      <Suspense fallback={<PageSkeleton rows={8} />}>
        <Sales searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Sales({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const today = await requestToday();
  const range = resolveRange(sp, today, "30d");
  const supabase = await createClient();
  const [d, daySales] = await Promise.all([loadDigital(supabase, range.from, range.to), loadDaySales(supabase, today)]);
  if (!d.ready) return <NotReady />;
  return (
    <SalesView
      rangeBar={<RangeBar presets={range.presets} current={{ key: range.key, from: range.from, to: range.to }} />}
      today={today}
      products={d.products}
      sales={[...d.sales].reverse()}
      daySales={daySales}
    />
  );
}
