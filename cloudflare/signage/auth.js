// Logins for SignageGeeks: bcrypt passwords (the same format Supabase used, so copied hashes
// keep working) and a random session cookie whose sha-256 is stored in signage.sessions.
import bcrypt from "bcryptjs";

export const COOKIE = "sg_session";
const SESSION_DAYS = 30;

export const hashPassword = (pw) => bcrypt.hash(pw, 10);
export async function verifyPassword(pw, hash) {
  if (!hash) return false;
  try { return await bcrypt.compare(pw, hash); } catch { return false; }
}

export const normEmail = (e) => String(e ?? "").trim().toLowerCase();
export const validEmail = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);

async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function readCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

const cookieHeader = (value, maxAge) =>
  `${COOKIE}=${value}; Path=/signage; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

/** Starts a session and returns the Set-Cookie header for it. */
export async function startSession(sql, userId) {
  const raw = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
  await sql`delete from signage.sessions where expires_at < now()`;
  await sql`insert into signage.sessions (id, user_id, expires_at)
            values (${await sha256(raw)}, ${userId}, now() + ${SESSION_DAYS + " days"}::interval)`;
  return cookieHeader(raw, SESSION_DAYS * 86400);
}

export async function endSession(sql, request) {
  const raw = readCookie(request, COOKIE);
  if (raw) await sql`delete from signage.sessions where id = ${await sha256(raw)}`;
  return cookieHeader("", 0);
}

/** The signed-in user ({ id, email }) or null. */
export async function currentUser(sql, request) {
  const raw = readCookie(request, COOKIE);
  if (!raw || !/^[0-9a-f]{64}$/.test(raw)) return null;
  const rows = await sql`select u.id, u.email from signage.sessions s join signage.users u on u.id = s.user_id
                         where s.id = ${await sha256(raw)} and s.expires_at > now()`;
  return rows[0] || null;
}
