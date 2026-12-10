# AGENTS.md

Lift Log: a phone-first workout tracker (PWA) for the user's Planet Fitness strength sessions.
Static site in `public/` plus one Netlify Function (`/api/sync`) that stores the whole app
database as one JSON blob in Netlify Blobs. No framework, no build step, no login.

The work goes in phases; do one phase at a time and stop for the user's check.

## Status
- Phase 1 (cleanup, agent docs, unit tests; no behavior or data changes): done 2026-12-10, waiting for the user's check.
  - The single 52 KB `index.html` was split into `public/index.html`, `public/css/app.css` and
    `public/js/*.js`, formatted with Prettier. Verified equal to the original: same JS syntax
    tree statement for statement, same minified CSS, and an identical rendered page in headless
    Edge. Only change: the unused `previousMaxWeight()` was removed.
  - Site files moved to `public/` (`netlify.toml` publishes `public`), so tests and docs are
    not served. The service worker cache name went to `pf-lift-log-v11-static` with the new files precached.
  - The sync function's logic moved to `netlify/lib/sync-handler.mjs` (testable without Netlify);
    same store, key, limits and responses.
  - 2026-12-10: the user linked the EXISTING Netlify site to the GitHub repo (branch `master`). The first
    Git-linked deploy worked, with all workouts present. Later the same day the user STOPPED continuous
    deployment to save credits: pushes no longer deploy (see Deploy).
