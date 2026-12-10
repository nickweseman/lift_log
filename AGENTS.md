# AGENTS.md

Lift Log: a phone-first workout tracker (PWA) for the user's Planet Fitness strength sessions.
Static site in `public/` plus one Netlify Function (`/api/sync`) that stores the whole app
database as one JSON blob in Netlify Blobs. No framework, no build step, no login.

The work goes in phases; do one phase at a time and stop for the user's check.

## Status
Everything below is DEPLOYED: the last production deploy (2026-12-10) is commit 922591d, and GitHub `master`
matches it. Details of each change: README version history (V11-V14) and docs/data-model.md.

- Phase 1 (cleanup, agent docs, unit tests; no behavior or data changes): done.
  - The single 52 KB `index.html` was split into `public/index.html`, `public/css/app.css` and `public/js/*.js`
    (verified equivalent: same JS syntax tree, same minified CSS, identical render in headless Edge).
  - Site files live in `public/` (`netlify.toml` publishes it); the sync logic is in `netlify/lib/sync-handler.mjs`.
  - The EXISTING Netlify site is linked to the GitHub repo, but continuous deployment is STOPPED (see Deploy).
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
    the member done FIRST least recently (`nextFirst()`).
  - "Time to go up" cue: 3+ sets all at 10+ reps at one weight, so today starts one step heavier at 8 reps (`goUpCue()`).
  - Progress chart on the logger (`public/js/ui-chart.js`; colors validated for the dark card surface).
  - `assisted` flag (default by name "assisted"): less weight counts as stronger everywhere.
  - Sync: unsynced flag kept across restarts (`pf-liftlog-v2:unsynced`); a blank or Reset device uploads nothing until
    it has seen the cloud (`pf-liftlog-v2:needs-pull`, then `adoptLocal()`); `cleanState()` validates all incoming data
    and rejects unsafe ids; a refused save shows "NOT SYNCED" (Settings also shows the data size); a pull answer
    that raced a local edit is ignored; uploads are coalesced (1 s) and sent at once on hide.
  - Speed: History paged by 30; the service worker uses the cache after 2.5 s on a weak network (cache
    `pf-lift-log-v13-static`).
  - An adversarial review (2026-12-10) found data-loss, crash and XSS bugs; all were fixed with tests
    (`tests/break-it.test.mjs`, `tests/sync-speed.test.mjs`). Known, not fixed: right after a deploy, a weak
    connection can load some files new and some cached, until the next open.

### Waiting on the user (as of 2026-12-10)
- Done by the user: checked the deploy on the phone; set the machines of the two Knee Raises and Intermediate Scrunches.
- "Chest press · Matrix Ultra" is NOT in the round robin (only used when the main machine is unavailable): the user
  turns off Track order AND FIRST rotation on it in the app (both boxes, until the fix below is deployed).
- Not deployed yet: in Edit exercise, unticking Track order now also takes the exercise out of the FIRST rotation
  (before, a still-ticked rotation box turned tracking back on).
- Choices made without an answer, so change them if the user says so: newly tracked exercises default to SECOND (like the
  chest presses), and the go-up cue resets reps to 8.
- Next Phase 2 ideas offered but not chosen: warm-up sets worked out from the working weight, and a rest timer.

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
Batch site changes into one deploy. Used so far in December 2026: 5 production deploys, about 75 of the 300 credits. (A `[build] ignore` git-diff rule was tried for Git deploys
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
