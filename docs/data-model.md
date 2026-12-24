# Lift Log data model

The whole app database is **one JSON document** (the `state` object in `public/js/store.js`).
The same document lives in two places:

| Where | Name | Notes |
| --- | --- | --- |
| Browser localStorage | key `pf-liftlog-v2` | Written on every `save()`. Legacy key `pf-liftlog-v1` is read once if v2 is missing. |
| Cloud: Cloudflare R2 | bucket `pf-workouts-v2`, key `shared-workout-database` | Written by `POST /api/sync` (whole document, last write wins, max 5,000,000 chars; was 1,000,000 until 2026-12). Before the 2026-12 move to Cloudflare: Netlify Blobs store `pf-workouts-v2`, same key (that copy stays frozen until the Netlify site is retired). |
| Cloud: Cloudflare R2 | same bucket, keys `backups/YYYY-MM-DD` (UTC day) | Daily snapshot: before the first save of a UTC day, the server copies the current document here. Newest 30 kept. Read-only for the app. |

Size: the document was about 200 KB on 2026-12-10 (56 sessions over 2 months, about 100 KB/month).
The real ceiling is about 5 MB (browser localStorage about 5 MB; the server limit is 5,000,000 chars),
so roughly four years at that rate. Plan archiving or splitting history before then.

Restore a backup: Cloudflare dashboard → R2 → bucket `pf-workouts-v2` → `backups/<date>` → Download
(or `npx wrangler r2 object get pf-workouts-v2/backups/2026-12-11 --remote --file restore.json`), then import
`restore.json` in the app (Settings → Import JSON), which replaces the data and syncs it.

Also in localStorage: `pf-liftlog-v2:sync-code` = the sync code this device sends as
`Authorization: Bearer <code>` (Settings → Sync code; never part of the document or Export JSON).
`pf-liftlog-v2:unsynced` = `'1'` while this device has changes the cloud has not
accepted (absent otherwise). On start, a set flag makes `pull()` upload first instead of replacing local data.
`pf-liftlog-v2:needs-pull` = `'1'` while this device has never completed a cloud check since it started
blank (new phone, cleared site data) or was Reset: nothing is uploaded until then. At that check the cloud
copy is loaded, and `adoptLocal()` adds the device's own sessions/exercises (ids the cloud lacks) and an
in-progress session with logged sets, then uploads. An empty cloud takes the device's data as before.

**Checking incoming data.** `cleanState()` runs on load, cloud pull and import. It repairs missing parts
(`session`, `sets`, `notes`, `orders`, set rows, dates, `category`) and REJECTS data whose ids (exercise,
history, keys of `sets`/`notes`/`orders`) are not `[A-Za-z0-9_-]{1,100}` (ids go into inline onclick
handlers). Rejected cloud data is not loaded ("Cloud copy is damaged"); a rejected import changes nothing.
A pull answer is ignored if this device changed while the request was out.

**Never rename these keys.** Every device and the live cloud copy would lose their data.
Tests in `tests/store.test.mjs` and `tests/sync-function.test.mjs` pin them.
The JSON backup (Settings → Export JSON) is this same document.

## Shape

```js
state = {
  exercises: [Exercise],      // catalog; never shrinks (deletes set archived: true)
  category: 'Chest & Abs' | 'Back' | 'Shoulders & Legs' | 'Other' | null,  // today's body part
  session: Session,           // the workout in progress
  history: [SavedSession],    // finished workouts, NEWEST FIRST
  gyms: [Gym],                // optional: per-gym general & equipment notes
}
```

### Exercise

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | string | `e0`…`e19` for the built-in catalog (`public/js/config.js`), `custom-<uuid>` for added ones. Referenced by sessions and history: never change. |
| `name` | string | Display name, max 85 chars, without the machine (since V14). |
| `machine` | string (optional) | Equipment line, e.g. `Hammer Strength`, `Matrix Ultra`; `''` = none. Shown as a chip after the name. Missing → `migrateState()` splits it out of `name` (`splitMachine()`: Hammer Strength, Matrix Ultra/Versa/Magnum/Aura, Elevate Core, Captains Chair; names starting "Notes" are left alone) and sets it (possibly `''`). Once present it is never re-derived. |
| `group` | string | Legacy single group (`Chest`, `Back`, `Abs`, ...) or first of `groups`. |
| `groups` | string[] (optional) | Body-part categories (`CATS`). If missing, `groups()` infers them from `name`/`group`. |
| `weight` | string | Starting weight for the first session's default sets when there is no history (e.g. `'110'`). Not shown in lists: the list badge is the weight PR (`bestWeight()`: heaviest logged set in history or today, any position; per side if plate-loaded), or the rep PR (`bestReps()`: most reps in one logged set) when `chartMetric` is `'reps'` or no weight was ever logged; `—` if nothing is logged. |
| `notes` | string | Cues shown on the logger. |
| `previous` | string | Text imported from the user's old notes; shown until real history exists. |
| `increment` | 5 \| 2.5 (optional) | Weight stepper size; anything else means 5. |
| `plateLoaded` | boolean (optional) | Per-side plate picker. Missing → on only for `e3` (leg press) and `e4` (hack squat). |
| `repsRL` | boolean (optional) | Separate right/left reps. Missing → on only if the name contains "cable side". |
| `trackOrder` | boolean (optional) | FIRST / SECOND / THIRD-or-later tracking (`tracksOrder()`). Missing → on only if the name contains "chest press" or "incline press". Switching it ON in Edit exercise backfills `orders` on past sessions (see below). |
| `firstRotation` | boolean (optional) | In the FIRST rotation (`inFirstRotation()`): the order-tracked member of a body-part group whose latest saved FIRST session is oldest (never = oldest) gets a NEXT FIRST badge (`nextFirst()`), shown only with 2+ members. Of the other members, the one whose latest saved SECOND session is oldest gets an outlined NEXT SECOND badge (`nextSecond()`). Missing → on for names containing "chest press" or "incline press" (incl. Decline Chest Press). Checking it in a form also sets `trackOrder: true`. |
| `assisted` | boolean (optional) | Assisted machine: LESS weight is stronger (`assisted()`, `bestOf()`, `isStronger()`): the benchmark `top`, weight PRs, weight regressions, the PR badge (0 = unassisted counts), defaults and the go-up cue all flip. Missing → on if the name contains "assisted". |
| `chartMetric` | `'weight'` \| `'reps'` (optional) | What the Progress chart on the logger plots per saved session, and what the list badge ("Best") shows (`chartMetric()`): `'weight'` (default; best weight) or `'reps'` (best single-set reps, for bodyweight / rep-based exercises). |
| `sortOrder` | 1–10 \| null (optional) | Rank in lists (`sortExercises()`): ranked first by rank; blank and tied ranks by most recent saved session with logged sets; never-used last, then by name. |
| `archived` | true (optional) | Deleted from choices; history still shows it. |

