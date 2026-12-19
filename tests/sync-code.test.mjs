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

// ---- Settings: sync code states ----

const GOOD = 'good-code-1234567890ab';
/** A cloud that accepts only `accepted` (null = accept anything) and records uploads. */
function cloudApp({ storage = {}, accepted = GOOD, offline = false, confirm } = {}) {
  const cloud = { data: null };
  const app = loadApp({
    storage,
    confirm,
    fetch: async (url, init) => {
      if (offline) throw new TypeError('network');
      if (accepted && init.headers?.Authorization !== 'Bearer ' + accepted)
        return new Response('{"error":"Sync code required"}', { status: 401 });
      if (init.method === 'POST') cloud.data = JSON.parse(init.body).data;
      return new Response(JSON.stringify(init.method === 'POST' ? { ok: true } : cloud));
    },
  });
  return { app, cloud };
}
const view = (app) => app.el('view').innerHTML;
async function typeAndSave(app, text) {
  app.el('syncCode').value = text;
  app.run('saveSyncCode()');
  await settle();
}

test('no code saved: the entry field, Save code, and "not set on this device"', async () => {
  const { app } = cloudApp();
  await settle();
  app.run(`go('settings')`);
  assert.match(view(app), /id="syncCode"[^>]*type="password"/);
  assert.match(view(app), /not set on this device/);
  assert.match(view(app), /saveSyncCode\(\)/);
  assert.doesNotMatch(view(app), /Replace code|Remove code|cancelSyncCode/);
});

test('code saved: a saved state with a masked code, last sync time, Replace and Remove; no field', async () => {
  const { app } = cloudApp({ storage: { [CODE_KEY]: GOOD } });
  await settle();
  app.run(`go('settings')`);
  const html = view(app);
  assert.match(html, /Sync code saved on this device/);
  assert.match(html, /••••••ab/);
  assert.match(html, /Last successful sync: /);
  assert.match(html, /replaceSyncCode\(\)/);
  assert.match(html, /removeSyncCode\(\)/);
  assert.doesNotMatch(html, /id="syncCode"/);
  assert.ok(!html.includes(GOOD), 'the full code never appears in the page');
  assert.ok(!html.includes(GOOD.slice(0, -2)), 'only the last 2 characters are shown');
});

test('Save: a good code is checked first, then stored, synced, and confirmed inline', async () => {
  const { app, cloud } = cloudApp();
  await settle();
  app.run(`go('settings')`);
  const before = app.requests.length;
  await typeAndSave(app, '  ' + GOOD + '  ');
  const check = app.requests[before];
  assert.equal(check.method, undefined, 'the check is a plain GET');
  assert.equal(check.headers.Authorization, 'Bearer ' + GOOD);
  assert.equal(app.storage.get(CODE_KEY), GOOD);
  assert.match(app.run('cloudStatus'), /^Synced/);
  assert.match(view(app), /Code accepted · synced /);
  assert.match(view(app), /Sync code saved on this device/);
  assert.doesNotMatch(view(app), /id="syncCode"/);
  assert.ok(cloud.data, 'the empty cloud got this device’s data');
  assert.doesNotMatch(JSON.stringify(cloud.data), /good-code/); // never in the data or an export
});

test('Save: a rejected code is not stored, says so inline, and leaves the typed text to fix', async () => {
  const { app } = cloudApp();
  await settle();
  app.run(`go('settings')`);
  await typeAndSave(app, 'wrong-code-123456789');
  assert.equal(app.storage.has(CODE_KEY), false);
  assert.match(
    app.el('syncCodeMsg').textContent,
    /Server rejected this code.*stray spaces.*Nothing was saved/,
  );
  assert.match(app.el('syncCodeMsg').className, /sizewarn/);
  assert.equal(app.el('syncCode').value, 'wrong-code-123456789');
  assert.equal(app.el('saveCodeBtn').textContent, 'Save code');
  assert.equal(app.el('saveCodeBtn').disabled, false);
});

test('Replace: a wrong new code never overwrites the working saved code', async () => {
  const { app } = cloudApp({ storage: { [CODE_KEY]: GOOD } });
  await settle();
  app.run(`go('settings')`);
  app.run('replaceSyncCode()');
  assert.match(view(app), /id="syncCode"/);
  assert.match(view(app), /cancelSyncCode\(\)/);
  assert.match(view(app), /stays in use until the new one is accepted/);
  await typeAndSave(app, 'typo-code-1234567890');
  assert.equal(app.storage.get(CODE_KEY), GOOD);
  assert.match(app.el('syncCodeMsg').textContent, /Server rejected.*Your saved code is unchanged/);
  app.run('cancelSyncCode()');
  assert.match(view(app), /Sync code saved on this device/);
});

test('Replace: an accepted new code replaces the old one', async () => {
  const NEW = 'brand-new-code-12345XY';
  const { app } = cloudApp({ storage: { [CODE_KEY]: GOOD }, accepted: null });
  await settle();
  app.run(`go('settings')`);
  app.run('replaceSyncCode()');
  await typeAndSave(app, NEW);
  assert.equal(app.storage.get(CODE_KEY), NEW);
  assert.match(view(app), /••••••XY/);
});

test('Save while offline: nothing stored, and the message says the server could not be reached', async () => {
  const { app } = cloudApp({ offline: true });
  await settle();
  app.run(`go('settings')`);
  await typeAndSave(app, GOOD);
  assert.equal(app.storage.has(CODE_KEY), false);
  assert.match(app.el('syncCodeMsg').textContent, /Could not reach the server.*Nothing was saved/);
});

test('Save with an empty field asks for the code and sends nothing', async () => {
  const { app } = cloudApp();
  await settle();
  app.run(`go('settings')`);
  const before = app.requests.length;
  await typeAndSave(app, '   ');
  assert.equal(app.requests.length, before);
  assert.match(app.el('syncCodeMsg').textContent, /Enter the sync code first/);
});

test('Remove code asks first; Cancel keeps it, OK removes it and shows the entry field', async () => {
  let answer = false;
  const { app } = cloudApp({ storage: { [CODE_KEY]: GOOD }, confirm: () => answer });
  await settle();
  app.run(`go('settings')`);
  app.run('removeSyncCode()');
  assert.equal(app.storage.get(CODE_KEY), GOOD);
  answer = true;
  app.run('removeSyncCode()');
  await settle();
  assert.equal(app.storage.has(CODE_KEY), false);
  assert.match(view(app), /Sync code removed from this device/);
  assert.match(view(app), /not set on this device/);
  assert.match(app.run('cloudStatus'), /enter the sync code in Settings/);
});
