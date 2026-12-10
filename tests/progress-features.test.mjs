// Phase 2: "time to go up" cue, progress chart, assisted exercises, and refused cloud saves.
// e9 = Triceps extension (5 lb steps), e6 = Chest press (order-tracked), e13 = Assisted pull-up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { loadApp, stateWith, session, row } from './helpers/load-app.mjs';

function appWith(opts, loadOpts) {
  const app = loadApp(loadOpts);
  app.set('state', stateWith(app, opts));
  app.run('render()');
  return app;
}
const settle = async () => {
  for (let i = 0; i < 10; i++) await tick();
};
const triceps = (id, date, sets) => session({ id, date, sets: { e9: sets } });

// ---- Time to go up ----

test('10+ reps on every set (3+) at one weight: today starts one step heavier at 8 reps', () => {
  const app = appWith({
    history: [triceps('h', '2026-12-01', [row(100, 10), row(100, 11), row(100, 10)])],
  });
  assert.deepEqual(app.json(`goUpCue('e9')`), { from: 100, to: 105, reps: 10 });
  assert.deepEqual(app.json(`sets('e9').map(r => [r.weight, r.reps])`), [
    [105, 8],
    [105, 8],
    [105, 8],
  ]);
  app.run(`openEx('e9')`);
  assert.match(
    app.el('view').innerHTML,
    /↑ Time to go up<\/b> 10\+ reps on every set at 100 lb last time\. Today starts at <b>105 lb<\/b>/,
  );
});

test('no cue when a set fell short of 10, weights differed, or fewer than 3 sets', () => {
  for (const sets of [
    [row(100, 10), row(100, 9), row(100, 10)],
    [row(100, 10), row(95, 12), row(100, 10)],
    [row(100, 12), row(100, 12)],
  ]) {
    const app = appWith({ history: [triceps('h', '2026-12-01', sets)] });
    assert.equal(app.run(`goUpCue('e9')`), null, JSON.stringify(sets));
    app.run(`openEx('e9')`);
    assert.doesNotMatch(app.el('view').innerHTML, /class="goup"/);
  }
});

test('the cue uses the 2.5 lb step, both sides for R/L, and the same order position', () => {
  const half = appWith({
    history: [triceps('h', '2026-12-01', [row(80, 10), row(80, 10), row(80, 10)])],
  });
  half.run(`ex('e9').increment = 2.5`);
  assert.equal(half.json(`goUpCue('e9')`).to, 82.5);

  const rl = appWith({
    history: [
      triceps('h', '2026-12-01', [
        row(20, 10, { repsL: 9 }),
        row(20, 10, { repsL: 10 }),
        row(20, 11, { repsL: 10 }),
      ]),
    ],
  });
  rl.run(`ex('e9').repsRL = true`);
  assert.equal(rl.run(`goUpCue('e9')`), null, 'left side only reached 9 once');

  const ordered = appWith({
    history: [
      session({
        id: 'a',
        date: '2026-12-02',
        sets: { e6: [row(90, 10), row(90, 10), row(90, 10)] },
        orders: { e6: 'third' },
      }),
      session({
        id: 'b',
        date: '2026-12-01',
        sets: { e6: [row(100, 8), row(100, 7), row(100, 6)] },
        orders: { e6: 'first' },
      }),
    ],
    orders: { e6: 'first' },
  });
  assert.equal(ordered.run(`goUpCue('e6')`), null, 'FIRST compares with the last FIRST session');
  ordered.run(`setOrder('e6', 'third')`);
  assert.deepEqual(ordered.json(`goUpCue('e6')`), { from: 90, to: 95, reps: 10 });
});

// ---- Assisted ----

