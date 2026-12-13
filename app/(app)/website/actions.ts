"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";

export type Result = { ok: boolean; message: string; code?: string };

function friendly(message: string) {
  if (/shopify_|kz_shopify|does not exist/.test(message)) return "Run DATABASE-UPDATE-19.sql in Supabase first";
  return message;
}

/** Saves the signing key Shopify shows under Settings → Notifications → Webhooks. */
export async function saveShopifySecret(secret: string): Promise<Result> {
  const supabase = await requireUser();
  const value = String(secret ?? "").trim();
  if (value.length < 20) return { ok: false, message: "Paste the whole key from Shopify" };
  const { error } = await supabase.from("app_settings").upsert({ key: "shopify_webhook_secret", value }, { onConflict: "key" });
  if (error) return { ok: false, message: friendly(error.message) };
  refresh();
  return { ok: true, message: "Saved" };
}

const fixSchema = z.object({
  id: z.number().int().positive(),
  customer_name: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(20).optional(),
  pincode: z.string().trim().max(10).optional(),
  address: z.string().trim().max(500).optional(),
  map: z.array(z.object({ key: z.string().trim().min(1).max(300), product_ids: z.array(z.uuid()).min(1).max(5) })).max(30),
});

/** Saves corrections and product matches, then adds the order to Kartzo (and any other order waiting on the same match). */
export async function fixShopifyOrder(input: z.input<typeof fixSchema>): Promise<Result> {
  const supabase = await requireUser();
  const parsed = fixSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Check the details" };
  const { id, ...fix } = parsed.data;
  const { data, error } = await supabase.rpc("shopify_fix", { p_id: id, p_fix: fix });
  if (error) return { ok: false, message: friendly(error.message) };
  refresh();
  if (!data) {
    const { data: row } = await supabase.from("shopify_orders").select("problem").eq("shopify_id", id).maybeSingle();
    return { ok: false, message: row?.problem ? `Still needs: ${row.problem}` : "Couldn't add it yet" };
  }
  return { ok: true, message: `Added as ${data}`, code: data as string };
}

export async function ignoreShopifyOrder(id: number): Promise<Result> {
  const supabase = await requireUser();
  const { error } = await supabase.from("shopify_orders").update({ status: "ignored" }).eq("shopify_id", id).eq("status", "needs_fix");
  if (error) return { ok: false, message: friendly(error.message) };
  refresh();
  return { ok: true, message: "Ignored" };
}

export async function deleteProductMatch(key: string): Promise<Result> {
  const supabase = await requireUser();
  const { error } = await supabase.from("shopify_product_map").delete().eq("key", key);
  if (error) return { ok: false, message: friendly(error.message) };
  refresh();
  return { ok: true, message: "Removed" };
}
