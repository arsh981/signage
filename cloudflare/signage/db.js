// Neon (Postgres) connection for the SignageGeeks API.
// DATABASE_URL is a Worker secret: the same Neon database LoyaltyGeeks uses. SignageGeeks keeps
// its tables in their own "signage" schema, created by schema.sql on first use.
import postgres from "postgres";
import schemaSql from "./schema.sql";

// Bump when schema.sql changes; the next request applies it once.
export const SCHEMA_VERSION = 1;
let schemaReady = false;

/** DATABASE_URL as pasted into a dashboard: tolerate quotes, spaces and a leading DATABASE_URL=. */
export function cleanDatabaseUrl(raw) {
  let v = String(raw ?? "").trim().replace(/^DATABASE_URL\s*=\s*/, "").trim();
  if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1).trim();
  return v;
}

/**
 * A small client for one request. Workers can't share a connection between requests,
 * so callers end it with ctx.waitUntil(sql.end()).
 */
export function connect(rawUrl, opts = {}) {
  const url = cleanDatabaseUrl(rawUrl);
  if (!url) throw new Error("DATABASE_URL is not set on the Worker");
  // Workers sockets can't do SCRAM channel binding, which Neon URLs ask for
  // (channel_binding=require). "prefer" still uses TLS and SCRAM password auth.
  return postgres(url, { max: 1, fetch_types: false, channel_binding: "prefer", ...opts });
}

/** Creates or updates the signage schema when it is older than SCHEMA_VERSION. */
export async function ensureSchema(sql) {
  if (schemaReady) return;
  const rows = await sql`select to_regclass('signage.meta') is not null as has`;
  if (rows[0].has) {
    const v = await sql`select version from signage.meta where id = 1`;
    if (v.length && v[0].version >= SCHEMA_VERSION) { schemaReady = true; return; }
  }
  await sql.begin(async (tx) => {
    // Two cold starts at once: only one runs the file.
    await tx`select pg_advisory_xact_lock(7413021)`;
    await tx.unsafe(schemaSql);
    await tx`insert into signage.meta (id, version) values (1, ${SCHEMA_VERSION})
             on conflict (id) do update set version = excluded.version`;
  });
  schemaReady = true;
}
