// SignageGeeks API at hub.attiregeeks.com/signage/api/* and media at /signage/media/*.
// Replaces Supabase (auth, tables, storage, edge functions). Worker settings it uses:
//   DATABASE_URL (Secret)   Neon connection string
//   MEDIA (R2 binding)      bucket with the uploaded videos and images
//   STRIPE_* (see stripe.js), SIGNAGE_IMPORT_KEY + SUPABASE_DB_URL (see import.js, only for the move)
import { connect, ensureSchema } from "./db.js";
import { hashPassword, verifyPassword, startSession, endSession, currentUser, normEmail, validEmail } from "./auth.js";
import { stripeWebhook } from "./stripe.js";
import { importDatabase, importMediaBatch, mediaUrl } from "./import.js";

export const MAX_UPLOAD = 50 * 1024 * 1024; // same per-file limit as before
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers } });
const fail = (status, message) => { throw new HttpError(status, message); };
const uuidOrNull = (v) => (v && UUID.test(String(v)) ? String(v) : null);
const uuidList = (v) => (Array.isArray(v) ? v.filter((x) => UUID.test(String(x))).map(String).slice(0, 500) : []);
const uuidArray = (sql, list) => sql`array(select json_array_elements_text(${sql.json(list)}::json)::uuid)`;

async function body(request) {
  try { return await request.json(); } catch { return {}; }
}

// Columns the dashboard reads. Arrays and bigints go out as JSON / numbers.
const SCREEN_COLS = (sql) => sql`id, name, playlist_id, media_id, to_json(items) as items, muted, model, app_version, last_seen, paired_at`;
const MEDIA_COLS = (sql) => sql`id, name, path, url, ext, kind, size::float8 as size, duration, created_at`;

export async function handleSignage(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path.startsWith("/signage/media/")) return serveMedia(request, env, path.slice("/signage/media/".length));

  const sub = path.slice("/signage/api".length) || "/";
  let sql;
  try {
    sql = connect(env.DATABASE_URL);
    await ensureSchema(sql);
    return await route(request, env, sql, sub, url);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    // Messages raised on purpose in the SQL functions ("Your plan allows 2 screen(s)...") go to the user.
    if (e && e.code === "P0001") return json({ error: e.message }, 400);
    console.error("signage api", sub, e && (e.stack || e.message || e));
    return json({ error: "Something went wrong. Please try again." }, 500);
  } finally {
    if (sql) ctx.waitUntil(sql.end({ timeout: 5 }).catch(() => {}));
  }
}

