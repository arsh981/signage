# SignageGeeks backend on Cloudflare (replaces Supabase)

Runs inside the hub Worker (`cloudflare/worker.js`) at `hub.attiregeeks.com`:

| Address | What |
|---|---|
| `/signage/api/...` | Logins, screens, media, playlists, Customers/Admins tab, TV check-ins, Stripe webhook (`api.js`) |
| `/signage/media/...` | Uploaded videos and images, from the R2 bucket `signagegeeks-media` |
| `/signage/next/` | The new dashboard, for testing before the switch (`dashboard/`) |
| `/signage/next/import.html` | One-off copy from Supabase (`import.js`) |

Data lives in the same Neon database as LoyaltyGeeks, in its own `signage` schema. `schema.sql` is applied
by the Worker itself on the first request (bump `SCHEMA_VERSION` in `db.js` when you change it).

The TV app calls `/signage/api/rest/v1/rpc/device_register` and `.../device_config`, the same calls and
answers as Supabase, so the app only needs the new address.

## Worker settings (Cloudflare > Workers > signage (the hub Worker) > Settings > Variables and Secrets)

| Name | Type | Value |
|---|---|---|
| `DATABASE_URL` | Secret | Neon connection string (same as the loyaltygeeks Worker) |
| `STRIPE_WEBHOOK_SECRET` | Secret | `whsec_...` of the Stripe endpoint `https://hub.attiregeeks.com/signage/api/stripe-webhook` (event `invoice.paid`) |
| `SIGNAGE_IMPORT_KEY` | Secret, move only | any long random text (16+ characters) |
| `SUPABASE_DB_URL` | Secret, move only | Supabase > Connect > Session pooler string, with the database password |

Price IDs (`STRIPE_PRICES_SINGLE`, `STRIPE_PRICES_PACK`) are plain vars in `wrangler.jsonc`.

## Moving over (in this order)

1. Create the R2 bucket `signagegeeks-media` (Cloudflare > R2). Deploys fail without it.
2. Add `DATABASE_URL`, then merge. Nothing changes for customers: `/signage/` is still the Supabase dashboard.
3. Add the two move-only secrets, open `/signage/next/import.html`, run step 1 and step 2.
4. Sign in at `/signage/next/` with an existing login and check screens, media and playlists.
5. In Stripe, add the webhook endpoint above and set `STRIPE_WEBHOOK_SECRET`; turn the Supabase endpoint off.
6. Run the import once more (it picks up anything changed since step 3), then set `SIGNAGE_DASHBOARD=cloudflare`
   in `hub/build.sh` so `/signage/` serves the new dashboard.
7. Publish the new TV app and reinstall it on every TV (see the TV app PR).
8. Delete `SIGNAGE_IMPORT_KEY` and `SUPABASE_DB_URL`. Once no TV checks in at Supabase any more, pause the Supabase project.

Until a TV gets the new app, it keeps reading Supabase, so changes made in the new dashboard don't reach it.
Password reset emails are off until an email provider is set up; admins set temporary passwords in Customers.
