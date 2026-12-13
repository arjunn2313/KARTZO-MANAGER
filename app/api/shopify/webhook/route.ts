import { createClient } from "@supabase/supabase-js";

/**
 * Shopify calls this when an order is placed or cancelled on the website
 * (Shopify admin → Settings → Notifications → Webhooks).
 * The signature check and saving happen in the database (shopify_webhook, DATABASE-UPDATE-19),
 * so the secret key never has to be added to Vercel.
 */
export async function POST(request: Request) {
  const body = await request.text();
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.rpc("shopify_webhook", {
    p_body: body,
    p_hmac: request.headers.get("x-shopify-hmac-sha256") ?? "",
    p_topic: request.headers.get("x-shopify-topic") ?? "",
  });

  if (error) {
    console.error("shopify webhook", error.message);
    // 500 makes Shopify send it again later
    return new Response("error", { status: 500 });
  }
  if (data === "bad_signature") return new Response("bad signature", { status: 401 });
  if (data === "not_set_up") return new Response("Shopify isn't set up in Kartzo Settings yet", { status: 503 });
  return new Response("ok");
}
