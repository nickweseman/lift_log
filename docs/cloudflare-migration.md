# Netlify → Cloudflare Pages migration (runbook)

Hosting move only: same app, same data shape, same `/api/sync` contract. Written 2026-12-19.
The public hostname is deliberately NOT in this repo (public repo; see AGENTS.md). It is called
"the custom domain" below; the user knows it. The Pages project's own `*.pages.dev` address works the same.

## What was Netlify-specific, and what replaces it

| Netlify | Cloudflare Pages |
|---|---|
| `netlify.toml` `publish = "public"`, no build command | Pages project: build output directory `public`, build command empty, root directory `/` |
| `netlify.toml` redirect `/api/sync` → `/.netlify/functions/sync` | none needed: `functions/api/sync.js` IS the `/api/sync` route |
| Netlify Function `netlify/functions/sync.mjs` | Pages Function `functions/api/sync.js` (same handler: `lib/sync-handler.mjs`) |
| Netlify Blobs store `pf-workouts-v2` (strong consistency) | R2 bucket `pf-workouts-v2`, bound as `LIFT_LOG_DATA` (R2 is strongly consistent), adapter `lib/r2-store.mjs` |
| key `shared-workout-database`, daily `backups/YYYY-MM-DD` (newest 30) | same keys in the bucket, same rules (same handler code) |
| open endpoint (anyone with the URL) | sync code: Pages secret `SYNC_TOKEN`; every GET/POST needs `Authorization: Bearer <code>` (`lib/sync-auth.mjs`); no secret set = 503 for everything |
| CLI-only deploys (`netlify deploy --prod`, credits) | Git integration: every push to `master` deploys production (Pages Free: 500 builds/month, no credits) |
| `_redirects`, `_headers`, Forms, Identity, Edge Functions | none existed |

Unchanged: `GET /api/sync` → `{"data": <document or null>}`; `POST {"data": …}` → `{"ok": true}`; 400 invalid,
413 over 5,000,000 characters, 405 other methods, 503 storage problem; `Cache-Control: no-store`.
New: 401 `{"error":"Sync code required"}` (with `WWW-Authenticate: Bearer`) when the code is missing or wrong.
Origin-independent already: all URLs in the site are relative, manifest `start_url`/`scope` are `./`, the service
worker uses relative paths, and the localStorage keys (`pf-liftlog-v2`, `…:unsynced`, `…:needs-pull`; new
`…:sync-code`) do not depend on the host. Export JSON contains only the workout data (never the sync code).

## Cutover result (2026-12-19)
Done by the user: sync code made; bucket created (Standard, public access off); backup copy SKIPPED (R2 backups
start at cutover; old ones stay on Netlify and in the git-ignored `migration-backups/`); Pages project `lift-log`
created via the legacy Pages flow (first deploy 68853a8); binding and secret added and redeployed; `/api/sync`
without the code → 401; custom domain active. Import on the custom domain: 65 sessions, latest Dec 19 Chest & Abs,
synced to R2, 112 KB. Steps 8 (phone) and 9 (automation) done by the user the same day. Remaining: step 10
(Netlify retirement), waiting on the user's say-so.
Later the same day: Settings sync-code screen reworked (5561499) and the service-worker cache name made a hash of
the cached files (0998b0f) after a phone kept showing the old Settings. Any change to `public/` now needs
`npm run sw:stamp` (a test enforces it).

## Checked before cutover (2026-12-19, on master, nothing deployed)
- `npm test` (all tests, incl. `tests/sync-r2.test.mjs`, `tests/sync-code.test.mjs`) and `npm run format:check`
  green, also from a fresh clone (`git clone` → `npm ci` → tests → `wrangler pages functions build`).
- `wrangler pages dev public --r2=LIFT_LOG_DATA=pf-workouts-v2 --binding SYNC_TOKEN=…` (real Workers runtime,
  local R2): no code / wrong code → 401 on GET and POST; right code → `{"data":null}` on an empty bucket.
- `scripts/copy-netlify-backups-to-r2.ps1 -Local` copied all 10 Netlify backups (read-only on Netlify) into the
  local bucket; afterwards `backups/2026-12-19` was byte-identical to Netlify's.
- Clean origin in a fresh browser profile: the app said "enter the sync code in Settings" and uploaded nothing;
  after saving the code it synced; Import JSON of the live document (65 sessions, latest 2026-12-19
  Chest & Abs, no open session) gave 65 sessions, the same latest session, history and exercises identical to
  the source, cloud copy identical to the device; logging a set synced it; Export JSON returned 65 sessions plus
  the logged set and no sync code.
- Not checkable locally: the service worker (the in-app test browser refuses service workers on localhost for
  both Wrangler and the plain Python server). Check offline open on the phone after cutover.

## Cutover steps (the user does these in the Cloudflare dashboard)

### 0. Make a sync code
In PowerShell (prints a 32-character random code; keep it in a password manager):
```powershell
$b = New-Object byte[] 24; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b).Replace('+','-').Replace('/','_')
```

### 1. R2 bucket
Cloudflare dashboard → R2 Object Storage → Create bucket → name `pf-workouts-v2`, location Automatic,
storage class Standard → Create bucket. Leave public access OFF (no public URL, no custom domain on the bucket).

