# Planet Fitness Lift Log V3

Hosting: Cloudflare Pages (static `public/` plus one Pages Function, `/api/sync`, storing the data in an R2 bucket), served at the custom domain. The site was on Netlify until the 2026-12 migration; see `docs/cloudflare-migration.md`. The Netlify site stays up, untouched, as a fallback until it is retired.

## Project layout and development

- `public/`: the website (no build step): `index.html`, `css/app.css`, `js/*.js`, `sw.js`, manifest and icons.
- `functions/api/sync.js`: the `/api/sync` Cloudflare Pages Function. Logic in `lib/sync-handler.mjs` (shared), R2 adapter `lib/r2-store.mjs`, sync-code check `lib/sync-auth.mjs`.
- `netlify.toml`, `netlify/functions/sync.mjs`: the old Netlify host (kept until it is retired).
- `tests/`: unit tests. `docs/data-model.md`: the saved data format. `docs/cloudflare-migration.md`: hosting settings and the migration runbook.
- `AGENTS.md`: guide for AI coding agents (`CLAUDE.md` points to it).

```
npm install
npm test              # unit tests (Node's built-in test runner)
npm run format        # Prettier
npm run dev:cf        # local Cloudflare stack: site + function + local R2, http://localhost:8788, sync code local-dev-sync-code-123456
python -m http.server 8000 --directory public   # static-only preview (cloud sync shows offline)
```

Cloudflare Pages settings (dashboard): production branch `master`, build command empty, build output directory `public`, root directory `/`; Production bindings: R2 bucket `pf-workouts-v2` as `LIFT_LOG_DATA`, secret `SYNC_TOKEN`.

Deploying: every push to `master` deploys production (Pages Free plan: 500 builds a month). Run `npm test` and `npm run format:check` before pushing.

Cloud backups: before the first save of each day (UTC), the server keeps a copy of the previous data under `backups/YYYY-MM-DD` (newest 30) in the R2 bucket. To restore: Cloudflare dashboard → R2 → `pf-workouts-v2` → `backups/<date>` → Download, then Settings → Import JSON. See `docs/data-model.md`.

Sync code: the cloud requires a shared secret (`Authorization: Bearer <code>`). Each device enters it once in Settings → Sync code; it stays on that device and is not part of Export JSON. There are no accounts: everyone with the code shares one data store. Do not put sensitive information in workout notes.

A completed set is saved immediately in the browser and synced to the cloud in the background. Pull down from the top to fetch cloud state. On reconnect / returning to the tab, sync resumes. Simultaneous edits on different devices can overwrite one another (last-write-wins). Export backups regularly.

For an existing V2 user: local V2 data is reused when upgrading on the same browser/origin. If no cloud data exists it initializes cloud data from local. If cloud data exists it loads cloud data, so export any unsynced V2 data before switching. The old passphrase-keyed cloud records are not automatically migrated; export them in V2 and import in V3.


## V4 changes
- Warm-up rests restored and working set stopping criterion expanded.
- Completed set control is a compact checkbox.
- Add Exercise on the chosen category list: name + multi-group placement, automatic sensible defaults (5 lb increments, 3 sets of 8 reps).
- Animated new-weight personal-record celebration when a checked set beats the highest weight from the previous matching-order saved session. This requires previous completed workout history; imported freeform Notes data is not interpreted as a confirmed PR threshold.
- Existing Netlify Blobs backend and cloud key unchanged for V3 continuity.

## V5 changes
- Weight records remain based on exceeding the preceding matching-order session’s highest weight.
- Rep records are based on summed reps for matching set positions up to the shorter of the previous/current session, only where both sets are at the **previous session’s highest weight**. Logged current sets at lower weights do not count. A positive difference triggers a rep PR, with separate tracking for each newly reached positive milestone.
- The PR overlay remains visible until the user taps “Awesome! Continue”.
- No migration required; same Netlify Blobs key and local storage as V4.

## V6: regression alerts
After all comparable baseline set positions have been checked, a persistent amber alert shows if the highest weight across comparable current sets is lower than the previous session's highest weight, or if total matched-position reps at that previous highest weight fall. Extra sets and lower-weight sets are excluded from rep totals. The alert requires a tap to dismiss and occurs at most once per exercise/order per session. This avoids judging unfinished workouts. PRs remain supported.


