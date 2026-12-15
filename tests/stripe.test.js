import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { validStripeSignature, screensOnInvoice } from "../cloudflare/signage/stripe.js";

const secret = "whsec_test";
const sign = (body, t) => createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");

test("accepts a correct Stripe signature and rejects others", async () => {
  const body = '{"type":"invoice.paid"}';
  const t = Math.floor(Date.now() / 1000);
  assert.equal(await validStripeSignature(secret, body, `t=${t},v1=${sign(body, t)}`), true);
  assert.equal(await validStripeSignature(secret, body, `t=${t},v1=${sign(body + "x", t)}`), false);
  assert.equal(await validStripeSignature(secret, body, `t=${t - 1000},v1=${sign(body, t - 1000)}`), false); // too old
  assert.equal(await validStripeSignature("", body, `t=${t},v1=${sign(body, t)}`), false);
});

test("counts screens from single and pack prices, including old pack price", () => {
  const env = { STRIPE_PRICES_SINGLE: "price_single", STRIPE_PRICES_PACK: "price_pack50, price_pack30" };
  const inv = (lines) => ({ lines: { data: lines } });
  assert.equal(screensOnInvoice(inv([{ price: { id: "price_single" }, quantity: 3 }]), env), 3);
  assert.equal(screensOnInvoice(inv([{ pricing: { price_details: { price: "price_pack30" } }, quantity: 2 }]), env), 10);
  assert.equal(screensOnInvoice(inv([{ price: { id: "price_other" }, quantity: 1 }]), env), 0);
});
