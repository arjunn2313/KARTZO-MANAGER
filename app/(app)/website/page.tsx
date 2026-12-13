import { headers } from "next/headers";
import { Suspense } from "react";
import { FormSkeleton } from "@/components/skeleton";
import { createClient } from "@/lib/supabase/server";
import { WebsiteView, type ShopifyRow } from "./website-view";

export default function WebsitePage() {
  return (
    <div>
      <div className="mb-4">
        <h1 className="text-2xl font-semibold tracking-tight">Website orders</h1>
        <p className="mt-1 text-sm text-stone-500">
          Orders from your Shopify store come into Kartzo by themselves, marked <b>Website</b>. Anything with a wrong phone or pincode, or a
          product Kartzo doesn&apos;t know yet, waits here for you.
        </p>
      </div>
      <Suspense fallback={<FormSkeleton />}>
        <Website />
      </Suspense>
    </div>
  );
}

async function Website() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const supabase = await createClient();

  const [settings, orders, products, matches] = await Promise.all([
    supabase.from("app_settings").select("key, value").in("key", ["shopify_webhook_secret", "shopify_last_webhook"]),
    supabase
      .from("shopify_orders")
      .select(
        "shopify_id, name, received_at, status, problem, order_code, fix, addr:payload->shipping_address, items:payload->line_items, total:payload->>current_total_price, gateways:payload->payment_gateway_names, financial:payload->>financial_status",
      )
      .order("received_at", { ascending: false })
      .limit(100),
    supabase.from("products").select("id, name").eq("active", true).order("name"),
    supabase.from("shopify_product_map").select("key, product_ids").order("key"),
  ]);

  const kv = Object.fromEntries((settings.data ?? []).map((r) => [r.key as string, r.value as string]));
  return (
    <WebsiteView
      ready={!orders.error}
      webhookUrl={`${proto}://${host}/api/shopify/webhook`}
      local={/^(localhost|127\.0\.0\.1)/.test(host)}
      secretSet={!!kv.shopify_webhook_secret}
      lastWebhook={kv.shopify_last_webhook || null}
      orders={(orders.data ?? []) as unknown as ShopifyRow[]}
      products={(products.data ?? []) as { id: string; name: string }[]}
      matches={(matches.data ?? []) as { key: string; product_ids: string[] }[]}
    />
  );
}
