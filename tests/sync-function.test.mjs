import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleSync, STORE_NAME, BLOB_KEY, MAX_BYTES } from '../netlify/lib/sync-handler.mjs';

function fakeStore(initial = null) {
  const calls = [];
  let value = initial;
  return {
    calls,
    open: () => ({
      async get(key, opts) {
        calls.push(['get', key, opts]);
        return value;
      },
      async set(key, raw) {
        calls.push(['set', key, raw]);
        value = JSON.parse(raw);
      },
    }),
  };
}
const req = (method, body) =>
  new Request('https://example.test/api/sync', {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const valid = { exercises: [], history: [], session: { sets: {} } };

test('blob store name and key are unchanged (renaming would orphan the live data)', () => {
  assert.equal(STORE_NAME, 'pf-workouts-v2');
  assert.equal(BLOB_KEY, 'shared-workout-database');
  assert.equal(MAX_BYTES, 1000000);
});

test('GET returns null when nothing is stored', async () => {
  const store = fakeStore();
  const res = await handleSync(req('GET'), store.open);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await res.json(), { data: null });
  assert.deepEqual(store.calls, [['get', BLOB_KEY, { type: 'json' }]]);
});

test('POST stores the state as JSON under the shared key, then GET returns it', async () => {
  const store = fakeStore();
  const post = await handleSync(req('POST', { data: valid }), store.open);
  assert.equal(post.status, 200);
  assert.deepEqual(await post.json(), { ok: true });
  assert.deepEqual(store.calls[0], ['set', BLOB_KEY, JSON.stringify(valid)]);
  const get = await handleSync(req('GET'), store.open);
  assert.deepEqual(await get.json(), { data: valid });
});

test('POST rejects data missing exercises, history or session', async () => {
  for (const data of [
    undefined,
    { ...valid, exercises: {} },
    { ...valid, history: null },
    { exercises: [], history: [] },
  ]) {
    const store = fakeStore();
    const res = await handleSync(req('POST', { data }), store.open);
    assert.equal(res.status, 400, JSON.stringify(data));
    assert.equal(store.calls.length, 0);
  }
});

test('POST rejects data over 1 MB', async () => {
  const store = fakeStore();
  const big = { ...valid, history: [{ notes: 'x'.repeat(MAX_BYTES) }] };
  const res = await handleSync(req('POST', { data: big }), store.open);
  assert.equal(res.status, 413);
  assert.equal(store.calls.length, 0);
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