- Phase 1.5 (from Phase 1's open items, chosen by the user): done 2026-12-10, waiting for "push and deploy".
  - Cloud size limit raised from 1 MB to 5 MB (`MAX_BYTES`).
  - Daily cloud backups: `backups/YYYY-MM-DD` in the same Blobs store, newest 30 kept (see docs/data-model.md
    for how to restore). Tested against the real `@netlify/blobs` library on its local server.
  - Opening an exercise no longer saves or uploads (`sets()` no longer calls `save()`).
  - Today screen shows plates for plate-loaded sets. Removed unused `weightLabel()`, `category()`, `syncedRevision`.
    Theme colors now all `#101218`. The README's first "V12" heading is now V11.
    Service worker cache is `pf-lift-log-v12-static`.
- Phase 2 (new features, added one request at a time; not deployed yet, ships with Phase 1.5 on "push and deploy"):
  - 2026-12-10, order tracking for any exercise (README V13): a "Track order" checkbox in Add and Edit exercise
    (`trackOrder`). `isChestOrder()` was renamed `tracksOrder()` (flag, else the old name rule). Turning it on
    backfills past sessions' `orders` from notes (`backfillOrders`, `orderFromNote`; rules in docs/data-model.md).
    `finish()` now saves the position of every tracked exercise explicitly. A dry run on the user's 2026-12-10
    backup classified notes as intended; the chest presses' stored orders are untouched.
    Kept like the chest presses: an untapped session defaults to SECOND / AFTER.
  - 2026-12-10, V14 (README): three positions `first`/`second`/`third` (THIRD / AFTER; default `second`);
    `machine` field on exercises with a chip after the name (`exerciseTitle()`, plain text `fullName()`);
    list sort `sortExercises()` (rank, then most recent use, never-used last). One-time, idempotent
    `migrateState()` in store.js converts old `'after'` orders (by note) and splits machines out of names;
    rules in docs/data-model.md. Dry run on the 2026-12-10 backup: 14 → second, 11 → third, 4 unset
    chest sessions filled; 32 names split, "Notes on Matrix Versa line" untouched.
  - 2026-12-10: list badge shows the weight PR (`bestWeight()`/`bestLabel()`) instead of the stored starting
    `weight`; the logger shows `PREVIOUS_SESSIONS` = 5 previous sessions (was 3). Deployed 2026-12-10.
  - 2026-12-10 (not deployed), break-and-speed pass: unsynced flag persisted (fixes an offline workout being
    lost when the app restarts before uploading), identical pulls skip the redraw, uploads coalesced (1 s) and
    flushed on hide, History paged by 30, service worker falls back to cache after 2.5 s on a weak network.
    Then fixes from an adversarial review: pull ignores answers that raced a local edit; a blank or Reset device
    uploads nothing until it has seen the cloud (then adds its own sessions to it); `cleanState()` validates
    load/pull/import data and rejects unsafe ids (XSS via onclick); escaped plate weight in the session editor;
    stale "not syncing" warning cleared; go-up cue on the increment grid; junk reps; `splitMachine` leftovers;
    chart gridlines on big ranges. Known, not fixed: right after a deploy, a weak connection can load some
    files new and some cached (only until the next open).
  - 2026-12-10 (not deployed): go-up cue (`goUpCue()`), progress chart (new `public/js/ui-chart.js`, cache
    `pf-lift-log-v13-static`), `assisted` flag, clear "NOT SYNCED" on refused cloud saves + data size in Settings.
  - 2026-12-10, FIRST rotation (not deployed): optional `firstRotation` flag (default by name: chest/incline/
    decline presses); `nextFirst(category)` badges the member done FIRST least recently ("NEXT FIRST").

## Layout
- `public/index.html`: page shell and the ordered `<script>` list.
- `public/js/`: classic scripts sharing ONE global scope, loaded in this order:
  `config.js` (constants, starting catalog) → `exercise-rules.js` → `plates.js` → `store.js`
  (state load/migration, save, cloud sync, `$`/`esc`/`toast`) → `progress.js` (history, defaults,
  PR/regression math, `sets()`) → `ui-today.js` → `ui-exercise-form.js` → `ui-session-editor.js` →
  `ui-celebration.js` → `ui-logger.js` → `ui-history-settings.js` → `main.js` (`render()`,
  listeners, startup; must stay last).
- `public/sw.js`: offline service worker (network first, cache fallback; skips `/api/`).
- `public/css/app.css`, `public/manifest.webmanifest`, icons.
- `netlify/functions/sync.mjs` → `netlify/lib/sync-handler.mjs`: GET/POST `/api/sync`.
- `docs/data-model.md`: the stored JSON shape and the PR/regression rules. **Read it before touching data.**
- `tests/`: `node:test` unit tests. `tests/helpers/load-app.mjs` runs the real browser scripts in a
  Node `vm` with a fake DOM/localStorage/fetch/timers. `sync-blobs-integration.test.mjs` runs the sync
  handler against the real `@netlify/blobs` library on its local `BlobsServer` (temp folder, never Netlify).
- `README.md`: user-facing notes and the version history (V3–V14).

## How the app works
- UI = HTML strings: each view function returns a template string, `render()` puts it in `#view`,
  and buttons call globals through inline `onclick="..."`. So app functions must stay global
  (no ES modules, no bundler) unless the user approves a bigger rewrite.
- All user text going into HTML must go through `esc()`.
- Every change mutates `state`, then calls `save()` (localStorage at once, cloud push 1 s after the last change
  or at once when the app is hidden, retry every 3 s while offline, 60 s while the cloud refuses), then `render()`.
  Unsynced changes are flagged in localStorage `pf-liftlog-v2:unsynced`, so a restart uploads them instead of
  pulling the older cloud copy over them.
- `pull()` runs on start, tab focus, reconnect and pull-down; it replaces local `state` with the cloud
  copy whenever there are no unsynced local changes. Whole-document last write wins.
- Screen state is in globals: `page`, `selected`, `adding`, `editingExercise`, `editingSession`, `editingPlates`.

## Working rules
- Ask before deviating from what the user asked for in the current phase.
- **Data safety.** The live Netlify Blobs document holds the user's real workout history. Do not
  change the storage keys (`pf-liftlog-v2`, store `pf-workouts-v2`, key `shared-workout-database`)
  or the meaning of existing fields. New fields must be optional, with old data still loading.
  Any change that needs a migration: describe it and ask first. Never write to the live `/api/sync`
  from tests or scripts. Before a risky change, ask the user to Export JSON from Settings.
- Adding a script: add it to `public/index.html` in the right order, add it to `PRECACHE` in
  `public/sw.js`, and bump `CACHE`. `tests/site.test.mjs` checks this.
- Run `npm test` and `npm run format:check` before calling work done. Add tests for new logic.
- Keep it deployable on Netlify with no build command.
- Git: branch `master` (the user prefers it over `main`), remote `origin` →
  https://github.com/nickweseman/lift_log (PUBLIC repo). Pushing is free (it does not deploy), so commit and
  push finished, tested work. Deploy ONLY when the user says "push and deploy" (see Deploy).
- `lift-log-*.json` are the user's JSON backups, committed by their choice. The notes in them are personal:
  never quote them outside this repo, and never edit them.
- Anyone with the site URL can read and write the data (no auth; see README). Do not add personal
  data to the repo, and do not publish the site URL.

## Environment
- Windows 11. Node.js 26 LTS (installed 2026-12-10 via winget at `C:\Program Files\nodejs`). npm.
- Netlify CLI 27, global (`C:\Users\nickw\AppData\Roaming\npm`). Logged in and linked (`.netlify/state.json`,
  git-ignored) to site `glittery-muffin-2af2b5` (id `0563f728-e14b-4ccb-8b56-430a218a3565`), the live
  site holding the data. Never run `netlify init` or create a site. The account's other site,
  `sunny-macaron-03e256`, is retired (the user confirmed it is unused): ignore it.
- If `node` or `netlify` is not found in an already-open shell, prefix PATH: Git Bash
  `export PATH="/c/Program Files/nodejs:/c/Users/nickw/AppData/Roaming/npm:$PATH"`; PowerShell
  `$env:Path = "C:\Program Files\nodejs;C:\Users\nickw\AppData\Roaming\npm;$env:Path"`.
- `npm install`; `npm test` (node:test, no browser needed); `npm run format` / `npm run format:check` (Prettier).
- Local preview without cloud sync: `python -m http.server 8000 --directory public`, then open
  http://localhost:8000 (`/api/sync` 404s, so the app shows "Offline · saved on this device"; data stays in that
  browser's localStorage). Full local stack with functions would need `npx netlify-cli dev` (not set up).
- Shells: Claude Code runs Git Bash (forward slashes; `&&` works). Windows PowerShell 5.1 has no `&&`; use `;`.
- `.venv/` is a leftover PyCharm interpreter; the project has no Python code.

## Deploy
The Netlify site is linked to the GitHub repo, but **continuous deployment is stopped** (the user's choice,
2026-12-10): pushes to `master` do NOT deploy. Production deploys happen only from the CLI.

When the user says **"push and deploy"**:
1. `npm test` and `npm run format:check` pass, and the work is committed.
2. `git push` (so GitHub matches what goes live).
3. `npm run deploy` (runs the tests again, then `netlify deploy --prod` to `glittery-muffin-2af2b5`).
4. Report the deploy URL and state; ask the user to check the app (Settings → Sync now).
Never run `npm run deploy` otherwise. `npm run deploy:preview` (a draft) only when the user asks for a preview.

Why: the account is on Netlify's CREDIT-BASED Free plan (user confirmed 2026-12-10): 300 credits/month,
15 per production deploy (about 20/month), and running out pauses ALL the user's sites. Bandwidth and
request credits are trivial. Previews, branch deploys, failed deploys and rollbacks are free.
Batch site changes into one deploy. (A `[build] ignore` git-diff rule was tried for Git deploys
and did NOT skip on Netlify. It was removed; the cause, probably a shallow clone, was never confirmed.)

Build: there is no build command. `netlify.toml` sets publish `public`, functions `netlify/functions`,
and `/api/sync` → the `sync` function. Netlify bundles `@netlify/blobs` from `node_modules`.
Blobs belong to the site, so every deploy (production, draft, preview) reads and writes the SAME live data.
Drafts (`https://<id>--glittery-muffin-2af2b5.netlify.app`) are behind Netlify login: anonymous requests
get 401, so the user checks them in their own browser.
Rollback: Netlify → Deploys → pick an older deploy → Publish deploy (free; code only; data unaffected).

## Decided: do not raise again
The user considered and REJECTED these (2026-12-10). Don't propose them or build toward them:
- Fixing two-device overwrites. Sync stays whole-document last write wins.
- A passphrase or any auth. The site stays open to anyone with the URL, as the README says.

## Open items
- History only grows. At about 100 KB/month the 5 MB ceiling is roughly four years away. Settings shows the size
  (flagged from 80%) and a 413 now shows "NOT SYNCED · cloud full"; archiving old history is not built.
