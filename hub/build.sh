#!/bin/sh
# Builds hub.attiregeeks.com into ./public (served by Cloudflare: see wrangler.jsonc; vercel.json kept until the move is done)
#   /          -> hub landing page (hub/)
#   /signage/  -> SignageGeeks dashboard (dashboard/), API at /signage/api (cloudflare/signage/)
#   /loyalty   -> LoyaltyGeeks app (the loyaltygeeks Worker, proxied by cloudflare/worker.js)
set -e

# Which SignageGeeks dashboard is live at /signage/ while moving off Supabase:
#   supabase   = the old dashboard (dashboard/supabase/, still on Supabase); the new one is at /signage/next/ for testing
#   cloudflare = the new dashboard on the hub Worker + Neon + R2
SIGNAGE_DASHBOARD=supabase

rm -rf public
mkdir -p public/signage
cp hub/index.html hub/home.css hub/hub.css hub/hub-bar.css public/
cp -R hub/fonts public/fonts
# Geeks Hub logo and icons (glasses: gold lens = LoyaltyGeeks, blue lens = SignageGeeks).
cp -R hub/brand public/brand
# SignageGeeks landing page ("Learn more"), with the TV app download.
cp -R hub/signagegeeks public/signagegeeks
rm public/signagegeeks/make-scene.py
# /loyalty is served by the loyaltygeeks Worker (proxied by cloudflare/worker.js).
# The old Wallet-card pages stay in hub/loyalty for reference but are no longer published.
cp branding/final/signagegeeks-icon.png public/icon.png
# /favicon.ico: browsers ask for it on every page, even without a <link rel="icon">.
cp hub/favicon.ico public/favicon.ico

ASSETS="dashboard/style.css dashboard/logo-white.png dashboard/logo-dark.png dashboard/favicon.png dashboard/apple-touch-icon.png"
if [ "$SIGNAGE_DASHBOARD" = "cloudflare" ]; then
  NEW=public/signage
else
  NEW=public/signage/next
  mkdir -p "$NEW"
  cp dashboard/supabase/index.html dashboard/supabase/app.js dashboard/supabase/config.js dashboard/admins.js public/signage/
  cp $ASSETS public/signage/
fi
cp dashboard/index.html dashboard/app.js dashboard/config.js dashboard/import.html $ASSETS "$NEW/"

# Off Shopify: send checkout/account links to the shop, and load the logo locally.
# checkoutUrl: LoyaltyGeeks (which holds the Stripe key) opens a checkout with the number of screens and login email.
# stripePortalUrl: where customers cancel or change their card.
# Stripe Payment Links on the AttireGeeks Stripe account ($15 CAD/screen, $50 CAD/5 screens, monthly).
SHOP_CONFIG='window.SIGNAGE_CONFIG.shopUrl = "https://attiregeeks.com";
window.SIGNAGE_CONFIG.assetBase = "/signage/";
window.SIGNAGE_CONFIG.stripeSingleLink = "https://buy.stripe.com/dRm6oHc992Cw33AaFd3cc00";
window.SIGNAGE_CONFIG.stripePackLink = "https://buy.stripe.com/14A5kDc99cd6bA628H3cc01";
window.SIGNAGE_CONFIG.checkoutUrl = "/loyalty/api/signage/checkout";
window.SIGNAGE_CONFIG.stripePortalUrl = "https://billing.stripe.com/p/login/dRm6oHc992Cw33AaFd3cc00";'
echo "$SHOP_CONFIG" >> public/signage/config.js
[ "$NEW" = public/signage ] || echo "$SHOP_CONFIG" >> "$NEW/config.js"
echo "Hub built into public/ (SignageGeeks dashboard: $SIGNAGE_DASHBOARD)"
