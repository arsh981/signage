// Supabase Edge Function: receives Shopify "Order payment" webhooks and activates
// SignageGeeks accounts (matched by the customer's email).
// Secrets (Supabase → Edge Functions → Secrets): SHOPIFY_WEBHOOK_SECRET (from Shopify → Settings → Notifications → Webhooks).
// Optional: SIGNAGE_SKU (default SIGNAGEGEEKS-SCREEN, 1 screen each) and SIGNAGE_PACK_SKU (default SIGNAGEGEEKS-5PACK, 5 screens each).
// Monthly renewals from the Shopify Subscriptions app arrive as new paid orders, so each one extends the account another month.
import { createClient } from "npm:@supabase/supabase-js@2";

// The live project stores the signing secret as "Subs"; SHOPIFY_WEBHOOK_SECRET is used if set.
const SECRET = Deno.env.get("SHOPIFY_WEBHOOK_SECRET") ?? Deno.env.get("Subs") ?? "";
const SKU = (Deno.env.get("SIGNAGE_SKU") ?? "SIGNAGEGEEKS-SCREEN").toUpperCase();
const PACK_SKU = (Deno.env.get("SIGNAGE_PACK_SKU") ?? "SIGNAGEGEEKS-5PACK").toUpperCase();
const SCREENS_PER_SKU: Record<string, number> = { [SKU]: 1, [PACK_SKU]: 5 };

async function validSignature(body: string, given: string | null): Promise<boolean> {
  if (!given || !SECRET) return false;
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
  let bin = "";
  for (const b of sig) bin += String.fromCharCode(b);
  const expected = btoa(bin);
  if (expected.length !== given.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("SignageGeeks billing webhook");
  const body = await req.text();
  if (!(await validSignature(body, req.headers.get("x-shopify-hmac-sha256")))) {
    return new Response("invalid signature", { status: 401 });
  }

  let order: any;
  try { order = JSON.parse(body); } catch { return new Response("bad json", { status: 400 }); }

  const status = String(order.financial_status ?? "paid");
  if (!["paid", "partially_paid"].includes(status)) return new Response("not paid: " + status);

  const screens = (order.line_items ?? [])
    .reduce((n: number, li: any) => n + (SCREENS_PER_SKU[String(li.sku ?? "").toUpperCase()] ?? 0) * Number(li.quantity ?? 0), 0);
  if (!screens) return new Response("no SignageGeeks items");

  const email = order.email || order.contact_email || order.customer?.email;
  if (!email) return new Response("no email on order");

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data, error } = await sb.rpc("apply_shopify_order", {
    p_email: email, p_screens: screens, p_order: String(order.name ?? order.id ?? ""),
  });
  if (error) return new Response("error: " + error.message, { status: 500 });
  return new Response(String(data));
});