async function route(request, env, sql, sub, url) {
  const m = request.method;

  // ---------------- TVs (no login; the token is the TV's secret) ----------------
  // Same calls and answers as the Supabase version, so the app only needed a new address.
  if (m === "POST" && (sub === "/rest/v1/rpc/device_register" || sub === "/device/register")) {
    const b = await body(request);
    const [r] = await sql`select signage.device_register(${String(b.p_model ?? b.model ?? "")}) as r`;
    return json(r.r);
  }
  if (m === "POST" && (sub === "/rest/v1/rpc/device_config" || sub === "/device/config")) {
    const b = await body(request);
    const token = uuidOrNull(b.p_token ?? b.token);
    if (!token) return json({ error: "unknown_device" });
    const [r] = await sql`select signage.device_config(${token}, ${String(b.p_app_version ?? b.app_version ?? "")}) as r`;
    return json(r.r);
  }
  if (sub === "/app-version") {
    // Newest TV app, for the app's own update check.
    return json({ versionCode: Number(env.TV_APP_VERSION_CODE || 0), url: "https://hub.attiregeeks.com/apk" });
  }

  // ---------------- Stripe ----------------
  if (m === "POST" && sub === "/stripe-webhook") return stripeWebhook(request, env, sql);

  // ---------------- one-off import from Supabase ----------------
  if (sub.startsWith("/import/")) return importRoute(request, env, sql, sub, url);

  // Everything below is the dashboard. Writes must carry X-Signage: 1, which a form on
  // another site can't send, so a signed-in browser can't be tricked into changes.
  if (m !== "GET" && request.headers.get("X-Signage") !== "1") fail(403, "Bad request");

  // ---------------- logins ----------------
  if (m === "POST" && sub === "/auth/login") {
    const b = await body(request);
    const email = normEmail(b.email);
    const [u] = await sql`select id, password_hash from signage.users where email = ${email}`;
    if (!u || !(await verifyPassword(String(b.password ?? ""), u.password_hash))) fail(401, "Wrong email or password");
    const [a] = await sql`select 1 from signage.accounts where user_id = ${u.id}`;
    if (!a) await sql`insert into signage.accounts (user_id, email) values (${u.id}, ${email})`;
    return json({ ok: true }, 200, { "Set-Cookie": await startSession(sql, u.id) });
  }
  if (m === "POST" && sub === "/auth/signup") {
    const b = await body(request);
    const email = normEmail(b.email), pw = String(b.password ?? "");
    if (!validEmail(email)) fail(400, "Enter a valid email");
    if (pw.length < 8) fail(400, "Use at least 8 characters for the password");
    const [exists] = await sql`select 1 from signage.users where email = ${email}`;
    if (exists) fail(400, "That email already has an account. Sign in instead.");
    const [r] = await sql`select signage.create_user(${email}, ${await hashPassword(pw)}, ${String(b.business_name ?? "").slice(0, 120)}) as id`;
    return json({ ok: true }, 200, { "Set-Cookie": await startSession(sql, r.id) });
  }
  if (m === "POST" && sub === "/auth/logout") {
    return json({ ok: true }, 200, { "Set-Cookie": await endSession(sql, request) });
  }

  const user = await currentUser(sql, request);
  if (!user) fail(401, "Please sign in again");
  const uid = user.id;

  if (m === "GET" && sub === "/auth/me") return json({ user });
  if (m === "POST" && sub === "/auth/password") {
    const pw = String((await body(request)).password ?? "");
    if (pw.length < 8) fail(400, "Use at least 8 characters");
    await sql`update signage.users set password_hash = ${await hashPassword(pw)} where id = ${uid}`;
    return json({ ok: true });
  }
  if (m === "GET" && sub === "/account") {
    const [r] = await sql`select signage.my_account(${uid}) as r`;
    return json(r.r);
  }

  // ---------------- screens ----------------
  if (m === "GET" && sub === "/screens") {
    return json(await sql`select ${SCREEN_COLS(sql)} from signage.screens where owner_id = ${uid} and paired order by paired_at`);
  }
  if (m === "POST" && sub === "/screens/pair") {
    const b = await body(request);
    const [r] = await sql`select signage.pair_screen(${uid}, ${String(b.code ?? "")}, ${String(b.name ?? "")},
                            ${uuidOrNull(b.playlist_id)}, ${!!b.muted}, ${uuidOrNull(b.media_id)}) as r`;
    return json(r.r);
  }
  let hit = sub.match(/^\/screens\/([0-9a-f-]{36})$/i);
  if (hit) {
    const id = hit[1];
    if (m === "PATCH") {
      const b = await body(request);
      const [s] = await sql`select id from signage.screens where id = ${id} and owner_id = ${uid} and paired`;
      if (!s) fail(404, "Screen not found");
      if ("name" in b) await sql`update signage.screens set name = ${String(b.name || "Screen").slice(0, 120)} where id = ${id}`;
      if ("muted" in b) await sql`update signage.screens set muted = ${!!b.muted} where id = ${id}`;
      if ("playlist_id" in b) {
        const pl = uuidOrNull(b.playlist_id);
        await sql`update signage.screens set playlist_id = (select p.id from signage.playlists p where p.id = ${pl} and p.owner_id = ${uid}) where id = ${id}`;
      }
      if ("media_id" in b) {
        const md = uuidOrNull(b.media_id);
        await sql`update signage.screens set media_id = (select v.id from signage.videos v where v.id = ${md} and v.owner_id = ${uid}) where id = ${id}`;
      }
      if ("items" in b) {
        const items = uuidList(b.items);
        // Only the account's own media; keep the order given.
        await sql`update signage.screens set items = array(
                    select t.x from unnest(${uuidArray(sql, items)}) with ordinality t(x, o)
                    join signage.videos v on v.id = t.x and v.owner_id = ${uid} order by t.o) where id = ${id}`;
      }
      return json({ ok: true });
    }
    if (m === "DELETE") {
      await sql`delete from signage.screens where id = ${id} and owner_id = ${uid} and paired`;
      return json({ ok: true });
    }
  }

  // ---------------- media ----------------
  if (m === "GET" && sub === "/media") {
    return json(await sql`select ${MEDIA_COLS(sql)} from signage.videos where owner_id = ${uid} order by created_at desc`);
  }
  if (m === "POST" && sub === "/media/upload") return upload(request, env, sql, uid, url);
  hit = sub.match(/^\/media\/([0-9a-f-]{36})$/i);
  if (hit) {
    const id = hit[1];
    if (m === "PATCH") {
      const b = await body(request);
      if ("name" in b) await sql`update signage.videos set name = ${String(b.name || "Untitled").slice(0, 120)} where id = ${id} and owner_id = ${uid}`;
      if ("duration" in b) {
        const n = Math.round(Number(b.duration));
        if (!(n >= 2 && n <= 3600)) fail(400, "Choose between 2 and 3600 seconds");
        await sql`update signage.videos set duration = ${n} where id = ${id} and owner_id = ${uid}`;
      }
      return json({ ok: true });
    }
    if (m === "DELETE") {
      const [v] = await sql`delete from signage.videos where id = ${id} and owner_id = ${uid} returning path`;
      if (v && env.MEDIA) await env.MEDIA.delete(v.path);
      return json({ ok: true });
    }
  }

  // ---------------- playlists ----------------
  if (m === "GET" && sub === "/playlists") {
    return json(await sql`select id, name, to_json(items) as items, created_at from signage.playlists where owner_id = ${uid} order by created_at`);
  }
  if (m === "POST" && sub === "/playlists") {
    const b = await body(request);
    const [p] = await sql`insert into signage.playlists (owner_id, name) values (${uid}, ${String(b.name || "New playlist").slice(0, 120)}) returning id`;
    return json(p);
  }
  hit = sub.match(/^\/playlists\/([0-9a-f-]{36})$/i);
  if (hit) {
    const id = hit[1];
    if (m === "PATCH") {
      const b = await body(request);
      if ("name" in b) await sql`update signage.playlists set name = ${String(b.name || "Playlist").slice(0, 120)} where id = ${id} and owner_id = ${uid}`;
      if ("items" in b) {
        await sql`update signage.playlists set items = array(
                    select t.x from unnest(${uuidArray(sql, uuidList(b.items))}) with ordinality t(x, o)
                    join signage.videos v on v.id = t.x and v.owner_id = ${uid} order by t.o) where id = ${id} and owner_id = ${uid}`;
      }
      return json({ ok: true });
    }
    if (m === "DELETE") {
      await sql`delete from signage.playlists where id = ${id} and owner_id = ${uid}`;
      return json({ ok: true });
    }
  }

  // ---------------- admin (owner accounts) ----------------
  if (sub.startsWith("/admin/")) return adminRoute(request, env, sql, sub, uid);

  fail(404, "Not found");
}

