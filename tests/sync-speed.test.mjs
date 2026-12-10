// Break-and-speed pass: unsynced changes survive a restart, identical pulls don't redraw, uploads are
// coalesced and flushed when the app is hidden, History is paged, and the service worker never waits
// long on a weak connection.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { setImmediate as tick } from 'node:timers/promises';
import { loadApp, stateWith, session, row, PUBLIC } from './helpers/load-app.mjs';

const settle = async () => {
  for (let i = 0; i < 10; i++) await tick();
};
const KEY = 'pf-liftlog-v2';

function twoStates() {
  const base = loadApp();
  const cloud = stateWith(base, {
    history: [session({ id: 'old', date: '2026-12-01', sets: { e9: [row(100, 8)] } })],
  });
  const local = structuredClone(cloud);
  local.history.unshift(
    session({ id: 'offline-workout', date: '2026-12-10', sets: { e9: [row(105, 8)] } }),
  );
  return { cloud, local };
}

test('unsynced changes survive a restart: the next start uploads them instead of pulling over them', async () => {
  const { cloud, local } = twoStates();
  // Session 1: offline. A change is saved locally and the upload fails.
  const first = loadApp({ storage: { [KEY]: JSON.stringify(cloud) } });
  await settle();
  first.set('state', local);
  first.run('save()');
  first.flushTimers();
  await settle();
  assert.equal(first.storage.get(KEY + ':unsynced'), '1');
  // Session 2: the app was closed; it starts again with signal. The cloud still has the old copy.
  const posts = [];
  const second = loadApp({
    storage: Object.fromEntries(first.storage),
    fetch: async (url, init) => {
      if (init.method === 'POST') {
        posts.push(JSON.parse(init.body).data);
        return new Response(JSON.stringify({ ok: true }));
      }
      return new Response(JSON.stringify({ data: posts.at(-1) || cloud }));
    },
  });
  await settle();
  assert.deepEqual(
    second.json('state.history').map((h) => h.id),
    ['offline-workout', 'old'],
  );
  assert.equal(posts.length, 1, 'the offline workout was uploaded');
  assert.equal(posts[0].history[0].id, 'offline-workout');
  assert.equal(second.storage.get(KEY + ':unsynced'), undefined, 'flag cleared after the upload');
});

test('with nothing unsynced, a start still takes the newer cloud copy', async () => {
  const { cloud, local } = twoStates();
  const app = loadApp({
    storage: { [KEY]: JSON.stringify(cloud) },
    fetch: async () => new Response(JSON.stringify({ data: local })),
  });
  await settle();
  assert.equal(app.json('state.history')[0].id, 'offline-workout');
});

test('a pull identical to this device does not redraw (a half-typed form survives a tab switch)', async () => {
  const { cloud } = twoStates();
  const app = loadApp({
    storage: { [KEY]: JSON.stringify(cloud) },
    fetch: async () => new Response(JSON.stringify({ data: cloud })),
  });
  await settle();
  app.run(`openEditExercise('e9')`);
  app.el('view').innerHTML += '<!-- typed -->';
  app.run('pull(true)');
  await settle();
  assert.match(app.el('view').innerHTML, /<!-- typed -->/);
  assert.match(app.run('cloudStatus'), /^Synced/);
});

test('a burst of changes is one upload, and hiding the app uploads at once', async () => {
  const app = loadApp({
    fetch: async () => new Response(JSON.stringify({ ok: true, data: null })),
  });
  await settle();
  app.flushTimers();
  await settle();
  const before = app.requests.filter((r) => r.method === 'POST').length;
  app.run(
    `sets('e9'); change('e9', 0, 'reps', 1); change('e9', 0, 'reps', 1); change('e9', 0, 'reps', 1)`,
  );
  assert.equal(app.timers.filter((t) => t.ms === 1000).length, 1, 'one pending upload');
  app.run('document.hidden = true');
  for (const fn of app.listeners['window:visibilitychange'] || []) fn();
  await settle();
  assert.equal(app.requests.filter((r) => r.method === 'POST').length, before + 1);
  assert.equal(app.run('dirty'), false);
});

test('History shows 30 sessions at a time', () => {
  const app = loadApp();
  const history = Array.from({ length: 75 }, (_, i) =>
    session({
      id: 'h' + i,
      date: new Date(Date.UTC(2026, 11, 1) - i * 864e5).toISOString(),
      sets: { e9: [row(100, 8)] },
    }),
  );
  app.set('state', stateWith(app, { history }));
  app.run(`go('history')`);
  const count = () => (app.el('view').innerHTML.match(/openEditSession\(/g) || []).length;
  assert.equal(count(), 30);
  assert.match(app.el('view').innerHTML, /Show 30 more \(45 older\)/);
  app.run('showMoreHistory(); showMoreHistory()');
  assert.equal(count(), 75);
  assert.doesNotMatch(app.el('view').innerHTML, /Show \d+ more/);
  app.run(`go('today'); go('history')`);
  assert.equal(count(), 30, 'a new visit starts at the newest page');
});

// ---- Service worker ----

function loadWorker({ network, cached }) {
  const handlers = {};
  const timers = [];
  const ctx = {
    self: {
      addEventListener: (type, fn) => (handlers[type] = fn),
      skipWaiting() {},
      clients: { claim() {} },
    },
    caches: {
      open: async () => ({ put: async () => {}, addAll: async () => {} }),
      match: async () => cached,
      keys: async () => [],
    },
    fetch: () => network,
    setTimeout: (fn, ms) => timers.push({ fn, ms }) && timers.length,
    clearTimeout: (n) => timers[n - 1] && (timers[n - 1].fn = () => {}),
    URL,
    Response,
    Promise,
  };
  vm.runInNewContext(readFileSync(path.join(PUBLIC, 'sw.js'), 'utf8'), ctx);
  let responded;
  handlers.fetch({
    request: { method: 'GET', url: 'https://x.test/js/app.js' },
    respondWith: (p) => (responded = p),
  });
  return { responded, timers };
}

test('service worker: a fast network answer wins', async () => {
  const sw = loadWorker({
    network: Promise.resolve(new Response('net')),
    cached: new Response('cache'),
  });
  assert.equal(await (await sw.responded).text(), 'net');
});

test('service worker: after 2.5 s on a hanging network, the cached copy is used', async () => {
  const sw = loadWorker({ network: new Promise(() => {}), cached: new Response('cache') });
  assert.equal(sw.timers[0].ms, 2500);
  sw.timers[0].fn();
  assert.equal(await (await sw.responded).text(), 'cache');
});

test('service worker: offline uses the cache; offline with no cache gives an error response', async () => {
  const off = () => Promise.reject(new TypeError('offline'));
  assert.equal(
    await (await loadWorker({ network: off(), cached: new Response('cache') }).responded).text(),
    'cache',
  );
  const none = await loadWorker({ network: off(), cached: undefined }).responded;
  assert.equal(none.type, 'error');
});

test('service worker: slow network and nothing cached keeps waiting for the network', async () => {
  let answer;
  const sw = loadWorker({ network: new Promise((r) => (answer = r)), cached: undefined });
  sw.timers[0].fn();
  await settle();
  answer(new Response('late'));
  assert.equal(await (await sw.responded).text(), 'late');
});
