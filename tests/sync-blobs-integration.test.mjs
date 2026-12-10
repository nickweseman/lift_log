// The sync handler against the REAL @netlify/blobs library, served by its local BlobsServer from a
// temporary folder. Checks that our use of get/set(onlyIfNew)/getMetadata/list/delete matches the
// actual API. Never touches Netlify (no network beyond localhost).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BlobsServer } from '@netlify/blobs/server';
import { getStore } from '@netlify/blobs';
import { handleSync, STORE_NAME, BLOB_KEY } from '../netlify/lib/sync-handler.mjs';

const token = 'test-token';
let server, dir, open;

before(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'lift-log-blobs-'));
  server = new BlobsServer({ directory: dir, token });
  const { port } = await server.start();
  const url = `http://localhost:${port}`;
  open = () =>
    getStore({
      name: STORE_NAME,
      siteID: 'local-test-site',
      token,
      edgeURL: url,
      uncachedEdgeURL: url,
      consistency: 'strong',
    });
});

after(async () => {
  await server?.stop();
  rmSync(dir, { recursive: true, force: true });
});

const post = (data, iso) =>
  handleSync(
    new Request('https://example.test/api/sync', {
      method: 'POST',
      body: JSON.stringify({ data }),
    }),
    open,
    { now: () => new Date(iso) },
  );
const doc = (tag) => ({ exercises: [], history: [{ id: tag }], session: { sets: {} } });

test('real Blobs: save, daily snapshot of the previous state, and GET', async () => {
  assert.equal((await post(doc('day0'), '2026-12-10T12:00:00Z')).status, 200);
  assert.equal((await post(doc('day1-a'), '2026-12-11T09:00:00Z')).status, 200);
  assert.equal((await post(doc('day1-b'), '2026-12-11T20:00:00Z')).status, 200);

  const store = open();
  assert.deepEqual(await store.get(BLOB_KEY, { type: 'json' }), doc('day1-b'));
  // the first save of 12-10 found an empty cloud: no snapshot; 12-11 snapshots the day0 state
  assert.equal(await store.getMetadata('backups/2026-12-10'), null);
  assert.deepEqual(await store.get('backups/2026-12-11', { type: 'json' }), doc('day0'));

  const res = await handleSync(new Request('https://example.test/api/sync'), open);
  assert.deepEqual(await res.json(), { data: doc('day1-b') });
});

test('real Blobs: pruning keeps the newest 30 snapshots', async () => {
  const store = open();
  for (let d = 1; d <= 31; d++)
    await store.set(`backups/2026-10-${String(d).padStart(2, '0')}`, '{}');
  assert.equal((await post(doc('later'), '2026-12-12T08:00:00Z')).status, 200);
  const { blobs } = await store.list({ prefix: 'backups/' });
  const keys = blobs.map((b) => b.key).sort();
  assert.equal(keys.length, 30);
  assert.equal(keys.at(-1), 'backups/2026-12-12');
  assert.ok(!keys.includes('backups/2026-10-01'));
});
