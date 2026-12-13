import { Suspense } from "react";
import { PageSkeleton } from "@/components/skeleton";
import type { DpProduct } from "@/lib/digital";
import { createClient } from "@/lib/supabase/server";
import { NotReady } from "../ui";
import { ProductsView } from "./products-view";

export default function DigitalProductsPage() {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Ebooks</h1>
        <p className="mt-1 text-sm text-stone-500">Price and platform fee for each ebook. Changing a price only affects new sales.</p>
      </div>
      <Suspense fallback={<PageSkeleton rows={4} />}>
        <Products />
      </Suspense>
    </div>
  );
}

async function Products() {
  const supabase = await createClient();
  const { data, error } = await supabase.from("dp_products").select("id, name, price, fee_percent, active").order("name");
  if (error) return <NotReady />;
  return <ProductsView products={((data ?? []) as DpProduct[]).map((p) => ({ ...p, fee_percent: Number(p.fee_percent) }))} />;
}
