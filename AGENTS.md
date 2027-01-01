# AGENTS.md

Lift Log: a phone-first workout tracker (PWA) for the user's Planet Fitness strength sessions.
Static site in `public/` plus one Cloudflare Pages Function (`/api/sync`) that stores the whole app
database as one JSON blob in a Cloudflare R2 bucket. No framework, no build step, no accounts (a shared
"sync code" protects `/api/sync`).

## HOSTING: MIGRATED to Cloudflare Pages on 2026-12-19 (Netlify kept as a frozen fallback)
Read `docs/cloudflare-migration.md` first: what replaced each Netlify piece, the dashboard steps, the
Export → Import data move and its checks, and what was verified locally.
- LIVE on Cloudflare since 2026-12-19: Pages project `lift-log` (Git integration, production branch `master`; first
  deploy 68853a8), R2 bucket `pf-workouts-v2` bound as `LIFT_LOG_DATA`, secret `SYNC_TOKEN` set, custom domain
  active over HTTPS. Every push to `master` deploys (see Deploy).
- Cutover verified by the user on the custom domain (2026-12-19): Import JSON gave 65 sessions, latest Dec 19
  Chest & Abs, synced to R2, 112 KB; a request without the code gets 401. R2 daily backups start fresh from
  cutover (the user skipped copying the old ones; Netlify still holds backups 2026-12-10..19, and a local copy is
  in the git-ignored `migration-backups/` on the user's PC).
- Done by the user (confirmed 2026-12-19): phone home-screen app reinstalled from the custom domain with the sync
  code (this also confirms the 0998b0f cache fix on the phone), and the daily export automation switched to the
  custom domain with the `Authorization: Bearer <sync code>` header.
- Open, by the user's choice: retiring Netlify. The user will say when; until then leave it untouched (checklist
  at the end of docs/cloudflare-migration.md).

### Session log 2026-12-31 (issue #11, maker-checker loop; branch `mc/issue-11`, not deployed until merged)
- Reverted the emoji sample tests from issues #7 (`9e53179`) and #9 (`813ea89`): the Today body-part picker heading
  (`catPicker()` in `public/js/ui-today.js`) reads "Choose a body part" and the Today title in `public/js/main.js`
  (`labels.today`) and `public/index.html` (`<h1 id="title">`) reads "Today’s workout", with no emojis. Text only;
  `public/sw.js` `CACHE` restamped.

### Session log 2026-12-30 (issue #9, maker-checker loop; branch `mc/issue-9`, not deployed until merged)
- The Today screen title now reads "Today’s workout 🏋️" in `public/js/main.js` (`labels.today`) and the initial
  `<h1 id="title">` in `public/index.html`. The category-picker heading is unchanged. Text only; `public/sw.js`
  `CACHE` restamped.

### Session log 2026-12-30 (issue #7, maker-checker loop; branch `mc/issue-7`, not deployed until merged)
- The Today picker heading (`catPicker()` in `ui-today.js`) now reads "Choose a body part 💪" (the fallback list
  heading when no category is chosen remains "Choose a body part"). Text only; `public/sw.js` `CACHE` restamped.

### Session log 2026-12-28 (Cloudflare Access added; dashboard/API only, no code changes)
- User request: "put lift log behind the cloudflare access like my other apps".
- Configured four Self-hosted Cloudflare Access applications using the account's reusable policies (`Nick only` and `AI bypass`), matching the user's other Cloudflare Pages + MCP apps:
  1. **`Lift Log`** (`a600d519-5cf9-4971-ba86-4bc44d42911f`): whole-host custom domain + Pages production and preview `*.pages.dev` hostnames; reusable `Nick only` policy, One-time PIN only, instant auth (`auto_redirect_to_identity: true`), 730h (1-month) session, app launcher visible. Covers `/`, static assets, and `/oauth/authorize`.
  2. **`Lift Log (MCP)`** (`41cfef5a-d6f8-491e-a375-2ec4004580b3`): `/mcp` on the custom domain; reusable `AI bypass` policy (hidden from app launcher). Protected by MCP dual auth (bearer or OAuth 2.1).
  3. **`Lift Log (OAuth)`** (`fee1bb26-397f-490b-9fc0-db7afdcc8d16`): `/.well-known/oauth-*`, `/oauth/token`, `/oauth/register` on the custom domain; reusable `AI bypass` policy (hidden from app launcher).
  4. **`Lift Log (Sync API)`** (`b9a014c1-3c73-4c2d-92da-7d75e23bbbfc`): `/api/sync` on the custom domain; reusable `AI bypass` policy (hidden from app launcher). Protected by `Authorization: Bearer <SYNC_TOKEN>` so the daily export automation and PWA sync keep working without Access redirects.
