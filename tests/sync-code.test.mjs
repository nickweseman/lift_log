// The app side of the sync code (Cloudflare host): sent as a Bearer header, entered in Settings,
// kept out of the workout data and Export JSON, and a 401 explained instead of "Offline".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { loadApp } from './helpers/load-app.mjs';

const settle = async () => {
  for (let i = 0; i < 10; i++) await tick();
};
const CODE_KEY = 'pf-liftlog-v2:sync-code';
const auth = (req) => req.headers?.Authorization;

test('with no code saved, requests carry no Authorization header', async () => {
  const app = loadApp({ fetch: async () => new Response(JSON.stringify({ data: null })) });
  await settle();
  assert.ok(app.requests.length > 0);
  for (const r of app.requests) assert.equal(auth(r), undefined);
});

test('a saved code is sent as "Authorization: Bearer <code>" on GET and POST', async () => {
  const app = loadApp({
    storage: { [CODE_KEY]: 'my-code-1234567890' },
    fetch: async () => new Response(JSON.stringify({ data: null })),
  });
  await settle();
  const methods = new Set(app.requests.map((r) => r.method));
  assert.ok(methods.has('GET') && methods.has('POST'), [...methods].join());
  for (const r of app.requests) assert.equal(auth(r), 'Bearer my-code-1234567890');
});

test('a 401 on startup says to enter the sync code, and a blank device uploads nothing', async () => {
  const app = loadApp({
    fetch: async () =>
      new Response(JSON.stringify({ error: 'Sync code required' }), { status: 401 }),
  });
  await settle();
  assert.match(app.run('cloudStatus'), /enter the sync code in Settings/);
  assert.ok(app.requests.every((r) => r.method === 'GET'));
});

test('a 401 on save is shown as a refusal that names the sync code', async () => {
  const app = loadApp({
    storage: { [CODE_KEY]: 'old-wrong-code-123456' },
    fetch: async (url, init) =>
      init.method === 'POST'
        ? new Response('{}', { status: 401 })
        : new Response(JSON.stringify({ data: null })),
  });
  await settle();
  assert.equal(app.run('refused'), 401);
  assert.match(app.run('cloudStatus'), /NOT SYNCED · enter the sync code in Settings/);
  app.run(`go('today')`);
  assert.match(app.el('view').innerHTML, /sync code is missing or wrong/);
});

test('Settings: saving a code stores it in its own key and syncs with it at once', async () => {
  let cloud = null;
  const app = loadApp({
    fetch: async (url, init) => {
      if (init.headers?.Authorization !== 'Bearer new-code-1234567890')
        return new Response('{}', { status: 401 });
      if (init.method === 'POST') cloud = JSON.parse(init.body).data;
      return new Response(JSON.stringify(init.method === 'POST' ? { ok: true } : { data: null }));
    },
  });
  await settle();
  app.run(`go('settings')`);
  assert.match(app.el('view').innerHTML, /id="syncCode"[^>]*type="password"/);
  assert.match(app.el('view').innerHTML, /not set on this device/);
  app.el('syncCode').value = '  new-code-1234567890  ';
  app.run('saveSyncCode()');
  await settle();
  assert.equal(app.storage.get(CODE_KEY), 'new-code-1234567890');
  assert.match(app.run('cloudStatus'), /^Synced/);
  assert.ok(cloud, 'the empty cloud got this device’s data');
  app.run(`go('settings')`);
  assert.match(app.el('view').innerHTML, /set on this device/);
  // The code is never part of the workout data or an export.
  assert.doesNotMatch(JSON.stringify(cloud), /new-code/);
});

test('Settings: saving an empty code removes it', async () => {
  const app = loadApp({ storage: { [CODE_KEY]: 'x-code-1234567890123' } });
  await settle();
  app.run(`go('settings')`);
  app.el('syncCode').value = '';
  app.run('saveSyncCode()');
  assert.equal(app.storage.has(CODE_KEY), false);
});
