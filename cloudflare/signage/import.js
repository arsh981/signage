// One-off copy of SignageGeeks from Supabase into Neon + R2. Safe to run more than once:
// rows keep their Supabase ids and are updated in place, and media already in R2 is skipped.
//
// Needs two temporary Worker secrets (delete both after the move):
//   SIGNAGE_IMPORT_KEY  any long random text; typed into /signage/import.html
//   SUPABASE_DB_URL     Supabase → Connect → "Session pooler" connection string (with the password)
import { connect } from "./db.js";

export const SUPABASE_URL = "https://cewqyqbvsrlmdczdmuxz.supabase.co";
export const mediaUrl = (origin, path) => `${origin}/signage/media/${String(path).split("/").map(encodeURIComponent).join("/")}`;

/** Copies logins, accounts, payments waiting for sign-up, playlists, media rows and paired screens. */
export async function importDatabase(env, sql, origin) {
  // Supabase strings don't say sslmode; it must be TLS anyway (sslmode=disable is for local tests).
  const ssl = /sslmode=disable/.test(env.SUPABASE_DB_URL) ? false : "require";
  const src = connect(env.SUPABASE_DB_URL, { ssl, prepare: false });
  try {
    const users = await src`select u.id, lower(u.email) as email, u.encrypted_password, u.created_at
                              from auth.users u join public.accounts a on a.user_id = u.id`;
    const accounts = await src`select user_id, email, business_name, is_owner, trial_ends_at, paid_until, screens_paid,
                                      quota_gb::float8 as quota_gb, last_order, created_at from public.accounts`;
    const pending = await src`select email, screens, paid_until, order_ref, business_name, quota_gb::float8 as quota_gb, created_at
                                from public.pending_payments`;
    const playlists = await src`select id, owner_id, name, to_json(items) as items, created_at from public.playlists where owner_id is not null`;
    const videos = await src`select id, owner_id, name, path, ext, kind, size::float8 as size, duration, created_at
                               from public.videos where owner_id is not null`;
    const screens = await src`select id, token, owner_id, name, playlist_id, media_id, to_json(items) as items, muted, model,
                                     app_version, last_seen, paired_at, created_at
                                from public.screens where paired and owner_id is not null`;

    const report = { users: 0, accounts: 0, pending: 0, playlists: 0, media: 0, screens: 0, skipped: [] };
    await sql.begin(async (tx) => {
      const ids = new Set();
      for (const u of users) {
        const clash = await tx`select id from signage.users where email = ${u.email} and id <> ${u.id}`;
        if (clash.length) { report.skipped.push(`${u.email}: already signed up on the new system`); continue; }
        await tx`insert into signage.users (id, email, password_hash, created_at)
                 values (${u.id}, ${u.email}, ${u.encrypted_password || null}, ${u.created_at})
                 on conflict (id) do update set email = excluded.email, password_hash = excluded.password_hash`;
        ids.add(u.id); report.users++;
      }
      for (const a of accounts) {
        if (!ids.has(a.user_id)) continue;
        await tx`insert into signage.accounts (user_id, email, business_name, is_owner, trial_ends_at, paid_until, screens_paid, quota_gb, last_order, created_at)
                 values (${a.user_id}, ${a.email}, ${a.business_name}, ${a.is_owner}, ${a.trial_ends_at}, ${a.paid_until}, ${a.screens_paid},
                         ${a.quota_gb}, ${a.last_order}, ${a.created_at})
                 on conflict (user_id) do update set email = excluded.email, business_name = excluded.business_name, is_owner = excluded.is_owner,
                   trial_ends_at = excluded.trial_ends_at, paid_until = excluded.paid_until, screens_paid = excluded.screens_paid,
                   quota_gb = excluded.quota_gb, last_order = excluded.last_order`;
        report.accounts++;
      }
      for (const p of pending) {
        await tx`insert into signage.pending_payments (email, screens, paid_until, order_ref, business_name, quota_gb, created_at)
                 values (${p.email}, ${p.screens}, ${p.paid_until}, ${p.order_ref}, ${p.business_name}, ${p.quota_gb}, ${p.created_at})
                 on conflict (email) do update set screens = excluded.screens, paid_until = excluded.paid_until, order_ref = excluded.order_ref,
                   business_name = excluded.business_name, quota_gb = excluded.quota_gb`;
        report.pending++;
      }
      for (const v of videos) {
        if (!ids.has(v.owner_id)) continue;
        await tx`insert into signage.videos (id, owner_id, name, path, url, ext, kind, size, duration, created_at)
                 values (${v.id}, ${v.owner_id}, ${v.name}, ${v.path}, ${mediaUrl(origin, v.path)}, ${v.ext}, ${v.kind}, ${v.size}, ${v.duration}, ${v.created_at})
                 on conflict (id) do update set name = excluded.name, path = excluded.path, url = excluded.url, ext = excluded.ext,
                   kind = excluded.kind, size = excluded.size, duration = excluded.duration`;
        report.media++;
      }
      for (const p of playlists) {
        if (!ids.has(p.owner_id)) continue;
        await tx`insert into signage.playlists (id, owner_id, name, items, created_at)
                 values (${p.id}, ${p.owner_id}, ${p.name}, array(select json_array_elements_text(${tx.json(p.items || [])}::json)::uuid), ${p.created_at})
                 on conflict (id) do update set name = excluded.name, items = excluded.items`;
        report.playlists++;
      }
      for (const s of screens) {
        if (!ids.has(s.owner_id)) continue;
        await tx`insert into signage.screens (id, token, paired, owner_id, name, playlist_id, media_id, items, muted, model, app_version, last_seen, paired_at, created_at)
                 values (${s.id}, ${s.token}, true, ${s.owner_id}, ${s.name}, ${s.playlist_id}, ${s.media_id},
                         array(select json_array_elements_text(${tx.json(s.items || [])}::json)::uuid),
                         ${s.muted}, ${s.model}, ${s.app_version}, ${s.last_seen}, ${s.paired_at}, ${s.created_at})
                 on conflict (id) do update set name = excluded.name, playlist_id = excluded.playlist_id, media_id = excluded.media_id,
                   items = excluded.items, muted = excluded.muted, owner_id = excluded.owner_id`;
        report.screens++;
      }
    });
    return report;
  } finally {
    await src.end({ timeout: 2 });
  }
}