### 2. Copy the Netlify backups into it (optional, before step 6)
From the repo in PowerShell: `npx wrangler login` once (browser sign-in to Cloudflare), then
`powershell -ExecutionPolicy Bypass -File scripts\copy-netlify-backups-to-r2.ps1`.
It reads the backups from Netlify (read-only) into `migration-backups/` (git-ignored) and uploads them to the
bucket under the same keys. Skip it to start with fresh backups from cutover.

### 3. Pages project (legacy Pages flow)
Workers & Pages → Create application → at the bottom of the Create screen click the "Continue to Pages" link
(NOT the default Workers flow) → Import an existing Git repository → Get started → GitHub → authorize the
Cloudflare app for the repository `lift_log` → Begin setup:
- Project name: anything (it becomes `<name>.pages.dev`), e.g. `lift-log`
- Production branch: `master`
- Framework preset: None
- Build command: (leave empty)
- Build output directory: `public`
- Root directory (advanced): `/` (leave empty) — `functions/` must be at the root
- Environment variables: none here
→ Save and Deploy. This first deploy has no data binding yet: `/api/sync` answers 503, which is expected.

### 4. Bindings and the secret (Production only)
Project → Settings → Bindings → Add → R2 bucket: Variable name `LIFT_LOG_DATA`, bucket `pf-workouts-v2`,
environment **Production**.
Project → Settings → Variables and Secrets → Add: Type **Secret**, name `SYNC_TOKEN`, value = the code from
step 0, environment **Production**.
Do NOT add either to Preview (preview deploys then answer 503 and can never touch the data). Optionally
Settings → Builds → Branch control → Preview branches: None.
Then Deployments → the latest production deployment → ⋯ → Retry deployment (bindings apply on the next deploy).

### 5. Check the endpoint
```powershell
curl.exe -s https://<project>.pages.dev/api/sync
```
→ `{"error":"Sync code required"}`. With the code:
```powershell
curl.exe -s -H "Authorization: Bearer <code>" https://<project>.pages.dev/api/sync
```
→ `{"data":null}` (empty bucket).

### 6. Move the data (Export → Import)
1. Stop logging on the Netlify app from here until step 8 is done.
2. On the Netlify site (old app): Settings → Sync now (status "Synced"), then Export JSON. Note the file name.
   Check the file: history session count and the latest session (date + body part).
3. On the new site (a computer browser is easiest): open `https://<project>.pages.dev` (or the custom domain
   once step 7 is done) → Settings → Sync code → paste the code → Save code → status "Synced".
   (It uploads the starter catalog to the empty bucket; the import replaces it.)
4. Settings → Import JSON → pick the exported file → OK on "Replace this device’s workouts with your backup?".
5. Verify on the new site:
   - History: same number of sessions as the file; the newest entry has the same date and body part.
   - Today: the open session matches the old app (empty, or the same sets ticked if one was in progress).
   - Settings: "Synced"; Data size about the same as the file size.
   - Settings → Export JSON: the new file has the same session count and latest session.
   - Optional: `curl.exe -s -H "Authorization: Bearer <code>" https://<project>.pages.dev/api/sync` shows the data.
6. Log one test set on the new site, check it shows "Synced", then untick it.

### 7. Custom domain (this creates a DNS record: do it when ready to cut over)
Project → Custom domains → Set up a custom domain → enter the custom domain → Continue → Activate domain.
If the parent domain's DNS is on Cloudflare, the CNAME to `<project>.pages.dev` is created for you; otherwise
add that CNAME at the DNS provider. Wait for "Active" (HTTPS certificate issued), then open the custom domain
and check Settings shows "Synced" after entering the code. No Cloudflare Access.

### 8. Phone
Origins differ, so the home-screen app must be reinstalled: open the custom domain in the phone browser →
Settings → enter the sync code → Save code → it pulls the data (no import needed: the data is in the cloud) →
Share/menu → Add to Home Screen. On iPhone the home-screen app has its own storage: enter the code again INSIDE
the installed app. Then remove the old Netlify home-screen icon so nothing is logged there by mistake.
Check: History count + latest session, log a set → "Synced", open once in airplane mode (offline).

### 9. Daily export automation (only after step 6 is verified)
Change its URL from `https://glittery-muffin-2af2b5.netlify.app/api/sync` to `https://<custom domain>/api/sync`,
and make it send the header `Authorization: Bearer <code>` (GET; the response is the same `{"data": …}`).
If the automation drives the app's Export JSON button in a browser instead, enter the sync code once in that
browser's Settings.

### 10. Netlify stays as the fallback
The Netlify site keeps running untouched (still open, no sync code, its own data copy frozen at the export).
Retire it only when the user says so: then delete the Netlify site (or turn off its function), remove
`netlify.toml`, `netlify/`, `@netlify/blobs`, `tests/sync-blobs-integration.test.mjs`, the netlify parts of
`tests/site.test.mjs` and the `netlify:*` npm scripts, and update AGENTS.md.
Rollback before retirement: use the Netlify site again (its data is as of the export; anything logged on
Cloudflare since must be exported there and imported on Netlify).