test('assisted: less weight is stronger for the PR badge, defaults and the cue', () => {
  const app = appWith({
    category: 'Back',
    history: [
      session({
        id: 'a',
        date: '2026-12-02',
        sets: { e13: [row(40, 10), row(40, 10), row(40, 12)] },
      }),
      session({ id: 'b', date: '2026-12-01', sets: { e13: [row(30, 6), row(50, 8)] } }),
    ],
  });
  assert.equal(app.run(`assisted(ex('e13'))`), true, 'on by name');
  assert.equal(app.run(`bestWeight('e13')`), 30);
  assert.match(
    app.el('view').innerHTML,
    /openEx\('e13'\)[^]*?<span class="pill"[^>]*>30 lb<\/span>/,
  );
  assert.deepEqual(app.json(`goUpCue('e13')`), { from: 40, to: 35, reps: 10 });
  assert.equal(app.json(`sets('e13')`)[0].weight, 35);
  app.run(`openEx('e13')`);
  assert.match(app.el('view').innerHTML, /↓ Less assistance<\/b>/);
});

test('assisted: lighter is a weight PR, heavier is a regression', () => {
  const app = appWith({
    history: [session({ id: 'a', date: '2026-12-01', sets: { e13: [row(40, 8), row(40, 8)] } })],
  });
  app.run(`sets('e13')[0].weight = 35; toggle('e13', 0)`);
  assert.match(app.el('celebration').innerHTML, /NEW WEIGHT PR![^]*35 lb · −5 lb assistance/);
  const worse = appWith({
    history: [session({ id: 'a', date: '2026-12-01', sets: { e13: [row(40, 8), row(40, 8)] } })],
  });
  worse.run(`sets('e13').forEach(r => r.weight = 45); toggle('e13', 0); toggle('e13', 1)`);
  assert.match(worse.el('celebration').innerHTML, /ASSISTANCE WENT UP[^]*Up 5 lb of assistance/);
});

test('a heavier set on a normal exercise is still the PR', () => {
  const app = appWith({ history: [triceps('h', '2026-12-01', [row(100, 8), row(100, 8)])] });
  app.run(`sets('e9')[0].weight = 105; toggle('e9', 0)`);
  assert.match(app.el('celebration').innerHTML, /105 lb · \+5 lb/);
});

test('the Assisted checkbox is in both forms and saves', () => {
  const app = appWith({ category: 'Back' });
  app.run('openAdd()');
  assert.match(app.el('view').innerHTML, /id="newAssisted"/);
  app.run(`openEditExercise('e13')`);
  assert.match(app.el('view').innerHTML, /id="editAssisted" checked/);
  app.el('editExName').value = app.run(`ex('e13').name`);
  app.el('editMachine').value = '';
  app.queries.set('input[name="editGroup"]:checked', [{ value: 'Back' }]);
  app.el('editIncrement').value = '5';
  app.el('editSortOrder').value = '';
  app.el('editAssisted').checked = false;
  app.run('updateExercise({preventDefault(){}})');
  assert.equal(app.run(`assisted(ex('e13'))`), false);
});

// ---- Progress chart ----

test("the chart plots each saved session's best weight, oldest to newest", () => {
  const app = appWith({
    history: [
      triceps('c', '2026-12-03', [row(110, 6), row(105, 9)]),
      triceps('b', '2026-12-02', [row(100, 8), row(100, 9)]),
      triceps('a', '2026-12-01', [row(95, 10)]),
      triceps('x', '2026-11-30', [row(300, 8, { logged: false })]),
    ],
  });
  assert.deepEqual(app.json(`chartSeries('e9').map(p => [p.weight, p.reps, p.order])`), [
    [95, 10, null],
    [100, 9, null],
    [110, 6, null],
  ]);
  app.run(`openEx('e9')`);
  const html = app.el('view').innerHTML;
  assert.match(html, /Progress <span class="tiny">· Best weight per session \(lb\)/);
  assert.equal((html.match(/<circle /g) || []).length, 3);
  assert.doesNotMatch(html, /chartlegend/, 'one series: no legend');
});