async function upload(request, env, sql, uid, url) {
  if (!env.MEDIA) fail(500, "Media storage is not set up yet");
  const size = Number(request.headers.get("Content-Length") || 0);
  if (!size) fail(400, "Empty file");
  if (size > MAX_UPLOAD) fail(400, "Too big. Max 50 MB per file.");
  const kind = url.searchParams.get("kind") === "image" ? "image" : "video";
  const ext = (url.searchParams.get("ext") || (kind === "image" ? "jpg" : "mp4")).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) || "mp4";
  const name = (url.searchParams.get("name") || "Untitled").slice(0, 120);
  const dur = Number(url.searchParams.get("duration"));
  const duration = kind === "image" ? 10 : dur > 0 && dur < 86400 ? dur : null;
  const [ok] = await sql`select signage.can_add_media(${uid}, ${size}) as ok`;
  if (!ok.ok) fail(400, "Not enough storage on your plan, or your trial has ended.");

  const path = `${uid}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const type = request.headers.get("Content-Type") || (kind === "image" ? "image/jpeg" : "video/mp4");
  await env.MEDIA.put(path, request.body.pipeThrough(new FixedLengthStream(size)), { httpMetadata: { contentType: type } });
  const origin = new URL(request.url).origin;
  const [v] = await sql`insert into signage.videos (owner_id, name, path, url, ext, kind, size, duration)
                        values (${uid}, ${name}, ${path}, ${mediaUrl(origin, path)}, ${ext}, ${kind}, ${size}, ${duration})
                        returning ${MEDIA_COLS(sql)}`;
  return json(v);
}

async function adminRoute(request, env, sql, sub, uid) {
  const [o] = await sql`select signage.am_owner(${uid}) as ok`;
  if (!o.ok) fail(403, "Only the owner can do this");
  const m = request.method;
  if (m === "GET" && sub === "/admin/accounts") {
    const [r] = await sql`select signage.admin_accounts(${uid}) as r`;
    return json(r.r);
  }
  if (m !== "POST") fail(404, "Not found");
  const b = await body(request);
  const email = normEmail(b.email);
  switch (sub) {
    case "/admin/plan": {
      const [r] = await sql`select signage.admin_set_plan(${uid}, ${email}, ${String(b.business_name ?? "")}, ${b.screens == null ? null : Number(b.screens)},
                              ${b.until || null}, ${b.quota_gb == null || b.quota_gb === "" ? null : Number(b.quota_gb)}) as r`;
      return json({ result: r.r });
    }
    case "/admin/remove-pending":
      await sql`select signage.admin_remove_pending(${uid}, ${email})`;
      return json({ ok: true });
    case "/admin/delete-account": {
      const [r] = await sql`select to_json(signage.admin_delete_account(${uid}, ${email})) as paths`;
      const paths = r.paths || [];
      for (let i = 0; i < paths.length && env.MEDIA; i += 500) await env.MEDIA.delete(paths.slice(i, i + 500));
      return json({ ok: true, deleted_files: paths.length });
    }
    case "/admin/set-owner":
      await sql`select signage.admin_set_owner(${uid}, ${email}, ${!!b.owner})`;
      return json({ ok: true });
    case "/admin/create-user": {
      const pw = String(b.password ?? "");
      if (!validEmail(email)) fail(400, "Enter a valid email");
      if (pw.length < 8) fail(400, "Temporary password needs 8+ characters");
      const [exists] = await sql`select 1 from signage.users where email = ${email}`;
      if (exists) return json({ ok: true, existed: true });
      await sql`select signage.create_user(${email}, ${await hashPassword(pw)}, ${String(b.business_name ?? "").slice(0, 120)})`;
      return json({ ok: true, existed: false });
    }
    case "/admin/reset-password": {
      const pw = String(b.password ?? "");
      if (pw.length < 8) fail(400, "Temporary password needs 8+ characters");
      const [row] = await sql`select u.id, a.is_owner from signage.users u left join signage.accounts a on a.user_id = u.id where u.email = ${email}`;
      if (!row) fail(404, "No login with that email yet");
      if (row.is_owner && row.id !== uid) fail(400, "Admins change their own password after signing in");
      await sql`update signage.users set password_hash = ${await hashPassword(pw)} where id = ${row.id}`;
      if (row.id !== uid) await sql`delete from signage.sessions where user_id = ${row.id}`;
      return json({ ok: true });
    }
  }
  fail(404, "Not found");
}

async function importRoute(request, env, sql, sub, url) {
  const key = env.SIGNAGE_IMPORT_KEY || "";
  const given = request.headers.get("X-Import-Key") || "";
  if (key.length < 16 || given !== key) fail(403, "Import is switched off, or the key is wrong");
  if (request.method !== "POST") fail(404, "Not found");
  if (sub === "/import/database") {
    if (!env.SUPABASE_DB_URL) fail(400, "Add the SUPABASE_DB_URL secret first");
    return json(await importDatabase(env, sql, url.origin));
  }
  if (sub === "/import/media") {
    if (!env.MEDIA) fail(500, "Media storage is not set up yet");
    return json(await importMediaBatch(env, sql, url.searchParams.get("after")));
  }
  fail(404, "Not found");
}

/** Media files from R2. TVs download them whole; browsers ask for ranges to preview video. */
async function serveMedia(request, env, rawKey) {
  if (!env.MEDIA) return new Response("Not found", { status: 404 });
  if (!["GET", "HEAD"].includes(request.method)) return new Response("Method not allowed", { status: 405 });
  let key;
  try { key = rawKey.split("/").map(decodeURIComponent).join("/"); } catch { return new Response("Not found", { status: 404 }); }
  if (!key || key.includes("..")) return new Response("Not found", { status: 404 });

  const obj = await env.MEDIA.get(key, { range: request.headers, onlyIf: request.headers });
  if (!obj) return new Response("Not found", { status: 404 });
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("ETag", obj.httpEtag);
  headers.set("Accept-Ranges", "bytes");
  headers.set("Cache-Control", "public, max-age=31536000, immutable"); // names never change
  if (!("body" in obj)) return new Response(null, { status: 304, headers }); // onlyIf matched: not modified
  const r = obj.range;
  if (r && request.headers.has("Range")) {
    const start = r.offset ?? (r.suffix != null ? obj.size - r.suffix : 0);
    const length = r.length ?? (r.suffix != null ? r.suffix : obj.size - start);
    headers.set("Content-Range", `bytes ${start}-${start + length - 1}/${obj.size}`);
    headers.set("Content-Length", String(length));
    return new Response(request.method === "HEAD" ? null : obj.body, { status: 206, headers });
  }
  headers.set("Content-Length", String(obj.size));
  return new Response(request.method === "HEAD" ? null : obj.body, { status: 200, headers });
}
