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
    Git-linked deploy worked, with all workouts present. Pushes to `master` now deploy to production.
- Phase 2 (new features): not started; the user will describe it.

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
  Node `vm` with a fake DOM/localStorage/fetch/timers.
- `README.md`: user-facing notes and the version history (V3–V12).

## How the app works
- UI = HTML strings: each view function returns a template string, `render()` puts it in `#view`,
  and buttons call globals through inline `onclick="..."`. So app functions must stay global
  (no ES modules, no bundler) unless the user approves a bigger rewrite.
- All user text going into HTML must go through `esc()`.
- Every change mutates `state`, then calls `save()` (localStorage at once, cloud push 250 ms later,
  retry every 3 s while offline), then `render()`.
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
- Commit and push only when the user asks. Git: branch `master` (the user prefers it over `main`),
  remote `origin` → https://github.com/nickweseman/lift_log (PUBLIC repo).
- `lift-log-*.json` are the user's JSON backups, committed by their choice. The notes in them are personal:
  never quote them outside this repo, and never edit them.
- Anyone with the site URL can read and write the data (no auth; see README). Do not add personal
  data to the repo, and do not publish the site URL.

## Environment
- Windows 11. Node.js 26 LTS (installed 2026-12-10 via winget at `C:\Program Files\nodejs`). npm. No Netlify CLI installed.
- If `node` is not found in an already-open shell, prefix PATH: Git Bash
  `export PATH="/c/Program Files/nodejs:$PATH"`; PowerShell `$env:Path = "C:\Program Files\nodejs;$env:Path"`.
- `npm install`; `npm test` (node:test, no browser needed); `npm run format` / `npm run format:check` (Prettier).
- Local preview without cloud sync: `python -m http.server 8000 --directory public`, then open
  http://localhost:8000 (`/api/sync` 404s, so the app shows "Offline · saved on this device"; data stays in that
  browser's localStorage). Full local stack with functions would need `npx netlify-cli dev` (not set up).
- Shells: Claude Code runs Git Bash (forward slashes; `&&` works). Windows PowerShell 5.1 has no `&&`; use `;`.
- `.venv/` is a leftover PyCharm interpreter; the project has no Python code.

## Deploy
The existing Netlify site is linked to GitHub: a push to `master` deploys to production (push only when the
user asks). There is no build command; `netlify.toml` sets publish `public`, functions `netlify/functions`,
and `/api/sync` → the `sync` function. Netlify runs `npm install` for `@netlify/blobs`. Blobs belong
to the site, so every deploy of this site (production, preview, CLI) reads and writes the SAME live data.
Rollback: Netlify → Deploys → pick an older deploy → Publish deploy (code only; data unaffected).

Quota: the user pushes often. On Netlify's credit-based Free plan, a production deploy costs 15 of
300 monthly credits (about 20 deploys), and running out pauses ALL the user's sites. Previews, branch
deploys, failed deploys and rollbacks are free. Legacy plans count build minutes instead (each build
takes seconds). The user confirmed (2026-12-10) the account is CREDIT-BASED Free. Bandwidth and request
credits are trivial; the limit that bites is about 20 production deploys a month.
`[build] ignore` in `netlify.toml` skips Git deploys unless `public/`, `netlify/`, `netlify.toml`
or package files changed. Keep that path list accurate when adding deployable files outside it.
Group site changes into fewer pushes when possible.

CLI deploys (both run `npm test` first; ask the user before either one):
- `npm run deploy:preview`: draft URL `https://<id>--glittery-muffin-2af2b5.netlify.app`. Drafts are behind
  Netlify login (anonymous requests get 401), so the user checks them in their own browser.
  A draft uses the LIVE data.
- `npm run deploy`: production. Prefer pushing to `master`, so GitHub and the live site stay in sync.

## Open items (found in Phase 1, not changed)
- Unused code: `weightLabel()`, `category()`, the `syncedRevision` variable.
- `todaysLogged()` shows plate-loaded sets as `reps × weight lb`; `savedToday()` and History show plates.
- Opening an exercise calls `sets(id)`, which creates rows and `save()`s during render, so just viewing an exercise causes a cloud push.
- Sync is whole-document last write wins: two devices with unsynced edits overwrite each other.
- The cloud document is capped at 1 MB and history only grows; no size warning in the app.
- README has two "V12" headings (no V11). `manifest.webmanifest` theme color `#101118` vs page meta `#11141a`.
- Netlify CLI 27 is installed globally (`C:\Users\nickw\AppData\Roaming\npm`; in an old shell add it to PATH like Node).
  Logged in and linked (`.netlify/state.json`, git-ignored) to site `glittery-muffin-2af2b5`
  (id `0563f728-e14b-4ccb-8b56-430a218a3565`), the live site holding the data. Never `netlify init` or
  create a site. The account's other site, `sunny-macaron-03e256`, is retired (the user confirmed it is unused): ignore it.
