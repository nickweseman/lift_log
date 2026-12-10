// Bugs found by the break-it pass: each test reproduces one, then checks the fix.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { loadApp, stateWith, session, row } from './helpers/load-app.mjs';

const KEY = 'pf-liftlog-v2';
const settle = async () => {
  for (let i = 0; i < 10; i++) await tick();
};
const cloudWith = (history) => {
  const app = loadApp();
  return stateWith(app, { history });
};
const saved = session({ id: 'saved', date: '2026-12-01', sets: { e9: [row(100, 8)] } });

test('a change made while a pull is out is kept and uploaded, not replaced by the older answer', async () => {
  const cloud = cloudWith([saved]);
  let answer;
  const posts = [];
  const app = loadApp({
    storage: { [KEY]: JSON.stringify(cloud) },
    fetch: (url, init) => {
      if (init.method === 'POST') {
        posts.push(JSON.parse(init.body).data);
        return Promise.resolve(new Response('{"ok":true}'));
      }
      return new Promise((r) => (answer = () => r(new Response(JSON.stringify({ data: cloud })))));
    },
  });
  await settle(); // startup pull is waiting on the GET
  app.run(`openEx('e9'); toggle('e9', 0)`);
  answer();
  await settle();
  assert.equal(app.run('loggedCount()'), 1, 'the checked set is still there');
  app.flushTimers();
  await settle();
  assert.ok(
    posts.some((d) => d.session.sets.e9?.[0]?.logged),
    'and it was uploaded',
  );
});

test('a blank device that cannot reach the cloud never uploads; once it can, it loads the cloud copy', async () => {
  const cloud = cloudWith([saved]);
  let online = false;
  const posts = [];
  const app = loadApp({
    fetch: async (url, init) => {
      if (!online) throw new TypeError('offline');
      if (init.method === 'POST') posts.push(JSON.parse(init.body).data);
      return new Response(JSON.stringify(init.method === 'POST' ? { ok: true } : { data: cloud }));
    },
  });
  await settle();
  app.run(`setCat('Back')`);
  online = true;
  app.flushTimers();
  await settle();
  assert.equal(posts.length, 0, 'nothing uploaded from the blank device');
  for (const fn of app.listeners['window:online'] || []) fn();
  await settle();
  assert.equal(posts.length, 0);
  assert.deepEqual(
    app.json('state.history').map((h) => h.id),
    ['saved'],
  );
  assert.equal(app.storage.get(KEY + ':needs-pull'), undefined);
  app.run(`setCat('Back')`); // after that first check, changes upload normally
  app.flushTimers();
  await settle();
  assert.equal(posts.length, 1);
  assert.equal(posts[0].history.length, 1);
});

test('a blank device with an empty cloud uploads its data (first-ever start)', async () => {
  const posts = [];
  loadApp({
    fetch: async (url, init) => {
      if (init.method === 'POST') posts.push(1);
      return new Response(JSON.stringify(init.method === 'POST' ? { ok: true } : { data: null }));
    },
  });
  await settle();
  assert.equal(posts.length, 1);
});

test('Reset clears this device only; the next sync loads the cloud copy back', async () => {
  const cloud = cloudWith([saved]);
  const posts = [];
  const app = loadApp({
    storage: { [KEY]: JSON.stringify(cloud) },
    fetch: async (url, init) => {
      if (init.method === 'POST') posts.push(JSON.parse(init.body).data);
      return new Response(JSON.stringify(init.method === 'POST' ? { ok: true } : { data: cloud }));
    },
  });
  await settle();
  app.run(`reset(); setCat('Back')`);
  app.flushTimers();
  await settle();
  assert.equal(posts.length, 0, 'the empty reset state is not uploaded');
  app.run('pull(true)');
  await settle();
  assert.equal(app.json('state.history').length, 1);
});

test('damaged data is never saved: import refuses it, the cloud copy is not loaded, load repairs gaps', async () => {
  const app = loadApp();
  app.set('state', stateWith(app, { history: [saved] }));
  for (const bad of [
    { exercises: [], history: 'x', session: {} },
    { exercises: [{ id: "c');alert(1);//", name: 'x' }], history: [], session: {} },
    {
      exercises: [],
      history: [{ id: "x');alert(1);//", date: '2026-01-01', sets: {} }],
      session: {},
    },
  ]) {
    app.context.f = { text: async () => JSON.stringify(bad) };
    await app.run('importJSON(f)');
    assert.match(app.el('toast').innerHTML, /Invalid backup/);
    assert.deepEqual(
      app.json('state.history').map((h) => h.id),
      ['saved'],
    );
  }
  // A session without sets, notes or orders (older format) imports and works.
  const old = stateWith(app, { history: [saved] });
  old.session = { date: 'x' };
  old.category = 'Bogus';
  delete old.history[0].orders;
  app.context.f = { text: async () => JSON.stringify(old) };
  await app.run('importJSON(f)');
  app.run(`render(); go('history'); openEx('e6'); setOrder('e6', 'first'); deleteExercise('e9')`);
  assert.equal(app.run('state.category'), null);

  const evil = cloudWith([{ ...saved, id: "x');alert(1);//" }]);
  const cloudApp = loadApp({
    storage: { [KEY]: JSON.stringify(cloudWith([saved])) },
    fetch: async () => new Response(JSON.stringify({ data: evil })),
  });
  await settle();
  assert.deepEqual(
    cloudApp.json('state.history').map((h) => h.id),
    ['saved'],
  );
  assert.match(cloudApp.run('cloudStatus'), /damaged/);

  const holes = cloudWith([{ id: 'h', date: '2026-12-01' }]);
  holes.session = { sets: { e9: null } };
  const loaded = loadApp({ storage: { [KEY]: JSON.stringify(holes) } });
  loaded.run(`render(); go('history'); openEx('e9')`);
  assert.doesNotMatch(loaded.el('view').innerHTML, /undefined|NaN/);
});

