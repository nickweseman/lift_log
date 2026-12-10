import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { loadApp, stateWith, session, row } from './helpers/load-app.mjs';

const settle = async () => {
  for (let i = 0; i < 10; i++) await tick();
};
const jsonResponse = (body) => new Response(JSON.stringify(body), { status: 200 });

test("storage keys are unchanged (renaming them would lose every device's data)", () => {
  const app = loadApp();
  assert.equal(app.run('KEY'), 'pf-liftlog-v2');
});

test('a brand-new device starts from the built-in catalog', () => {
  const app = loadApp();
  const s = app.json('state');
  assert.equal(s.exercises.length, 20);
  assert.equal(s.category, null);
  assert.deepEqual(s.history, []);
  assert.deepEqual(Object.keys(s.session).sort(), ['date', 'notes', 'orders', 'sets']);
});

test('v1 local data is migrated when no v2 data exists', () => {
  const old = {
    exercises: [{ id: 'x1', name: 'Old press', group: 'Chest' }],
    history: [session({ id: 'h', date: '2026-01-01', sets: { x1: [row(50, 8)] } })],
  };
  const app = loadApp({ storage: { 'pf-liftlog-v1': JSON.stringify(old) } });
  assert.deepEqual(app.json('state.exercises'), [{ ...old.exercises[0], machine: '' }]);
  assert.equal(app.json('state.history').length, 1);
  assert.deepEqual(app.json('state.session.orders'), {});
});

test('saved body-part choice is dropped when nothing is logged yet, kept otherwise', () => {
  const base = loadApp();
  const idle = stateWith(base, { category: 'Back' });
  assert.equal(
    loadApp({ storage: { 'pf-liftlog-v2': JSON.stringify(idle) } }).json('state.category'),
    null,
  );

  const busy = stateWith(base, { category: 'Back', sessionSets: { e12: [row(80, 8)] } });
  assert.equal(
    loadApp({ storage: { 'pf-liftlog-v2': JSON.stringify(busy) } }).json('state.category'),
    'Back',
  );

  const bogus = stateWith(base, { category: 'Legs', sessionSets: { e12: [row(80, 8)] } });
  assert.equal(
    loadApp({ storage: { 'pf-liftlog-v2': JSON.stringify(bogus) } }).json('state.category'),
    null,
  );
});

test('save() writes localStorage at once and schedules a cloud push', () => {
  const app = loadApp();
  app.run(`state.history.push({id:'z', date:'2026-01-01', sets:{}})`);
  app.timers.length = 0;
  app.run('save()');
  assert.equal(JSON.parse(app.storage.get('pf-liftlog-v2')).history[0].id, 'z');
  assert.equal(app.run('dirty'), true);
  assert.equal(app.timers.at(-1).ms, 1000);
});

test('startup pulls from /api/sync; offline keeps local data', async () => {
  const app = loadApp();
  await settle();
  assert.equal(app.requests[0].url, '/api/sync');
  assert.equal(app.requests[0].method, 'GET');
  assert.equal(app.run('cloudStatus'), 'Offline · saved on this device');
  assert.equal(app.json('state').exercises.length, 20);
});

test('startup replaces local state with the cloud copy', async () => {
  const cloud = stateWith(loadApp(), {
    history: [session({ id: 'cloud', date: '2026-11-01', sets: { e9: [row(100, 8)] } })],
  });
  const app = loadApp({ fetch: async () => jsonResponse({ data: cloud }) });
  await settle();
  assert.equal(app.json('state.history')[0].id, 'cloud');
  assert.equal(JSON.parse(app.storage.get('pf-liftlog-v2')).history[0].id, 'cloud');
  assert.match(app.run('cloudStatus'), /^Synced · /);
});

test('empty cloud is seeded from this device with a POST of the full state', async () => {
  const app = loadApp({
    fetch: async (url, init) =>
      jsonResponse(init.method === 'POST' ? { ok: true } : { data: null }),
  });
  await settle();
  const post = app.requests.find((r) => r.method === 'POST');
  assert.ok(post, 'expected a POST');
  const sent = JSON.parse(post.body).data;
  assert.equal(sent.exercises.length, 20);
  assert.equal(app.run('dirty'), false);
});

test('a failed push stays dirty and retries in 3 seconds', async () => {
  const app = loadApp();
  await settle();
  app.run('setNeedsPull(false)'); // a device that has seen the cloud before
  app.timers.length = 0;
  app.run('save()');
  await app.run('push()');
  assert.equal(app.run('dirty'), true);
  assert.equal(app.run('cloudStatus'), 'Offline · retrying');
  assert.equal(app.timers.at(-1).ms, 3000);
});

test('esc() escapes HTML so names and notes cannot inject markup', () => {
  const app = loadApp();
  assert.equal(app.run(`esc('<b a="1">&\\'')`), '&lt;b a=&quot;1&quot;&gt;&amp;&#39;');
  assert.equal(app.run('esc(null)'), '');
});
