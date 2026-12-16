// hub.attiregeeks.com on Cloudflare Workers.
// Static files come from ./public (built by hub/build.sh). This small script
// only handles the few addresses that are not plain files:
//   /signage      -> /signage/            (redirect)
//   /apk          -> latest SignageGeeks.apk on GitHub Releases (redirect)
//   /loyalty/...  -> LoyaltyGeeks app (the "loyaltygeeks" Worker, through the LOYALTY service binding)
//   /signage/api/... and /signage/media/... -> SignageGeeks backend (cloudflare/signage/)

import { handleSignage } from "./signage/api.js";

// The loyaltygeeks Worker's own address. Requests go through the LOYALTY service binding
// (Workers can't fetch another workers.dev Worker on the same account by URL).
const LOYALTY_ORIGIN = "https://loyaltygeeks.rajputarsh255.workers.dev";
const APK_URL =
  "https://github.com/arsh981/signage/releases/latest/download/SignageGeeks.apk";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/signage") {
      return Response.redirect(new URL("/signage/" + url.search, url), 307);
    }
    if (path.startsWith("/signage/api/") || path.startsWith("/signage/media/")) {
      return handleSignage(request, env, ctx);
    }
    if (path === "/apk") {
      return Response.redirect(APK_URL, 307);
    }
    if (path === "/loyalty" || path.startsWith("/loyalty/")) {
      return proxyLoyalty(request, url, env);
    }
    return env.ASSETS.fetch(request);
  },
};

async function proxyLoyalty(request, url, env) {
  const target = new URL(url.pathname + url.search, LOYALTY_ORIGIN);
  const headers = new Headers(request.headers);
  headers.set("X-Forwarded-Host", url.host);
  headers.set("X-Forwarded-Proto", url.protocol.replace(":", ""));

  const upstream = await (env.LOYALTY ? env.LOYALTY.fetch.bind(env.LOYALTY) : fetch)(target, {
    method: request.method,
    headers,
    body: ["GET", "HEAD"].includes(request.method) ? undefined : request.body,
    redirect: "manual",
  });

  // Keep visitors on the hub's address if the app redirects to its own host.
  const response = new Response(upstream.body, upstream);
  const location = response.headers.get("Location");
  if (location) {
    const loc = new URL(location, LOYALTY_ORIGIN);
    if (loc.origin === LOYALTY_ORIGIN) {
      response.headers.set("Location", url.origin + loc.pathname + loc.search + loc.hash);
    }
  }
  return response;
}
