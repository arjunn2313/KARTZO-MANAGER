import { Suspense } from "react";
import { PageSkeleton } from "@/components/skeleton";
import { shiftDays } from "@/lib/dashboard";
import { loadDigital } from "@/lib/digital-data";
import { createClient } from "@/lib/supabase/server";
import { requestToday } from "@/lib/today";
import { NotReady } from "../ui";
import { DigitalAdsView } from "./ads-view";

export default function DigitalAdsPage() {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Ad wallet · KARTZO ad account</h1>
        <p className="mt-1 text-sm text-stone-500">
          Every morning type the balance before recharging. Spend = yesterday&apos;s balance + recharges − today&apos;s balance (with GST, as on the shop&apos;s Ad wallet).
        </p>
      </div>
      <Suspense fallback={<PageSkeleton rows={6} />}>
        <Ads />
      </Suspense>
    </div>
  );
}

async function Ads() {
  const today = await requestToday();
  const supabase = await createClient();
  const d = await loadDigital(supabase, shiftDays(today, -60), today);
  if (!d.ready) return <NotReady />;
  return <DigitalAdsView today={today} readings={d.readings} recharges={d.recharges} periods={[...d.periods].reverse()} gst={d.gst} />;
}
