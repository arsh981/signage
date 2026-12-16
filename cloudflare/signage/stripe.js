// Stripe "invoice.paid" webhook for SignageGeeks (replaces supabase/functions/stripe-webhook).
// Every monthly renewal is a new paid invoice, so each one extends the account another month.
//
// Worker settings:
//   STRIPE_WEBHOOK_SECRET   (Secret) signing secret of the webhook endpoint, starts with whsec_
//   STRIPE_PRICES_SINGLE    (var)    price IDs worth 1 screen per quantity, comma-separated
//   STRIPE_PRICES_PACK      (var)    price IDs worth 5 screens per quantity, comma-separated
const TOLERANCE_S = 300;

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// Stripe-Signature: t=TIMESTAMP,v1=HMAC_SHA256(`${t}.${body}`)
export async function validStripeSignature(secret, body, header, nowS = Date.now() / 1000) {
  if (!header || !secret) return false;
  const parts = header.split(",").map((p) => p.split("="));
  const t = parts.find(([k]) => k === "t")?.[1];
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!t || !sigs.length) return false;
  if (Math.abs(nowS - Number(t)) > TOLERANCE_S) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${body}`)));
  return sigs.some((s) => safeEqual(s, expected));
}

const list = (v) => String(v || "").split(",").map((s) => s.trim()).filter(Boolean);

/** How many screens an invoice pays for. */
export function screensOnInvoice(inv, env) {
  const per = {};
  for (const id of list(env.STRIPE_PRICES_SINGLE)) per[id] = 1;
  for (const id of list(env.STRIPE_PRICES_PACK)) per[id] = 5;
  return (inv.lines?.data ?? []).reduce((n, li) => {
    const priceId = li.price?.id ?? li.pricing?.price_details?.price ?? li.plan?.id ?? "";
    return n + (per[priceId] ?? 0) * Number(li.quantity ?? 0);
  }, 0);
}

export async function stripeWebhook(request, env, sql) {
  const body = await request.text();
  if (!(await validStripeSignature(env.STRIPE_WEBHOOK_SECRET, body, request.headers.get("stripe-signature")))) {
    return new Response("invalid signature", { status: 401 });
  }
  let event;
  try { event = JSON.parse(body); } catch { return new Response("bad json", { status: 400 }); }
  if (event.type !== "invoice.paid") return new Response("ignored: " + event.type);

  const inv = event.data?.object ?? {};
  const screens = screensOnInvoice(inv, env);
  if (!screens) return new Response("no SignageGeeks items");
  const email = inv.customer_email;
  if (!email) return new Response("no email on invoice");

  const [row] = await sql`select signage.apply_payment(${email}, ${screens}, ${"stripe:" + String(inv.id ?? "")}) as r`;
  return new Response(String(row.r));
}