- Deleted the now-redundant `lift (oauth authorize)` app (`45fd474c-c6f0-480e-bc08-2aa0438abc22`) after the whole-host app was live.
- Verified externally (unauthenticated curl): `/` (custom domain and `pages.dev`) and `/oauth/authorize` → 302 to Access PIN; `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server` → 200; `/oauth/register` → 400 and `/oauth/token` → 401 (reach server, not 302); `POST /mcp` no-auth → 401 with `resource_metadata`; `GET /api/sync` no-auth → 401 Bearer.
- Open: user signs in via One-time PIN on the custom domain in Edge and phone PWA to verify end-to-end.

### Session log 2026-12-28 (issue #5, maker-checker loop; branch `mc/issue-5`, not deployed until merged)
- `.machine` in `app.css` is a bordered, filled box again (V14 colors; the 2026-12-24 visual refresh had made it plain
  muted text). It covers every `exerciseTitle()` use: Today, History, logger heading, session editor. CSS only.
- Keep the equipment boxed: the user could not pick it out during a workout. `tests/site.test.mjs` guards it.
- Checked in headless Edge at 390 and 320 px with invented data; not checked on a real phone.

### Session log 2027-01-01 (`search_workouts` MCP tool, requested by the user)
- One text query over every saved workout (any age), exercises and gyms (`lib/search.mjs`, read scope). Returns
  `{query, count, results: [{id, type, title, date, status, text}]}`. The index site's `search_all` reads it as it is, so
  keep those field names.

### Session log 2026-12-28 (issues #1 and #3, maker-checker loop test; branch `mc/issue-3`, not deployed until merged)
- The Today picker heading (`catPicker()` in `ui-today.js`) reads "Choose a body part". Issue #1 had added "TEST" to it;
  issue #3 took that off. Text only. (Before issue #1 it read "Which body part are we working out today?".)

### Session log 2026-12-25 (second polish pass; pushed to `master` = deployed; code commit d067d4f)
- User request: "spend some time making lift log look more polished". Look only; README V18 lists what the user sees.
- `setsHtml(e, rows)` in `progress.js` is the ONE way to show an exercise's sets (Today, History, logger); don't format
  sets by hand. `repsOnly()` drops "× 0 lb" for bodyweight sets, never for assisted exercises.
- `emptyState(icon, html)` in `icons.js` for empty lists. Checkboxes and `.select` are drawn in `app.css`.
- History uses `monthLabel()` / `dayLabel()` (`ui-history-settings.js`); other screens still use `date()`.
- Text removed on purpose: "N completed sets" per logged exercise, the plate-loaded tip in Exercise details, and one
  of the two "Then begin working sets" lines.
- Checked in the in-app browser at 390 px with the 2026-12-10 backup, no cloud. 215/215 tests, `format:check` clean.
- Pushed on the user's "Push and deploy"; the Cloudflare Pages check on d067d4f reported success. `gh` is not
  installed here: read `https://api.github.com/repos/nickweseman/lift_log/commits/<sha>/check-runs` with curl.
- Open: the user checks on the phone: Settings shows Synced; History has month headings (if not, fully close and
  reopen the app); no text shows behind the clock when scrolling (`body::before` in `app.css`, untested on a phone).

### Session log 2026-12-24 (visual refresh; see git log for whether it is committed and pushed)
- User request: "spend some time making lift log look more polished like a professional app". Look only: no data, sync,
  PR-rule or default changes. README V17 lists what the user sees.
