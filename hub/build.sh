#!/bin/sh
# Builds hub.attiregeeks.com into ./public (served by Cloudflare: see wrangler.jsonc; vercel.json kept until the move is done)
#   /          -> hub landing page (hub/)
#   /signage/  -> SignageGeeks dashboard (dashboard/)
#   /loyalty   -> LoyaltyGeeks app (proxied to loyaltygeeks.vercel.app by cloudflare/worker.js)
set -e
rm -rf public
mkdir -p public/signage
cp hub/index.html hub/hub.css hub/hub-bar.css public/
# SignageGeeks landing page ("Learn more"), with the TV app download.
cp -R hub/signagegeeks public/signagegeeks
# /loyalty is served by the loyaltygeeks Vercel project (proxied by cloudflare/worker.js).
# The old Wallet-card pages stay in hub/loyalty for reference but are no longer published.
cp branding/final/signagegeeks-icon.png public/icon.png
# /favicon.ico: browsers ask for it on every page, even without a <link rel="icon">.
cp hub/favicon.ico public/favicon.ico
cp dashboard/index.html dashboard/app.js dashboard/admins.js dashboard/config.js dashboard/style.css dashboard/logo-white.png dashboard/logo-dark.png dashboard/favicon.png dashboard/apple-touch-icon.png public/signage/
# Off Shopify: send checkout/account links to the shop, and load the logo locally.
cat >> public/signage/config.js <<'EOF'
window.SIGNAGE_CONFIG.shopUrl = "https://attiregeeks.com";
window.SIGNAGE_CONFIG.assetBase = "/signage/";
// Stripe Payment Links on the AttireGeeks Stripe account ($15 CAD/screen, $50 CAD/5 screens, monthly).
window.SIGNAGE_CONFIG.stripeSingleLink = "https://buy.stripe.com/dRm6oHc992Cw33AaFd3cc00";
window.SIGNAGE_CONFIG.stripePackLink = "https://buy.stripe.com/14A5kDc99cd6bA628H3cc01";
EOF
echo "Hub built into public/"
