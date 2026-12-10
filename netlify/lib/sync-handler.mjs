// Request handling for /api/sync, kept apart from @netlify/blobs so tests can pass a fake store.
// The whole app database is ONE JSON blob: key BLOB_KEY in Netlify Blobs store STORE_NAME.
// Do not rename either: that would orphan the live data.

export const STORE_NAME = 'pf-workouts-v2';
export const BLOB_KEY = 'shared-workout-database';
// 5 MB: Netlify Functions accept request bodies up to 6 MB, and browsers allow ~5 MB of localStorage.
export const MAX_BYTES = 5000000;
// Daily snapshots of the database, taken before the first save of each UTC day.
export const BACKUP_PREFIX = 'backups/';
export const BACKUPS_KEPT = 30;

/**
 * GET  -> {data: <stored state or null>}
 * POST {data} -> replaces the stored state (last write wins) -> {ok: true}
 * @param {Request} request
 * @param {() => {get: Function, set: Function, getMetadata: Function, list: Function, delete: Function}} openStore
 *   called inside the try, so a storage failure becomes a 503 instead of a crash.
 * @param {{now?: () => Date}} [options] injectable clock for tests.
 */
export async function handleSync(request, openStore, { now = () => new Date() } = {}) {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  if (!['GET', 'POST'].includes(request.method))
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers });
  const key = BLOB_KEY;
  try {
    const store = openStore();
    if (request.method === 'GET') {
      const data = await store.get(key, { type: 'json' });
      return new Response(JSON.stringify({ data: data || null }), { headers });
    }
    const body = await request.json();
    if (
      !body.data ||
      !Array.isArray(body.data.exercises) ||
      !Array.isArray(body.data.history) ||
      !body.data.session
    )
      return new Response(JSON.stringify({ error: 'Invalid data' }), { status: 400, headers });
    const raw = JSON.stringify(body.data);
    if (raw.length > MAX_BYTES)
      return new Response(JSON.stringify({ error: 'Data exceeds 5MB' }), { status: 413, headers });
    await dailyBackup(store, now());
    await store.set(key, raw);
    return new Response(JSON.stringify({ ok: true }), { headers });
  } catch (e) {
    console.error('Netlify sync failure', e);
    return new Response(JSON.stringify({ error: 'Storage unavailable' }), { status: 503, headers });
  }
}

/**
 * Before the first save of a UTC day, copy the current database to backups/YYYY-MM-DD, then
 * delete all but the newest BACKUPS_KEPT snapshots. Costs one metadata check on later saves.
 * Never throws: a backup problem must not block the user's save.
 */
export async function dailyBackup(store, date) {
  try {
    const backupKey = BACKUP_PREFIX + date.toISOString().slice(0, 10);
    if (await store.getMetadata(backupKey)) return;
    const current = await store.get(BLOB_KEY, { type: 'text' });
    if (!current) return;
    // onlyIfNew: if two saves race, the first snapshot of the day wins.
    await store.set(backupKey, current, { onlyIfNew: true });
    const { blobs } = await store.list({ prefix: BACKUP_PREFIX });
    const old = blobs
      .map((b) => b.key)
      .sort()
      .reverse()
      .slice(BACKUPS_KEPT);
    for (const k of old) await store.delete(k);
  } catch (e) {
    console.error('Daily backup failed (save continues)', e);
  }
}
