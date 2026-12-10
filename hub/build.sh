#!/bin/sh
# Builds hub.attiregeeks.com for Vercel into ./public
#   /          -> hub landing page (hub/)
#   /signage/  -> SignageGeeks dashboard (dashboard/)
set -e
rm -rf public
mkdir -p public/signage
cp hub/index.html hub/hub.css public/
cp -r hub/loyalty public/loyalty
cp branding/final/signagegeeks-icon.png public/icon.png
cp dashboard/index.html dashboard/app.js dashboard/admins.js dashboard/config.js dashboard/style.css dashboard/logo-white.png public/signage/
# Off Shopify: send checkout/account links to the shop, and load the logo locally.
cat >> public/signage/config.js <<'EOF'
window.SIGNAGE_CONFIG.shopUrl = "https://attiregeeks.com";
window.SIGNAGE_CONFIG.assetBase = "/signage/";
EOF
echo "Hub built into public/"
