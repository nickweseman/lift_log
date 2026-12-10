// Request handling for /api/sync, kept apart from @netlify/blobs so tests can pass a fake store.
// The whole app database is ONE JSON blob: key BLOB_KEY in Netlify Blobs store STORE_NAME.
// Do not rename either: that would orphan the live data.

export const STORE_NAME = 'pf-workouts-v2';
export const BLOB_KEY = 'shared-workout-database';
export const MAX_BYTES = 1000000;

/**
 * GET  -> {data: <stored state or null>}
 * POST {data} -> replaces the stored state (last write wins) -> {ok: true}
 * @param {Request} request
 * @param {() => {get: Function, set: Function}} openStore called inside the try, so a
 *   storage failure becomes a 503 instead of a crash.
 */
export async function handleSync(request, openStore) {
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
      return new Response(JSON.stringify({ error: 'Data exceeds 1MB' }), { status: 413, headers });
    await store.set(key, raw);
    return new Response(JSON.stringify({ ok: true }), { headers });
  } catch (e) {
    console.error('Netlify sync failure', e);
    return new Response(JSON.stringify({ error: 'Storage unavailable' }), { status: 503, headers });
  }
}