/** Copies up to `batch` media files from Supabase Storage into R2, starting after `after` (a video id). */
export async function importMediaBatch(env, sql, after, batch = 5) {
  const rows = await sql`select id, path, ext, kind from signage.videos
                         where ${after || ""} = '' or id::text > ${after || ""} order by id::text limit ${batch}`;
  const out = { copied: [], already: 0, failed: [], next: rows.length === batch ? rows[rows.length - 1].id : null };
  for (const v of rows) {
    if (await env.MEDIA.head(v.path)) { out.already++; continue; }
    const src = `${SUPABASE_URL}/storage/v1/object/public/videos/${String(v.path).split("/").map(encodeURIComponent).join("/")}`;
    let r;
    try { r = await fetch(src); } catch (e) { out.failed.push(`${v.path} (${e.message})`); continue; }
    if (!r.ok || !r.body) { out.failed.push(`${v.path} (HTTP ${r.status})`); continue; }
    const type = r.headers.get("content-type") || (v.kind === "image" ? "image/jpeg" : "video/mp4");
    // R2 needs the length up front when streaming; Supabase always sends it.
    const len = Number(r.headers.get("content-length"));
    const body = len ? r.body.pipeThrough(new FixedLengthStream(len)) : await r.arrayBuffer();
    await env.MEDIA.put(v.path, body, { httpMetadata: { contentType: type } });
    out.copied.push(v.path);
  }
  return out;
}