### Session (in progress)

```js
session = {
  date: ISOString,                         // when the session object was created
  sets:   { [exerciseId]: [SetRow] },      // created lazily by sets(id) when an exercise is opened
  notes:  { [exerciseId]: string },
  orders: { [exerciseId]: 'first' | 'second' | 'third' },   // order-tracked exercises only; missing = 'second'
  sessionNote: string,                     // optional: overall note for the whole workout
  prCelebrated: {                          // optional; stops repeat PR/regression pop-ups
    [`${exerciseId}:${order or 'all'}`]: { weight: number, reps: number, warning: 'weight'|'reps'|null }
  }
}
```

### SetRow

| Field | Type | Meaning |
| --- | --- | --- |
| `weight` | number | lb. For plate-loaded exercises: **per side**, the sum of `plates`, sled not included. |
| `reps` | number | Reps (the RIGHT side when `repsL` is set). |
| `repsL` | number \| null | Left reps for R/L exercises, else `null`. |
| `plates` | number[] (optional) | Plate-loaded only: plates on one side, heaviest first, from `PLATES` (45, 35, 25, 10, 5, 2.5). |
| `logged` | boolean | Checked off. Only logged rows are saved to history. |

### SavedSession (history entry)

```js
{ id: uuid, date: ISOString, category, sets: { [exerciseId]: [SetRow /* all logged */] }, orders, notes, sessionNote? }
```

### Gym (optional `state.gyms` entry)

```js
{
  id: 'gym-' + uuid,
  name: string,
  notes: string,             // optional general notes about this gym
  equipment: [
    { id: 'eq-' + uuid, name: string, notes: string } // notes optional (may be '')
  ]
}
```

`orders` in a saved session: since Phase 2, `finish()` writes the position of every order-tracked
exercise explicitly, including the untapped default `'second'`. `'third'` means third or later.
**V14 migration** (`migrateState()` in store.js; runs on load, after a cloud pull, on import and for a
fresh catalog; idempotent): before V14 positions were `'first' | 'after'`. Every `'after'` becomes `'third'`
when that session's note reads as third or later (`orderFromNote`), else `'second'`. Saved sessions of
order-tracked exercises with no stored order (old meaning: `'after'`) get one the same way. On load the
converted copy is written to localStorage only (not marked dirty, so a stale device never overwrites the
cloud); after a pull of unconverted cloud data the converted copy is saved and uploaded.
**Backfill:** when the user switches order tracking ON for an exercise in Edit exercise, `backfillOrders(id)`
gives each saved session of it WITHOUT a stored order one from that session's note (`orderFromNote`):
"1st"/"first" → `'first'`; "2nd"/"second" → `'second'`; "3rd", "4th", "third", "last"... → `'third'`; set numbers ("2nd set")
and times ("1 second") are skipped. No note, or no position word → `'first'` (the user's rule). Stored orders
are never overwritten. The user fixes any misread session in History → Edit.

Edited dates are stored as local noon (`YYYY-MM-DDT12:00:00` → ISO).

## Rules that read history

- **Benchmark** = the most recent history entry with logged sets for the exercise (same position,
  FIRST, SECOND or THIRD / AFTER, if the exercise is order-tracked, else any). `top` = its heaviest weight.
- **Weight PR**: a checked set heavier than `top` (and than any PR already celebrated this session).
- **Rep PR**: sum reps over matching set positions where both old and new sets are at `top`;
  positive gain beyond the last celebrated gain. R/L exercises add left reps.
- **Regression alert**: once all comparable positions are checked, if their heaviest weight is
  below `top`, or the rep sum above is negative. Shown at most once per exercise/order per session.

Editing or deleting history changes these benchmarks: they are always read live.

## Go-up cue (`goUpCue()`)

The session today's defaults come from (`defaultsSession()`: newest in the same position, else any) qualifies
when it has 3+ logged sets, all at one weight, each with 10+ reps (both sides for R/L). Then the logger shows
the cue, naming the next weight: one increment heavier (lighter for assisted, not below 0; per side for
plate-loaded). It is a message only: today's default rows keep that session's weight and reps (since
2026-12-20, the user's choice; before, they started at the next weight at 8 reps).

## Cloud refusals

`push()` keeps the HTTP status of a 4xx answer in `refused` (413 = over the 5 MB limit): status line
"NOT SYNCED ...", one toast, a warning card on Today, and a retry every 60 s instead of 3 s. A network
error stays "Offline · retrying". Settings shows the data size (`dataSize()`, the bytes sent) against
`CLOUD_LIMIT`, flagged from 80%.

