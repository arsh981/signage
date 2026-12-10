// Supabase Edge Function: receives Stripe "invoice.paid" webhooks and activates
// SignageGeeks accounts (matched by the customer's email). Replaces shopify-order.
// Every monthly renewal is a new paid invoice, so each one extends the account another month.
//
// Secrets (Supabase → Edge Functions → Secrets):
//   STRIPE_WEBHOOK_SECRET  signing secret of the webhook endpoint (starts with whsec_)
//   STRIPE_PRICE_SINGLE    price ID of the "1 screen, monthly" price (price_...), 1 screen per quantity
//   STRIPE_PRICE_PACK      price ID of the "5-screen package, monthly" price, 5 screens per quantity
// Deploy with "Verify JWT" turned OFF (Stripe does not send a Supabase token).
import { createClient } from "npm:@supabase/supabase-js@2";

const SECRET = Deno.env.get("STRIPE_WEBHOOK_SECRET") ?? "";
const SCREENS_PER_PRICE: Record<string, number> = {};
const single = Deno.env.get("STRIPE_PRICE_SINGLE");
const pack = Deno.env.get("STRIPE_PRICE_PACK");
if (single) SCREENS_PER_PRICE[single] = 1;
if (pack) SCREENS_PER_PRICE[pack] = 5;
const TOLERANCE_S = 300;

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// Stripe-Signature: t=TIMESTAMP,v1=HMAC_SHA256(`${t}.${body}`)
async function validSignature(body: string, header: string | null): Promise<boolean> {
  if (!header || !SECRET) return false;
  const parts = header.split(",").map((p) => p.split("="));
  const t = parts.find(([k]) => k === "t")?.[1];
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!t || !sigs.length) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > TOLERANCE_S) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${body}`)));
  return sigs.some((s) => safeEqual(s, expected));
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("SignageGeeks Stripe webhook");
  const body = await req.text();
  if (!(await validSignature(body, req.headers.get("stripe-signature")))) {
    return new Response("invalid signature", { status: 401 });
  }

  let event: any;
  try { event = JSON.parse(body); } catch { return new Response("bad json", { status: 400 }); }
  if (event.type !== "invoice.paid") return new Response("ignored: " + event.type);

  const inv = event.data?.object ?? {};
  const lines = inv.lines?.data ?? [];
  const screens = lines.reduce((n: number, li: any) => {
    const priceId = li.price?.id ?? li.pricing?.price_details?.price ?? li.plan?.id ?? "";
    return n + (SCREENS_PER_PRICE[priceId] ?? 0) * Number(li.quantity ?? 0);
  }, 0);
  if (!screens) return new Response("no SignageGeeks items");

  const email = inv.customer_email;
  if (!email) return new Response("no email on invoice");

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  // Same database function the Shopify webhook used: extends the account by a month with this many screens.
  const { data, error } = await sb.rpc("apply_shopify_order", {
    p_email: email, p_screens: screens, p_order: "stripe:" + String(inv.id ?? ""),
  });
  if (error) return new Response("error: " + error.message, { status: 500 });
  return new Response(String(data));
});