## V7 – Exercise and saved-session editing
- Tap **Edit / Delete exercise** within exercise details to rename, edit groups, notes, or increments, or remove from workout choices. Removed exercises are archived so old workout history remains readable.
- Tap **Edit** or **Delete** on saved workouts in History. Edit date, category, exercise order, notes, set weight/reps, add or remove sets, or remove exercises from a saved session.
- Every edit syncs using the existing Netlify Blobs backend. Offline edits remain locally until sync succeeds. Deletions sync to the shared database.
- Editing historical workouts alters future PR/regression calculations because benchmarks read the history directly.
- Back up your data before deleting records; cloud sync is not a recycle bin.

## V8 – Today's workout review and editing
- The Today screen now shows all exercises with completed sets **above** the body-part picker, including their name, working set count, and the exact logged reps and weights.
- Edit opens the existing set logger for that exercise, where any checked set can be adjusted or unchecked. Changes immediately save locally and sync to Netlify Blobs.
- Workouts saved earlier on the same calendar day also display on the Today screen with an Edit session control, using the existing history editor.
- The cloud storage schema and key remain unchanged.


## V9: Start each new workout with no body part selected
After saving a workout, the selected body part resets. On reopening the app, a category from an empty, unstarted workout is cleared; in-progress workouts with completed working sets retain their selection. All records and cloud storage remain compatible with V8.

## V10: plate loaded exercises
Leg press (back on floor) and hack squat now use a per-side plate picker by default. Plate-loaded mode can be enabled for any exercise in Add/Edit exercise. Each logged set stores both the list of plates on one side and their summed per-side weight for historical comparisons. The weight does not include sled weight; keep mode consistent for comparable PRs. Existing numeric history is converted to a suggested plate breakdown for display. Exercise and session editing support the plate picker.


## V11 – Configurable right/left reps
- Add Exercise has **Reps R/L**, off by default. Enable it for unilateral exercises to show separate right and left rep steppers for every working set.
- Edit Exercise also has the toggle, preserving support for the existing cable side-deltoid exercise and historical session data.
- A newly enabled R/L exercise initializes left reps to the corresponding right reps for preexisting in-progress sets.
- Uses the same Netlify cloud storage and backup format; no database migration required.

## V12: Optional exercise sort order

In Add/Edit Exercise, choose a rank from 1 to 10, or leave it blank (default). Ranked exercises sort before unranked ones, ascending by rank; equal ranks retain an arbitrary order. One rank applies across all workout groups an exercise belongs to. Existing exercises remain unranked until edited. Sorting is saved in the existing Netlify data model.

## V13: FIRST / SECOND order tracking for any exercise

Add Exercise and Edit Exercise have a **Track order** checkbox below Reps R/L. When it is on, the exercise works like the chest presses: pick FIRST or SECOND / AFTER while logging, and previous sets, PRs and regression alerts compare only with sessions done in the same position. Chest and incline presses stay on by default.

Turning it on for an exercise that already has history fills in each past session's position from its note: "1st" means FIRST; "2nd", "3rd", "last" and similar mean SECOND / AFTER; no note, or a note without a position, means FIRST. Positions already saved are kept. Fix any session in History → Edit. Saved workouts now always record the position of order-tracked exercises.

## V14: THIRD position, machines, smarter exercise order