test('a plate weight in the session editor is escaped', () => {
  const app = loadApp();
  app.set(
    'state',
    stateWith(app, {
      history: [
        session({
          id: 'p',
          date: '2026-12-01',
          sets: { e3: [row('<img src=x onerror=alert(2)>', 8)] },
        }),
      ],
    }),
  );
  app.run(`openEditSession('p')`);
  assert.doesNotMatch(app.el('view').innerHTML, /<img src=x/);
});

test('the "not syncing" warning clears after a successful sync', async () => {
  let status = 400;
  const app = loadApp({
    storage: { [KEY]: JSON.stringify(cloudWith([saved])) },
    fetch: async (url, init) =>
      init.method === 'POST'
        ? new Response('{}', { status })
        : new Response(JSON.stringify({ data: null })),
  });
  await settle();
  assert.equal(app.run('refused'), 400);
  status = 200;
  app.run('pull(true)');
  await settle();
  assert.equal(app.run('refused'), null);
  app.run(`go('today')`);
  assert.doesNotMatch(app.el('view').innerHTML, /Not syncing/);
});

test("the go-up cue and today's rows agree when last weight was off the increment", () => {
  const app = loadApp();
  app.set(
    'state',
    stateWith(app, {
      history: [
        session({
          id: 'a',
          date: '2026-12-01',
          sets: { e9: [row(107.5, 10), row(107.5, 10), row(107.5, 10)] },
        }),
      ],
    }),
  );
  const cue = app.json(`goUpCue('e9')`);
  assert.equal(cue.to, app.json(`sets('e9')`)[0].weight);
  assert.equal(cue.to % 5, 0);
});

test('junk left-side reps become a number', () => {
  const app = loadApp();
  app.set('state', stateWith(app, { sessionSets: { e5: [row(10, 8, { repsL: '10 left' })] } }));
  assert.equal(app.json(`sets('e5')`)[0].repsL, 10);
});

test('splitMachine leaves no empty brackets or doubled commas; phone apostrophes work', () => {
  const app = loadApp();
  const split = (n) => app.json(`splitMachine(${JSON.stringify(n)})`);
  assert.deepEqual(split('Chest press (Hammer Strength)'), {
    name: 'Chest press',
    machine: 'Hammer Strength',
  });
  assert.deepEqual(split('Row, Hammer Strength, wide'), {
    name: 'Row, wide',
    machine: 'Hammer Strength',
  });
  assert.deepEqual(split('Captain’s Chair Knee Raises'), {
    name: 'Knee Raises',
    machine: 'Captains Chair',
  });
});

test('chart gridlines stay few on big ranges', () => {
  const app = loadApp();
  assert.ok(app.json('chartTicks(0, 1000)').length <= 4);
  assert.ok(app.json('chartTicks(0, 5000)').length <= 4);
  assert.deepEqual(app.json('chartTicks(95, 100)'), [95, 97.5, 100]);
});

test('a never-synced device keeps a workout it logged offline: it is added to the cloud copy', async () => {
  const cloud = cloudWith([saved]);
  let online = false;
  const posts = [];
  const app = loadApp({
    fetch: async (url, init) => {
      if (!online) throw new TypeError('offline');
      if (init.method === 'POST') posts.push(JSON.parse(init.body).data);
      return new Response(JSON.stringify(init.method === 'POST' ? { ok: true } : { data: cloud }));
    },
  });
  await settle();
  app.run(`openEx('e9'); toggle('e9', 0); finish(); openEx('e12'); toggle('e12', 0)`);
  // The app is closed and reopened with signal.
  online = true;
  const reopened = loadApp({
    storage: Object.fromEntries(app.storage),
    fetch: async (url, init) => {
      if (init.method === 'POST') posts.push(JSON.parse(init.body).data);
      return new Response(JSON.stringify(init.method === 'POST' ? { ok: true } : { data: cloud }));
    },
  });
  await settle();
  reopened.flushTimers();
  await settle();
  assert.equal(reopened.json('state.history').length, 2, 'cloud session + offline workout');
  assert.ok(reopened.json('state.history').some((h) => h.id === 'saved'));
  assert.equal(reopened.run('loggedCount()'), 1, 'in-progress set kept');
  assert.equal(posts.at(-1).history.length, 2, 'uploaded together');
});

test('junk reps in history never reach the logger as NaN', () => {
  const app = loadApp();
  app.set(
    'state',
    stateWith(app, {
      history: [
        session({
          id: 'h',
          date: '2026-12-01',
          sets: { e5: [row(20, 10, { repsL: '10 left' }), row(20, 'x', { repsL: '' })] },
        }),
      ],
    }),
  );
  app.run(`openEx('e5')`);
  assert.doesNotMatch(app.el('view').innerHTML, /NaN/);
});
