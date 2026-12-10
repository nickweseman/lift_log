# Planet Fitness Lift Log V3

Deploy by importing this repository into Netlify via GitHub (not basic Netlify Drop). Dependencies are in package.json; Netlify Functions and Blobs provide cloud storage.

## Project layout and development

- `public/`: the website Netlify serves (no build step): `index.html`, `css/app.css`, `js/*.js`, `sw.js`, manifest and icons.
- `netlify/functions/sync.mjs`: the `/api/sync` cloud function (logic in `netlify/lib/sync-handler.mjs`).
- `tests/`: unit tests. `docs/data-model.md`: the saved data format.
- `AGENTS.md`: guide for AI coding agents (`CLAUDE.md` points to it).

```
npm install
npm test              # unit tests (Node's built-in test runner)
npm run format        # Prettier
python -m http.server 8000 --directory public   # local preview (cloud sync shows offline)
```

Netlify settings come from `netlify.toml`: publish directory `public`, functions `netlify/functions`, no build command.

Cloud backups: before the first save of each day (UTC), the server keeps a copy of the previous data under `backups/YYYY-MM-DD` (newest 30). To restore: `netlify blobs:get pf-workouts-v2 backups/<date> -O restore.json`, then Settings → Import JSON. See `docs/data-model.md`.

Deploying: automatic deploys on push are turned off to save Netlify credits (each production deploy costs 15 of the Free plan's 300 a month). Push freely, then deploy with the Netlify CLI (`npm i -g netlify-cli`, `netlify login`, `netlify link`): `npm run deploy` for production, or `npm run deploy:preview` for a private draft URL. Both run the tests first. Every deploy of the site, drafts included, uses the same live workout data.

The app requires no password. All users of this same deployment share **one public, writable data store**. Anyone who knows the website address can potentially see or edit your workout data. Do not put sensitive information in workout notes.

A completed set is saved immediately in the browser and synced to Netlify in the background. Pull down from the top to fetch cloud state. On reconnect / returning to the tab, sync resumes. Simultaneous edits on different devices can overwrite one another (last-write-wins). Export backups regularly.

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
- **NEXT FIRST badge.** For your round-robin first chest exercise: the chest press, incline or decline you did FIRST least recently shows a lime "NEXT FIRST" badge in the list and on its logging screen. Which exercises take part is the **FIRST rotation** checkbox in Add / Edit exercise (on by default for the chest, incline and decline presses; turning it on also turns on Track order). It works per body-part group, so a back rotation can be added later the same way.
- **Time to go up.** When every set last time (at least 3, same position) hit 10+ reps at one weight, the logger says so and starts today one step heavier (5 or 2.5 lb) at 8 reps.
- **Progress chart** on the Log exercise screen: the best weight of each saved session over time, one line per position (FIRST / SECOND / THIRD) for order-tracked exercises. Tap or drag on it to read a session.
- **Assisted exercises.** New "Assisted" checkbox (on by default for names with "assisted"): less weight counts as stronger for the PR badge, PR pop-ups, regression alerts and the go-up cue (which suggests less assistance).
- **Sync errors are clear.** If the cloud refuses a save (for example data over 5 MB), the app says "NOT SYNCED" with a warning on Today instead of "Offline · retrying" forever. Settings shows how much of the 5 MB the data uses.
- **Safer offline, faster on weak Wi-Fi.** A workout logged without signal is no longer lost if the phone closes the app before it uploads: it uploads on the next start. The app opens from its saved copy after 2.5 s on a bad connection instead of hanging. Uploads wait 1 s after your last tap (one upload per burst) and go out at once when you leave the app. History shows 30 sessions at a time.
