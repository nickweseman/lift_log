import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  handleSync,
  dailyBackup,
  STORE_NAME,
  BLOB_KEY,
  MAX_BYTES,
  BACKUP_PREFIX,
  BACKUPS_KEPT,
} from '../lib/sync-handler.mjs';

/** In-memory stand-in for the store interface (Netlify Blobs API; R2 via lib/r2-store.mjs) (string values, like the real one). */
function fakeStore(entries = {}) {
  const data = new Map(Object.entries(entries));
  const calls = [];
  const store = {
    async get(key, opts = {}) {
      calls.push(['get', key]);
      if (!data.has(key)) return null;
      return opts.type === 'json' ? JSON.parse(data.get(key)) : data.get(key);
    },
    async set(key, raw, opts = {}) {
      calls.push(['set', key]);
      if (opts.onlyIfNew && data.has(key)) return { modified: false };
      data.set(key, String(raw));
      return { modified: true };
    },
    async getMetadata(key) {
      return data.has(key) ? { etag: 'x', metadata: {} } : null;
    },
    async list({ prefix = '' } = {}) {
      return {
        blobs: [...data.keys()]
          .filter((k) => k.startsWith(prefix))
          .map((key) => ({ key, etag: 'x' })),
        directories: [],
      };
    },
    async delete(key) {
      calls.push(['delete', key]);
      data.delete(key);
    },
  };
  return { data, calls, store, open: () => store };
}
const req = (method, body) =>
  new Request('https://example.test/api/sync', {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const valid = { exercises: [], history: [], session: { sets: {} } };
const at = (iso) => ({ now: () => new Date(iso) });

test('blob store name and key are unchanged (renaming would orphan the live data)', () => {
  assert.equal(STORE_NAME, 'pf-workouts-v2');
  assert.equal(BLOB_KEY, 'shared-workout-database');
  assert.equal(MAX_BYTES, 5000000);
  assert.equal(BACKUP_PREFIX, 'backups/');
  assert.equal(BACKUPS_KEPT, 30);
});

test('GET returns null when nothing is stored', async () => {
  const s = fakeStore();
  const res = await handleSync(req('GET'), s.open);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await res.json(), { data: null });
});

test('POST stores the state as JSON under the shared key, then GET returns it', async () => {
  const s = fakeStore();
  const post = await handleSync(req('POST', { data: valid }), s.open);
  assert.equal(post.status, 200);
  assert.deepEqual(await post.json(), { ok: true });
  assert.equal(s.data.get(BLOB_KEY), JSON.stringify(valid));
  const get = await handleSync(req('GET'), s.open);
  assert.deepEqual(await get.json(), { data: valid });
});

test('POST rejects data missing exercises, history or session', async () => {
  for (const data of [
    undefined,
    { ...valid, exercises: {} },
    { ...valid, history: null },
    { exercises: [], history: [] },
  ]) {
    const s = fakeStore();
    const res = await handleSync(req('POST', { data }), s.open);
    assert.equal(res.status, 400, JSON.stringify(data));
    assert.equal(s.data.size, 0);
  }
});

test('POST accepts data well over the old 1 MB limit', async () => {
  const s = fakeStore();
  const big = { ...valid, history: [{ notes: 'x'.repeat(2000000) }] };
  const res = await handleSync(req('POST', { data: big }), s.open);
  assert.equal(res.status, 200);
});

test('POST rejects data over 5 MB and stores nothing', async () => {
  const s = fakeStore();
  const huge = { ...valid, history: [{ notes: 'x'.repeat(MAX_BYTES) }] };
  const res = await handleSync(req('POST', { data: huge }), s.open);
  assert.equal(res.status, 413);
  assert.equal(s.data.size, 0);
});

test('other methods get 405', async () => {
  const res = await handleSync(req('DELETE'), fakeStore().open);
  assert.equal(res.status, 405);
});

test('storage failures and bad JSON become 503', async (t) => {
  t.mock.method(console, 'error', () => {});
  const broken = await handleSync(req('GET'), () => {
    throw new Error('no blobs here');
  });
  assert.equal(broken.status, 503);
  const badJson = await handleSync(
    new Request('https://example.test/api/sync', { method: 'POST', body: '{nope' }),
    fakeStore().open,
  );
  assert.equal(badJson.status, 503);
});

test('first save of the day snapshots the PREVIOUS data before overwriting it', async () => {
  const before = JSON.stringify({ ...valid, history: [{ id: 'yesterday' }] });
  const s = fakeStore({ [BLOB_KEY]: before });
  await handleSync(req('POST', { data: valid }), s.open, at('2026-12-11T15:00:00Z'));
  assert.equal(s.data.get('backups/2026-12-11'), before);
  assert.equal(s.data.get(BLOB_KEY), JSON.stringify(valid));
});

test('later saves the same day keep the start-of-day snapshot', async () => {
  const s = fakeStore({ [BLOB_KEY]: JSON.stringify(valid) });
  const first = { ...valid, history: [{ id: 'a' }] };
  const second = { ...valid, history: [{ id: 'b' }] };
  await handleSync(req('POST', { data: first }), s.open, at('2026-12-11T01:00:00Z'));
  await handleSync(req('POST', { data: second }), s.open, at('2026-12-11T23:00:00Z'));
  assert.equal(s.data.get('backups/2026-12-11'), JSON.stringify(valid));
  assert.equal(s.data.get(BLOB_KEY), JSON.stringify(second));
  // and the next UTC day gets its own snapshot of the latest data
  await handleSync(req('POST', { data: valid }), s.open, at('2026-12-12T00:30:00Z'));
  assert.equal(s.data.get('backups/2026-12-12'), JSON.stringify(second));
});

test('no snapshot when the cloud is still empty', async () => {
  const s = fakeStore();
  await handleSync(req('POST', { data: valid }), s.open, at('2026-12-11T12:00:00Z'));
  assert.deepEqual([...s.data.keys()], [BLOB_KEY]);
});

test('only the newest 30 snapshots are kept', async () => {
  const entries = { [BLOB_KEY]: JSON.stringify(valid) };
  for (let d = 1; d <= 31; d++) entries[`backups/2026-10-${String(d).padStart(2, '0')}`] = '{}';
  const s = fakeStore(entries);
  await dailyBackup(s.store, new Date('2026-11-01T12:00:00Z'));
  const kept = [...s.data.keys()].filter((k) => k.startsWith(BACKUP_PREFIX)).sort();
  assert.equal(kept.length, 30);
  assert.equal(kept.at(-1), 'backups/2026-11-01');
  assert.equal(kept[0], 'backups/2026-10-03');
});

test('a failing backup never blocks the save', async (t) => {
  t.mock.method(console, 'error', () => {});
  const s = fakeStore({ [BLOB_KEY]: JSON.stringify(valid) });
  s.store.getMetadata = async () => {
    throw new Error('metadata down');
  };
  const next = { ...valid, history: [{ id: 'new' }] };
  const res = await handleSync(req('POST', { data: next }), s.open, at('2026-12-11T12:00:00Z'));
  assert.equal(res.status, 200);
  assert.equal(s.data.get(BLOB_KEY), JSON.stringify(next));
});
