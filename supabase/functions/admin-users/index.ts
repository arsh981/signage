// Owner-only: create a customer login (email + temporary password) from the dashboard.
// Deploy with "Verify JWT" on. Uses the project's built-in SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY.
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Who is calling? Must be the owner account.
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: who, error: whoErr } = await admin.auth.getUser(jwt);
  if (whoErr || !who?.user) return json({ error: "Please sign in again" }, 401);
  const { data: acc } = await admin.from("accounts").select("is_owner").eq("user_id", who.user.id).maybeSingle();
  if (!acc?.is_owner) return json({ error: "Only the owner can add customers" }, 403);

  let body: { action?: string; email?: string; password?: string; business_name?: string };
  try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "Enter a valid email" }, 400);
  if (password.length < 8) return json({ error: "Temporary password needs 8+ characters" }, 400);

  if (body.action === "create") {
    const { error } = await admin.auth.admin.createUser({
      email, password, email_confirm: true,
      user_metadata: { business_name: String(body.business_name || "").slice(0, 120) },
    });
    if (error) {
      if (/already|registered|exists/i.test(error.message)) return json({ ok: true, existed: true });
      return json({ error: error.message }, 400);
    }
    return json({ ok: true, existed: false });
  }

  if (body.action === "reset_password") {
    const { data: row } = await admin.from("accounts").select("user_id,is_owner").eq("email", email).maybeSingle();
    if (!row) return json({ error: "No login with that email yet" }, 404);
    if (row.is_owner) return json({ error: "Change the owner password from your own login" }, 400);
    const { error } = await admin.auth.admin.updateUserById(row.user_id, { password });
    if (error) return json({ error: error.message }, 400);
    return json({ ok: true });
  }

  return json({ error: "Unknown action" }, 400);
});
