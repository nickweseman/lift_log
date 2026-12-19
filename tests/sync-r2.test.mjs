// The Cloudflare Pages Function (functions/api/sync.js) and its R2 adapter (lib/r2-store.mjs), run
// against an in-memory bucket that follows the R2 binding API (get/head/put/list with paging/delete).
// The same handler logic is covered in depth by sync-function.test.mjs; this checks the R2 wiring.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onRequest } from '../functions/api/sync.js';
import { r2Store } from '../lib/r2-store.mjs';
import { BLOB_KEY, BACKUP_PREFIX, BACKUPS_KEPT, dailyBackup } from '../lib/sync-handler.mjs';

/** In-memory R2Bucket: list() pages `pageSize` keys at a time, like R2's 1000-key pages. */
function fakeBucket(entries = {}, pageSize = 1000) {
  const data = new Map(Object.entries(entries));
  const object = (key) => ({
    key,
    etag: 'e-' + key,
    text: async () => data.get(key),
    json: async () => JSON.parse(data.get(key)),
  });
  return {
    data,
    async get(key) {
      return data.has(key) ? object(key) : null;
    },
    async head(key) {
      return data.has(key) ? { key, etag: 'e-' + key } : null;
    },
    async put(key, value) {
      assert.equal(typeof value, 'string');
      data.set(key, value);
      return object(key);
    },
    async list({ prefix = '', cursor } = {}) {
      const keys = [...data.keys()].filter((k) => k.startsWith(prefix)).sort();
      const start = cursor ? Number(cursor) : 0;
      const page = keys.slice(start, start + pageSize);
      const truncated = start + pageSize < keys.length;
      return {
        objects: page.map((k) => ({ key: k, etag: 'e-' + k })),
        truncated,
        cursor: truncated ? String(start + pageSize) : undefined,
      };
    },
    async delete(key) {
      data.delete(key);
    },
  };
}

const valid = { exercises: [{ id: 'a', name: 'Row' }], history: [], session: { sets: {} } };
const TOKEN = 'test-sync-code-0123456789';
const call = (env, method, body, auth = 'Bearer ' + TOKEN) =>
  onRequest({
    env: { SYNC_TOKEN: TOKEN, ...env },
    request: new Request('https://example.test/api/sync', {
      method,
      headers: auth ? { Authorization: auth } : {},
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  });

test('GET on an empty bucket returns {data: null}', async () => {
  const r = await call({ LIFT_LOG_DATA: fakeBucket() }, 'GET');
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { data: null });
  assert.equal(r.headers.get('Cache-Control'), 'no-store');
});

test('POST stores the document under the unchanged key; GET returns it', async () => {
  const bucket = fakeBucket();
  const env = { LIFT_LOG_DATA: bucket };
  const r = await call(env, 'POST', { data: valid });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true });
  assert.deepEqual(JSON.parse(bucket.data.get(BLOB_KEY)), valid);
  assert.deepEqual(await (await call(env, 'GET')).json(), { data: valid });
});

test('invalid and oversized documents are refused and nothing is written', async () => {
  const bucket = fakeBucket();
  const env = { LIFT_LOG_DATA: bucket };
  assert.equal((await call(env, 'POST', { data: { exercises: [] } })).status, 400);
  const big = { ...valid, history: [{ note: 'x'.repeat(5000001) }] };
  assert.equal((await call(env, 'POST', { data: big })).status, 413);
  assert.equal((await call(env, 'DELETE')).status, 405);
  assert.equal(bucket.data.size, 0);
});

test('a deploy without the R2 binding answers 503 (the app keeps data on the device)', async () => {
  const r = await call({}, 'GET');
  assert.equal(r.status, 503);
  assert.equal((await call({}, 'POST', { data: valid })).status, 503);
});