- `public/css/app.css` rewritten around tokens (`--lime` only for actions, the current choice and completed work).
  New `public/js/icons.js`: `icon(name)` returns inline SVG (paths only; tests count the chart's `<circle>`s).
- `render()` gives `#top` the class `sub` on inner screens: the page title becomes screen-reader-only and the sticky
  `#view > .heading` bar is the visible title. `#eyebrow` shows the date (Today) or session count (History).
- `syncTone()` in `store.js` sets the color of the Settings sync dot (`#syncDot`).
- Checked in the in-app browser at phone width with the 2026-12-10 backup, no cloud; not checked on a real phone.

### Session log 2026-12-21 (MCP endpoint with dual auth + equipment notes optional + auto-grow textareas; deployed on `master` through `09f3284`)
- `5ea0324`: Made equipment notes optional in Gyms & equipment (`public/js/ui-notes.js`, `docs/data-model.md`,
  `tests/notes-gyms.test.mjs`).
- `e11606f`: Auto-growing `textarea.field` (`public/js/main.js`, `public/css/app.css`, `public/sw.js` stamped
  `pf-lift-log-866f60b55418`, `tests/notes-gyms.test.mjs`).
- `9ac3a1f` + `09f3284`: Added dual-auth Streamable HTTP MCP server on Cloudflare Pages (`POST /mcp`, `GET` → 405
  `Allow: POST`, `DELETE` → 204):
  - Core modules: `lib/mcp-auth.mjs` (static bearer verification via existing `SYNC_TOKEN` or optional PBKDF2-SHA256
    `MCP_TOKEN_HASH` + HS256 JWT verification with `iss`/`aud` binding + scope checks), `lib/mcp-oauth.mjs` (RFC
    9728/8414 metadata, rate-limited/capped RFC 7591 DCR, optional static client fallback, PKCE S256 + CSRF-protected
    `/oauth/authorize` consent screen without `form-action 'self'` CSP, rotating SHA-256-hashed refresh tokens with
    family-wide reuse revocation in R2 under `mcp-oauth/`), `lib/mcp-tools.mjs` (10 tools: 6 `lifts:read`
    [`get_summary`, `list_exercises`, `get_exercise_history`, `list_sessions`, `get_session`, `list_gyms`, and
    `search_workouts` since 2027-01-01] + 4
    `lifts:write` [`update_session_note`, `update_exercise_notes`, `upsert_gym`, `upsert_gym_equipment`] with
    `dailyBackup()`), `lib/mcp-server.mjs` (JSON-RPC 2.0, protocol versions `2025-11-25`, `2025-06-18`,
    `2025-03-26`, `2024-11-05`).
  - Pages Functions: `functions/mcp.js`, `functions/.well-known/oauth-protected-resource.js`,
    `functions/.well-known/oauth-protected-resource/mcp.js`, `functions/.well-known/oauth-authorization-server.js`,
    `functions/oauth/register.js`, `functions/oauth/authorize.js`, `functions/oauth/token.js`.
  - Updated `public/sw.js` to bypass `/mcp`, `/oauth/`, `/.well-known/`, and `/cdn-cgi/`; added `data/` and `.env*`
    to `.gitignore`.
  - Cloudflare Production config: `lift-log` Pages project Production env vars = `PUBLIC_URL`, `OAUTH_SIGNING_KEY`,
    and existing `SYNC_TOKEN` (reused for static bearer auth; temporary `MCP_TOKEN_HASH` removed), R2 binding
    `LIFT_LOG_DATA` → `pf-workouts-v2` untouched. Added Self-hosted Cloudflare Access app `lift (oauth authorize)`
    (`45fd474c-c6f0-480e-bc08-2aa0438abc22`) on `/oauth/authorize` (`Nick only` policy, One-time PIN, 730h session;
    `/` and `/api/sync` untouched).
  - Instant OAuth revocation (without affecting static bearer token or phone sync): rotate `OAUTH_SIGNING_KEY`
    in Cloudflare Pages Production secrets and delete objects under `mcp-oauth/` in R2 bucket `pf-workouts-v2`.
  - Verification: `npm test` 212/212 passing (`tests/mcp-auth-oauth.test.mjs`, `tests/notes-gyms.test.mjs`),
    `npm run format:check` clean. Live external checks passed on the custom domain (`GET /` → 200, `GET /api/sync`
    no-auth → 401, `GET /oauth/authorize` no-PIN → 302 to Access PIN, all 3 `.well-known` endpoints → 200 JSON,
    `/oauth/register` & `/oauth/token` reachable without 302, `GET /mcp` → 405, `POST /mcp` no-auth/bad-bearer →
    401 with `resource_metadata`, valid bearer `initialize`/`tools/list`/`get_summary` → 200).
  - **Open / unverified by user (pick up here if needed):**
    1. End-to-end OAuth 2.1 connection in `gemini.google.com` (untested in Gemini until user connects and confirms).
    2. Static bearer (`SYNC_TOKEN`) test from Claude / Muse / ChatGPT after `09f3284`.
    3. Phone PWA check: Settings → Sync now shows `Synced`, optional equipment notes, auto-growing General gym notes.

### Session log 2026-12-20 (later session: Notes screen, overall session notes, gyms & equipment; pushed to `master` = deployed; code commit a91d8c0)
- a91d8c0: Overall session notes + dedicated Notes screen + Gyms & equipment notes (user request: "Add notes for an
  overall session and screen to see those notes easily (don't want them buried in history)" and "Add notes for
  particular gyms and their equipment, make equipment a dropdown since you should have the full list, with text box
  add allowed if its not in the dropdown").
  - Optional `sessionNote` string on `state.session` and `SavedSession`: entered on Today (`setSessionNote()`),
    saved in `finish()`, shown on Saved earlier today / History, and editable/clearable in Edit saved session.
  - New `public/js/ui-notes.js` (precached in `sw.js`, stamped `pf-lift-log-7a8f2e73ae43`) + 4th bottom nav tab
    `Notes` (`✎`) with two sub-tabs:
    - **Session notes**: in-progress session note (if any) + all saved overall session notes newest-first, with
      category filter chips (`All` + `CATS`) and 1-tap `✎ Edit` (opens `openEditSession()`).
    - **Gyms & equipment**: optional `state.gyms` array (`{ id, name, notes, equipment: [{ id, name, notes }] }`),
      validated in `cleanState()` (`SAFE_ID` on gym and equipment ids) and merged in `adoptLocal()`. Equipment
      dropdown (`equipmentCatalog()` / `equipmentSelectHtml()`) groups active exercises (`fullName`), machine lines
      (`KNOWN_MACHINES` + exercise `machine` values), and previously added custom equipment, plus
      `＋ Add other equipment…` (`__other__`) which reveals a text input for custom equipment.
  - Tests: `tests/notes-gyms.test.mjs` (7 tests) + updated `tests/workflow.test.mjs` for 4 nav tabs; 201/201 passing,
    `format:check` clean. Docs updated: `docs/data-model.md`, `README.md`, `AGENTS.md`.
  - Pushed on the user's "push and deploy" (`a91d8c0`). Open: user checks on phone (Synced, Notes tab, Session notes,
    Gyms & equipment dropdown + custom add).

### Session log 2026-12-20 (earlier: two Phase 2 user requests; pushed to `master` = deployed; last code commit 88d7be6)
- b1c58d1: NEXT SECOND badge (user request: "add a NEXT SECOND to my Chest exercises ... just like the first").
  `nextSecond(category)` in `public/js/progress.js`: of the FIRST-rotation members other than `nextFirst()`, the
  one whose latest saved SECOND session is oldest (never = oldest; ties follow list order); null with < 2 members.
  Shared helpers `lastAtOrder()`, `rotationMembers()`, `leastRecentAt()`. `nextFirstBadge(e)` now returns NEXT
  FIRST, else NEXT SECOND (`<span class="nextfirst nextsecond">`, outlined lime in `app.css`), in the list and the
  logger heading. No new data fields. Tests at the end of `tests/first-rotation.test.mjs`.
  Choice made without asking (change if the user says so): the "least recently SECOND" rule, mirroring NEXT FIRST.
- 88d7be6: go-up cue is a MESSAGE ONLY (user request: "don't automatically up the weight and reps ... keep the
  weight and reps the same as last session"; the message wording is fine as is). `lastDefaults()` no longer uses
  `goUpCue()`: today's rows keep last session's weight and reps (weight still rounded to the increment grid, as
  before). `goUpBlock()` text unchanged, so it still says "Today starts at X lb" (offered to reword to e.g.
  "Next: X lb"; the user has not asked). Tests updated in `progress-features` and `break-it`; README,
  docs/data-model.md updated.
- Both pushed on the user's "push and deploy" (39eb906..88d7be6). Open: the user checks on the phone (Synced,
  NEXT SECOND badge, go-up rows unchanged); the deploy finishing was not verified from here.

### Session log 2026-12-19 (all pushed to `master`, so all deployed on Cloudflare; last code commit ed04d96)
- e0a84f0: the migration code: Pages Function `functions/api/sync.js`, R2 adapter, sync-code check
  (`lib/sync-auth.mjs`), app sends the code + Settings entry, backup-copy script, runbook, docs. Verified locally
  with `wrangler pages dev` + local R2 (401 without/with wrong code; import of the live data matched exactly).
- 68853a8: `.gitattributes` (LF checkouts) so a fresh Windows clone passes `format:check`.
- f23fad6, cb0fb1a: docs: user approved shipping master as-is; cutover verified (65 sessions, Dec 19 Chest & Abs).
- 5561499: Settings sync-code UX (user request after cutover): saved state with masked code, Replace / Remove,
  new codes checked against the server before they are stored, inline results. See "How the app works".
- 0998b0f: bug the user hit: 5561499 changed precached files without bumping the service-worker CACHE, so a
  device kept showing the old Settings. Now CACHE = hash of the precached files (`npm run sw:stamp`), a test
  fails when stale, and install fetches with `cache: 'reload'`. Analysis given to the user: the app is network-first,
  so stale UI needs a failed/slow (>2.5 s) fetch or an app resumed from the background; the "re-enter the code"
  prompt was most likely the old UI (which always showed an empty field even with a code saved), unless it was an
  iPhone home-screen app, whose storage is separate from Safari. The user then reinstalled the phone app; done.
- ed04d96: favicons for Edge tabs/favorites: added `public/favicon.svg` and multi-size `public/favicon.ico`
  (16/32/48px) adapting the `#bafa6f` rounded square + `#172319` checkmark from `icon.png`, linked in
  `public/index.html` alongside `manifest.webmanifest` and `apple-touch-icon` (`icon.png`), precached in
  `public/sw.js` (stamped `pf-lift-log-2a5616bb20af`), guarded by `tests/site.test.mjs`, and verified live on
  the custom domain (200 for `/favicon.ico`, `/favicon.svg`, and `/`).
- The public hostname is "the custom domain". NEVER write it (or the `*.pages.dev` name) in this repo: the repo
  is public (the user's rule, 2026-12-19). The user knows it.
- Netlify site `glittery-muffin-2af2b5` stays live and UNTOUCHED as the fallback until the user says to retire
  it: do not delete it, redeploy it, or write to its Blobs. Its copy of the data freezes at the user's export.
  Retirement checklist: end of `docs/cloudflare-migration.md`.
- Stop and ask the user before: deleting anything Netlify, any DNS change, anything that risks workout data.
- The user's daily export automation switches to the custom domain (and sends the sync code header) only after
  the user verifies the import. Do not change that automation.
- The first Cloudflare deploy ships `master` as it is, which includes two changes never deployed on Netlify:
  98bc6ee (unticking Track order leaves the FIRST rotation) and 814ef86 (weight/rep-based Progress chart setting). The user
  approved shipping them (2026-12-19).

The work goes in phases; do one phase at a time and stop for the user's check.

## Status
Everything below was DEPLOYED on Netlify: the last Netlify production deploy (2026-12-10) is commit 922591d. Details of each change: README version history (V11-V14) and docs/data-model.md.

- Phase 1 (cleanup, agent docs, unit tests; no behavior or data changes): done.
  - The single 52 KB `index.html` was split into `public/index.html`, `public/css/app.css` and `public/js/*.js`
    (verified equivalent: same JS syntax tree, same minified CSS, identical render in headless Edge).
  - Site files live in `public/` (`netlify.toml` publishes it); the sync logic is in `netlify/lib/sync-handler.mjs`.
  - The old Netlify site is linked to the GitHub repo, but its continuous deployment is STOPPED.
- Phase 1.5: done. 5 MB cloud limit; daily cloud backups `backups/YYYY-MM-DD` (newest 30); opening an exercise no
  longer uploads; plates on the Today screen; small cleanups.
- Phase 2 (features, one user request at a time): done so far:
  - Order tracking for any exercise (`trackOrder` checkbox), with three positions FIRST / SECOND / THIRD-or-later
    (`first`/`second`/`third`, untapped default `second`). Old `'after'` values were converted by note.
  - `machine` as its own exercise field, shown as a chip after the name. Machines were split out of names once
    (`migrateState()`, idempotent). Known machines: Hammer Strength, Matrix Ultra/Versa/Magnum/Aura, Elevate Core,
    Captains Chair.
  - List order: sort rank, then most recently used, never-used last (`sortExercises()`).
  - The list badge is the weight PR (`bestWeight()`); the logger shows 5 previous sessions.
  - FIRST rotation (`firstRotation`, default on for the chest/incline/decline presses): a "NEXT FIRST" badge marks
    the member done FIRST least recently (`nextFirst()`); an outlined "NEXT SECOND" badge marks, of the others, the
    one done SECOND least recently (`nextSecond()`, added 2026-12-20).
  - "Time to go up" cue: 3+ sets all at 10+ reps at one weight, shows a message naming the next weight (`goUpCue()`). Message only: since 2026-12-20 (user's choice) today's rows keep last
    session's weight and reps.
  - Progress chart on the logger (`public/js/ui-chart.js`; colors validated for the dark card surface).
  - `assisted` flag (default by name "assisted"): less weight counts as stronger everywhere.
  - Sync: unsynced flag kept across restarts (`pf-liftlog-v2:unsynced`); a blank or Reset device uploads nothing until
    it has seen the cloud (`pf-liftlog-v2:needs-pull`, then `adoptLocal()`); `cleanState()` validates all incoming data
    and rejects unsafe ids; a refused save shows "NOT SYNCED" (Settings also shows the data size); a pull answer
    that raced a local edit is ignored; uploads are coalesced (1 s) and sent at once on hide.
  - Speed: History paged by 30; the service worker uses the cache after 2.5 s on a weak network (cache name =
    `pf-lift-log-<hash of the precached files>`, see Working rules).
  - An adversarial review (2026-12-10) found data-loss, crash and XSS bugs; all were fixed with tests
    (`tests/break-it.test.mjs`, `tests/sync-speed.test.mjs`). Known, not fixed: right after a deploy, a weak
    connection can load some files new and some cached, until the next open.

### Earlier notes (from 2026-12-10)
- Done by the user: checked the deploy on the phone; set the machines of the two Knee Raises and Intermediate Scrunches.
- Done by the user: "Chest press · Matrix Ultra" is NOT in the round robin (only used when the main machine is
  unavailable); the user turned off its Track order and FIRST rotation in the app.
- Deployed with the first Cloudflare deploy (2026-12-19): in Edit exercise, unticking Track order also takes the
  exercise out of the FIRST rotation; and the per-exercise weight-based / rep-based Progress chart setting.
- Migration (2026-12-19): the user chose R2 storage, a sync code on all `/api/sync` reads and writes, and keeping
  the hostname out of the repo. Dashboard steps and import done and verified the same day.
- Choices made without an answer, so change them if the user says so: newly tracked exercises default to SECOND (like the
  chest presses).
- Next Phase 2 ideas offered but not chosen: warm-up sets worked out from the working weight, and a rest timer.

## Layout
- `public/index.html`: page shell and the ordered `<script>` list.
- `public/js/`: classic scripts sharing ONE global scope, loaded in this order:
  `config.js` (constants, starting catalog) → `icons.js` (`icon()`) → `exercise-rules.js` → `plates.js` → `store.js`
  (state load/migration, save, cloud sync, `$`/`esc`/`toast`) → `progress.js` (history, defaults,
  PR/regression math, `sets()`) → `ui-today.js` → `ui-exercise-form.js` → `ui-session-editor.js` →
  `ui-celebration.js` → `ui-chart.js` → `ui-logger.js` → `ui-history-settings.js` → `ui-notes.js` → `main.js` (`render()`,
  listeners, startup; must stay last).
- `public/sw.js`: offline service worker (network first, cache fallback; skips `/api/`).
- `public/css/app.css`, `public/manifest.webmanifest`, icons.
- `functions/api/sync.js`: the Cloudflare Pages Function for GET/POST `/api/sync` (the file path is the route).
  It checks the sync code (`lib/sync-auth.mjs`, secret `SYNC_TOKEN`), then runs `lib/sync-handler.mjs` on the R2
  bucket bound as `LIFT_LOG_DATA` through `lib/r2-store.mjs` (an adapter giving R2 the store API the handler uses).
  Only `onRequest` may be exported from files in `functions/` (Pages treats `onRequest*` exports as routes).
- `lib/sync-handler.mjs`: request handling, shared by both hosts: key, 5 MB limit, daily backups.
- OLD host, kept until retired: `netlify.toml`, `netlify/functions/sync.mjs` (Netlify Blobs, no sync code).
- `scripts/copy-netlify-backups-to-r2.ps1`: one-time copy of the Netlify daily backups into R2 (Netlify read-only).
- `docs/data-model.md`: the stored JSON shape and the PR/regression rules. **Read it before touching data.**
- `tests/`: `node:test` unit tests. `tests/helpers/load-app.mjs` runs the real browser scripts in a
  Node `vm` with a fake DOM/localStorage/fetch/timers. `sync-blobs-integration.test.mjs` runs the sync
  handler against the real `@netlify/blobs` library on its local `BlobsServer` (temp folder, never Netlify).
  `sync-r2.test.mjs` runs the Pages Function on an in-memory R2 bucket; `sync-code.test.mjs` the app side of the code.
- `README.md`: user-facing notes and the version history (V3–V18).
- `docs/cloudflare-migration.md`: hosting settings, migration runbook, and what was verified.

## How the app works
- UI = HTML strings: each view function returns a template string, `render()` puts it in `#view`,
  and buttons call globals through inline `onclick="..."`. So app functions must stay global
  (no ES modules, no bundler) unless the user approves a bigger rewrite.
- All user text going into HTML must go through `esc()`.
- Every change mutates `state`, then calls `save()` (localStorage at once, cloud push 1 s after the last change
  or at once when the app is hidden, retry every 3 s while offline, 60 s while the cloud refuses), then `render()`.
  Unsynced changes are flagged in localStorage `pf-liftlog-v2:unsynced`, so a restart uploads them instead of
  pulling the older cloud copy over them.
- Every `/api/sync` request sends `Authorization: Bearer <sync code>` when the device has one (localStorage
  `pf-liftlog-v2:sync-code`, entered in Settings; never part of the data or Export JSON). A 401 shows
  "NOT SYNCED · enter the sync code in Settings"; a blank device uploads nothing until a pull succeeds.
- Settings → Sync code (`syncCodeSection()` in `ui-history-settings.js`): with a code saved it shows a saved state
  (masked `••••••` + last 2 characters, last successful sync time, Replace code / Remove code with a confirm); the
  entry field only shows when no code is saved or after Replace. Save code first checks the typed code with one
  GET `/api/sync` and stores it only on 200, so a wrong code never replaces a working one; the result (accepted
  and synced, rejected, offline, server error) shows inline in `#syncCodeMsg`. The full code is never rendered.
- `pull()` runs on start, tab focus, reconnect and pull-down; it replaces local `state` with the cloud
  copy whenever there are no unsynced local changes. Whole-document last write wins.
- Screen state is in globals: `page`, `selected`, `adding`, `editingExercise`, `editingSession`, `editingPlates`.

## Working rules
- Ask before deviating from what the user asked for in the current phase.
- **Data safety.** The live cloud document holds the user's real workout history (R2 bucket `pf-workouts-v2` on
  Cloudflare once migrated; Netlify Blobs store `pf-workouts-v2` before). Do not change the storage keys
  (`pf-liftlog-v2`, bucket/store `pf-workouts-v2`, key `shared-workout-database`, binding `LIFT_LOG_DATA`)
  or the meaning of existing fields. New fields must be optional, with old data still loading.
  Any change that needs a migration: describe it and ask first. Never write to the live `/api/sync` (either host)
  from tests or scripts. Never put the sync code in the repo. Before a risky change, ask the user to Export JSON from Settings.
- After changing ANY file in `public/`: `npm run sw:stamp`. It sets `CACHE` in `public/sw.js` to a hash of every
  precached file (`scripts/sw-stamp.mjs`), so phones install the new files and drop old caches;
  `tests/site.test.mjs` fails when it is stale. (5561499 shipped without a bump; fixed and guarded 2026-12-19.)
- Adding a script: add it to `public/index.html` in the right order, add it to `PRECACHE` in
  `public/sw.js`, then `npm run sw:stamp`. `tests/site.test.mjs` checks this.
- Run `npm test` and `npm run format:check` before calling work done. Add tests for new logic.
- Keep it deployable on Cloudflare Pages with no build command (output `public`, functions in `functions/`).
- Git: branch `master` (the user prefers it over `main`), remote `origin` →
  https://github.com/nickweseman/lift_log (PUBLIC repo). Once the Cloudflare project exists, a push to `master`
  DEPLOYS to production: push only finished, tested work, and only when the user says "push and deploy" (see Deploy).
- `lift-log-*.json` are the user's JSON backups, committed by their choice. The notes in them are personal:
  never quote them outside this repo, and never edit them.
- On Cloudflare, `/api/sync` needs the sync code; the old Netlify site is still open to anyone with its URL.
  Do not add personal data to the repo, and do not publish the site URL or the custom domain.

## Environment
- Windows 11. Node.js 26 LTS (installed 2026-12-10 via winget at `C:\Program Files\nodejs`). npm.
- Netlify CLI 27, global (`C:\Users\nickw\AppData\Roaming\npm`), logged in and linked to the OLD site (see Deploy →
  Netlify). Read-only use is fine (`netlify blobs:list` / `blobs:get`); nothing that writes.
- Cloudflare: no CLI login is set up in this repo. `npx wrangler login` is the user's step (browser sign-in), needed
  only for `scripts/copy-netlify-backups-to-r2.ps1` or `wrangler r2 object get --remote`.
- If `node` or `netlify` is not found in an already-open shell, prefix PATH: Git Bash
  `export PATH="/c/Program Files/nodejs:/c/Users/nickw/AppData/Roaming/npm:$PATH"`; PowerShell
  `$env:Path = "C:\Program Files\nodejs;C:\Users\nickw\AppData\Roaming\npm;$env:Path"`.
- `npm install`; `npm test` (node:test, no browser needed); `npm run format` / `npm run format:check` (Prettier).
- Local Cloudflare stack (site + function + local R2, real Workers runtime): `npm run dev:cf` → http://localhost:8789,
  sync code `local-dev-sync-code-123456` (local only), data in `.wrangler/state` (git-ignored). Uses
  `npx wrangler@4`. Stop it by its process: the `workerd` child can outlive the shell and keep the port.
- Local preview without cloud sync: `python -m http.server 8000 --directory public`, then open
  http://localhost:8000 (`/api/sync` 404s, so the app shows "Offline · saved on this device"; data stays in that
  browser's localStorage).
- The in-app test browser refuses service workers on localhost; check offline behavior on a real deploy.
- Shells: Claude Code runs Git Bash (forward slashes; `&&` works). Windows PowerShell 5.1 has no `&&`; use `;`.
- `.venv/` is a leftover PyCharm interpreter; the project has no Python code.

## Deploy
### Cloudflare Pages (the host once the migration is done)
Pages project (legacy Pages flow, Git integration with this repo): production branch `master`, framework None,
build command EMPTY, build output directory `public`, root directory `/`. Production-only settings: R2 binding
`LIFT_LOG_DATA` → bucket `pf-workouts-v2`; secret `SYNC_TOKEN`. Preview environment has NO binding and NO secret
(preview deploys answer 503 and cannot touch the data). Custom domain attached in the project (name: see the user).
Free plan: 500 builds/month; no deploy credits to save.

When the user says **"push and deploy"**:
1. `npm test` and `npm run format:check` pass, and the work is committed.
2. `git push` → Cloudflare builds and deploys `master` (Workers & Pages → the project → Deployments).
3. Ask the user to check the app (Settings → Sync now shows "Synced").
Rollback: Pages → Deployments → an older deployment → ⋯ → Rollback (code only; R2 data unaffected).
Data stays in R2 across deploys. The bucket is private (no public access).

### Netlify (old host, fallback until retired; do not use without the user's say-so)
Continuous deployment stopped (2026-12-10). Production deploys only from the CLI: `npm run netlify:deploy`
(15 of 300 monthly credits each; 5 used in December 2026; running out pauses ALL the user's Netlify sites).
`npm run netlify:deploy:preview` makes a free draft behind Netlify login. Netlify CLI 27 is logged in and linked
(`.netlify/state.json`) to site `glittery-muffin-2af2b5` (id `0563f728-e14b-4ccb-8b56-430a218a3565`).
Never run `netlify init` or create a site. `sunny-macaron-03e256` is retired: ignore it.
Every Netlify deploy (production or draft) uses the same Netlify Blobs data.

## Decided: do not raise again
The user considered and REJECTED these (2026-12-10). Don't propose them or build toward them:
- Fixing two-device overwrites. Sync stays whole-document last write wins.
- Accounts or logins. (Changed 2026-12-19: user asked for one shared sync code on `/api/sync`; changed 2026-12-28:
  user asked to put Lift Log behind Cloudflare Access like their other apps, with bypasses on `/mcp`, OAuth machine
  endpoints, and `/api/sync`.)

## Open items
- History only grows. At about 100 KB/month the 5 MB ceiling is roughly four years away. Settings shows the size
  (flagged from 80%) and a 413 now shows "NOT SYNCED · cloud full"; archiving old history is not built.