- **FIRST, SECOND, THIRD / AFTER.** Order-tracked exercises now have three positions. Existing SECOND / AFTER sessions were sorted by their notes: "3rd", "4th", "last" and similar → THIRD / AFTER; everything else → SECOND. The untapped default is SECOND.
- **Machine is its own field.** Add and Edit exercise have a Machine box (suggestions: Hammer Strength, Matrix Ultra, Matrix Versa, Matrix Magnum, Matrix Aura, Elevate Core, Captains Chair, plus any you've used). It shows as a chip right after the name everywhere. Existing names were split once, e.g. "Shoulder press · Hammer Strength" → Shoulder press + Hammer Strength.
- **Exercise order.** Sort order 1–10 still comes first. Blank or equal sort orders are now listed by most recently used; exercises never used go to the bottom.
- **PR badge.** The green badge on the right of each exercise in the list is now its weight PR: the heaviest weight you've ever logged for it (including sets checked off today, any order position; per side for plate-loaded exercises; "—" if nothing logged yet). It used to show the starting weight stored with the exercise.
- **5 previous sessions** on the Log exercise screen instead of 3.
- **NEXT FIRST badge.** For your round-robin first chest exercise: the chest press, incline or decline you did FIRST least recently shows a lime "NEXT FIRST" badge in the list and on its logging screen. Which exercises take part is the **FIRST rotation** checkbox in Add / Edit exercise (on by default for the chest, incline and decline presses; turning it on also turns on Track order). It works per body-part group, so a back rotation can be added later the same way. A second, outlined **NEXT SECOND** badge marks which of the others to do second: the one you did SECOND least recently.
- **Time to go up.** When every set last time (at least 3, same position) hit 10+ reps at one weight, the logger says so and names the next weight up (5 or 2.5 lb). It is only a message: today's sets still start at last time's weight and reps (changed 2026-12-20; it used to fill in the heavier weight at 8 reps).
- **Progress chart** on the Log exercise screen: the best weight of each saved session over time, one line per position (FIRST / SECOND / THIRD) for order-tracked exercises. Tap or drag on it to read a session.
- **Assisted exercises.** New "Assisted" checkbox (on by default for names with "assisted"): less weight counts as stronger for the PR badge, PR pop-ups, regression alerts and the go-up cue (which suggests less assistance).
- **Sync errors are clear.** If the cloud refuses a save (for example data over 5 MB), the app says "NOT SYNCED" with a warning on Today instead of "Offline · retrying" forever. Settings shows how much of the 5 MB the data uses.
- **Safer offline, faster on weak Wi-Fi.** A workout logged without signal is no longer lost if the phone closes the app before it uploads: it uploads on the next start. The app opens from its saved copy after 2.5 s on a bad connection instead of hanging. Uploads wait 1 s after your last tap (one upload per burst) and go out at once when you leave the app. History shows 30 sessions at a time.

## V15: Cloudflare Pages hosting and a sync code

- **New address.** The app moves from Netlify to Cloudflare Pages at the custom domain. The data moves once with Export JSON (old site) → Import JSON (new site); the steps are in `docs/cloudflare-migration.md`. Reinstall the home-screen app from the new address.
- **Sync code.** The cloud now refuses anyone without the shared code. Enter it once per device in Settings → Sync code. Without it the app works on the device only and says "enter the sync code in Settings".
- Same data format, same daily backups (newest 30), same 5 MB limit. Settings now says "Automatic cloud sync" instead of naming Netlify.
- **Sync code screen.** Once a code is saved, Settings shows "Sync code saved on this device" with only the last 2 characters, the last sync time, and Replace code / Remove code. A new code is checked with the server before it is saved, so a typo never replaces a working code.
- **Updates show up reliably.** The offline cache is renamed automatically whenever the app's files change, so a phone loads the new version instead of an old cached one.

## V16: Overall session notes, Notes screen, and gyms & equipment

- **Overall session notes.** Today has a **Session notes** box for workout-wide notes (energy, sleep, gym, how it felt). Notes save automatically, carry into History when you finish, and can be edited or cleared in **Edit saved session**.
- **Notes tab.** A dedicated **Notes** tab in the bottom bar surfaces all overall session notes newest-first (with body-part filter chips and a 1-tap Edit button) so they are never buried in History.
- **Gyms & equipment.** The second tab inside **Notes** lets you keep notes for each gym location (general notes + per-equipment notes). Choosing equipment uses a dropdown of all your active exercises, machine lines, and previously added custom equipment, with **＋ Add other equipment…** to type any equipment not in the list.

## V17: Visual refresh

- **Cleaner look, same workflow.** Green now marks only actions, your current choice and completed work. Real icons replace the text symbols, and type sizes, spacing and corners are consistent on every screen.
- **Less scrolling.** Exercises and previous sessions are compact lists. The Today banner is gone; the date sits above the title.
- **Logger.** The exercise name and Back button stay at the top while you scroll. The + / − and check-off buttons are bigger, and a completed set is tinted green.
- **History.** The set count moved under the date, and Delete is a trash icon (it still asks first). Settings shows a colored dot beside the sync status.
- **Best for rep-based exercises.** On Today, **Best** shows the most reps in one set (e.g. "15 reps") for exercises set to **Rep-based** in Edit exercise, and for any exercise only ever logged without weight.
- No change to stored data, sync, PR rules or defaults.

## V18: Second polish pass

- **Sets read the same everywhere.** Bodyweight sets show reps alone ("17 · 12 · 12 reps", not "17 × 0 lb"); sets on the same plates share one label ("8, 7, 6 × [45 + 25] / side"); a set never breaks across two lines.
- **History by month.** Sessions sit under month headings, and each date shows its weekday.
- **Training rules.** The warm-up steps are a small table: reps, percent, rest.
- **Forms.** Checkboxes and dropdowns match the app, and each exercise option has its explanation on a second line.
- **Smaller fixes.** Exercise details is a tidy list, Notes has a neutral tab switch, empty screens have an icon, and Save & finish turns green once a set is logged.
- No change to stored data, sync, PR rules or defaults.