test('the first save of a day snapshots the previous document to backups/YYYY-MM-DD', async () => {
  const old = JSON.stringify({ ...valid, history: [{ id: 'h1' }] });
  const bucket = fakeBucket({ [BLOB_KEY]: old });
  await call({ LIFT_LOG_DATA: bucket }, 'POST', { data: valid });
  const today = BACKUP_PREFIX + new Date().toISOString().slice(0, 10);
  assert.equal(bucket.data.get(today), old);
  // A second save the same day keeps the first snapshot.
  await call({ LIFT_LOG_DATA: bucket }, 'POST', { data: { ...valid, history: [{ id: 'h2' }] } });
  assert.equal(bucket.data.get(today), old);
});

test('old backups beyond the newest 30 are deleted, across several list pages', async () => {
  const entries = { [BLOB_KEY]: JSON.stringify(valid) };
  for (let d = 1; d <= 35; d++)
    entries[BACKUP_PREFIX + `2026-10-${String(d).padStart(2, '0')}`] = '{}';
  const bucket = fakeBucket(entries, 4); // force paging
  await dailyBackup(r2Store(bucket), new Date('2026-12-19T12:00:00Z'));
  const backups = [...bucket.data.keys()].filter((k) => k.startsWith(BACKUP_PREFIX)).sort();
  assert.equal(backups.length, BACKUPS_KEPT);
  assert.equal(backups.at(-1), BACKUP_PREFIX + '2026-12-19');
  assert.equal(backups[0], BACKUP_PREFIX + '2026-10-07');
});

test('r2Store: onlyIfNew leaves an existing key alone; get honours type', async () => {
  const bucket = fakeBucket({ k: '{"a":1}' });
  const store = r2Store(bucket);
  assert.deepEqual(await store.set('k', '{"a":2}', { onlyIfNew: true }), { modified: false });
  assert.equal(bucket.data.get('k'), '{"a":1}');
  assert.deepEqual(await store.get('k', { type: 'json' }), { a: 1 });
  assert.equal(await store.get('k', { type: 'text' }), '{"a":1}');
  assert.equal(await store.get('missing'), null);
  assert.equal(await store.getMetadata('missing'), null);
  assert.ok(await store.getMetadata('k'));
});

test('sync code: a missing or wrong code is refused (401) for reads and writes; nothing is written', async () => {
  const bucket = fakeBucket({ [BLOB_KEY]: JSON.stringify(valid) });
  const env = { LIFT_LOG_DATA: bucket };
  for (const auth of [null, 'Bearer wrong-code-0123456789', 'Basic ' + TOKEN, TOKEN, 'Bearer ']) {
    const get = await call(env, 'GET', undefined, auth);
    assert.equal(get.status, 401, String(auth));
    assert.equal(get.headers.get('WWW-Authenticate'), 'Bearer');
    assert.deepEqual(await get.json(), { error: 'Sync code required' });
    const post = await call(env, 'POST', { data: { ...valid, history: [{ id: 'x' }] } }, auth);
    assert.equal(post.status, 401, String(auth));
  }
  assert.deepEqual(JSON.parse(bucket.data.get(BLOB_KEY)), valid);
  assert.equal(bucket.data.size, 1);
});

test('sync code: the right code works with any spacing/case of "Bearer"', async () => {
  const env = { LIFT_LOG_DATA: fakeBucket({ [BLOB_KEY]: JSON.stringify(valid) }) };
  for (const auth of ['Bearer ' + TOKEN, 'bearer  ' + TOKEN + ' '])
    assert.equal((await call(env, 'GET', undefined, auth)).status, 200, auth);
});

test('sync code: with no SYNC_TOKEN (or a short one) configured, everything is refused (503)', async () => {
  for (const SYNC_TOKEN of [undefined, '', 'short']) {
    const bucket = fakeBucket({ [BLOB_KEY]: JSON.stringify(valid) });
    const r = await onRequest({
      env: { LIFT_LOG_DATA: bucket, SYNC_TOKEN },
      request: new Request('https://example.test/api/sync', {
        headers: { Authorization: 'Bearer ' + (SYNC_TOKEN || '') },
      }),
    });
    assert.equal(r.status, 503);
    assert.deepEqual(await r.json(), { error: 'Sync code is not configured on the server' });
  }
});