test('order-tracked exercises get one colored line per position, with a legend', () => {
  const app = appWith({
    history: [
      session({
        id: 'a',
        date: '2026-12-03',
        sets: { e6: [row(100, 6)] },
        orders: { e6: 'first' },
      }),
      session({
        id: 'b',
        date: '2026-12-02',
        sets: { e6: [row(90, 8)] },
        orders: { e6: 'second' },
      }),
      session({ id: 'c', date: '2026-12-01', sets: { e6: [row(95, 6)] }, orders: { e6: 'first' } }),
    ],
  });
  app.run(`openEx('e6')`);
  const html = app.el('view').innerHTML;
  assert.match(html, /<div class="chartlegend">.*FIRST.*SECOND<\/span><\/div>/);
  assert.doesNotMatch(
    html,
    /THIRD \/ AFTER<\/span><\/div>/,
    'positions with no sessions are left out',
  );
  assert.equal((html.match(/<path d="M[^"]*" stroke="#338ced"/g) || []).length, 1);
  assert.equal((html.match(/stroke="#e76624"/g) || []).length, 1);
});

test('no chart with fewer than 2 sessions; tap readout finds the nearest session', () => {
  const one = appWith({ history: [triceps('a', '2026-12-01', [row(95, 10)])] });
  one.run(`openEx('e9')`);
  assert.doesNotMatch(one.el('view').innerHTML, /class="chart"/);

  const app = appWith({
    history: [triceps('b', '2026-12-11', [row(100, 9)]), triceps('a', '2026-12-01', [row(95, 10)])],
  });
  app.run(`openEx('e9')`);
  assert.equal(app.json(`nearestChartPoint(0)`).weight, 95);
  assert.equal(app.json(`nearestChartPoint(340)`).weight, 100);
  assert.deepEqual(app.json(`chartTicks(95, 100)`), [95, 97.5, 100]);
});

// ---- Refused cloud saves ----

function cloudApp(postStatus) {
  return loadApp({
    fetch: async (url, init) =>
      init.method === 'POST'
        ? new Response(JSON.stringify({ error: 'x' }), { status: postStatus })
        : new Response(JSON.stringify({ data: null })),
  });
}

test('a 413 says the cloud is full, warns on Today, and retries only every minute', async () => {
  const app = cloudApp(413); // startup finds an empty cloud and uploads: refused
  await settle();
  assert.match(app.el('toast').innerHTML, /Cloud is full/);
  app.run(`save()`);
  app.flushTimers();
  await settle();
  assert.equal(app.run('refused'), 413);
  assert.match(app.run('cloudStatus'), /NOT SYNCED · cloud full/);
  app.run(`go('today')`);
  assert.match(app.el('view').innerHTML, /Not syncing to the cloud[^]*over the 5 MB cloud limit/);
  assert.ok(
    app.timers.some((t) => t.ms === 60000),
    'slow retry',
  );
});

test('a network error still says Offline · retrying, with the fast retry', async () => {
  const app = loadApp({
    fetch: async (url, init) => {
      if (init.method === 'POST') throw new TypeError('network');
      return new Response(JSON.stringify({ data: null }));
    },
  });
  await settle();
  app.run(`save()`);
  app.flushTimers();
  await settle();
  assert.equal(app.run('refused'), null);
  assert.equal(app.run('cloudStatus'), 'Offline · retrying');
  app.run(`go('today')`);
  assert.doesNotMatch(app.el('view').innerHTML, /Not syncing/);
});

test('Settings shows the data size against the 5 MB limit', () => {
  const app = appWith();
  app.run(`go('settings')`);
  assert.match(app.el('view').innerHTML, /Data size: [\d,]+ KB of 5,000 KB cloud limit \(\d+%\)/);
  app.run(
    `state.history.push({ id: 'big', date: '2026-01-01', sets: {}, notes: { x: 'a'.repeat(4200000) } }); render()`,
  );
  assert.match(
    app.el('view').innerHTML,
    /class="tiny sizewarn"[^>]*>Data size: [^<]*Getting close/,
  );
});
