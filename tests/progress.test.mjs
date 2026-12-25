import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadApp, stateWith, session, row } from './helpers/load-app.mjs';

// e5 = Cable side deltoids (R/L reps), e6 = Chest press · Hammer Strength (chest order),
// e9 = Triceps extension (default 110 lb), e3 = Leg press (plate loaded), e0 = Shoulder press.
function appWith(opts) {
  const app = loadApp();
  app.set('state', stateWith(app, opts));
  return app;
}

const triceps = (id, date, rows) => session({ id, date, sets: { e9: rows } });

test('recent returns up to 5 sessions with logged sets, newest first as stored', () => {
  const app = appWith({
    history: [
      triceps('h1', '2026-11-04', [row(100, 8)]),
      triceps('h2', '2026-11-03', [row(100, 8, { logged: false })]),
      triceps('h3', '2026-11-02', [row(95, 8)]),
      triceps('h4', '2026-11-01', [row(95, 8)]),
      triceps('h5', '2026-10-31', [row(90, 8)]),
      triceps('h6', '2026-10-30', [row(90, 8)]),
      triceps('h7', '2026-10-29', [row(85, 8)]),
    ],
  });
  assert.deepEqual(app.json(`recent('e9').map(h => h.id)`), ['h1', 'h3', 'h4', 'h5', 'h6']);
});

test('recent filters by order; a missing order counts as SECOND', () => {
  const app = appWith({
    history: [
      session({
        id: 'first',
        date: '2026-11-02',
        sets: { e6: [row(90, 8)] },
        orders: { e6: 'first' },
      }),
      session({ id: 'noorder', date: '2026-11-01', sets: { e6: [row(85, 8)] } }),
    ],
  });
  assert.deepEqual(app.json(`recent('e6','first').map(h => h.id)`), ['first']);
  assert.deepEqual(app.json(`recent('e6','second').map(h => h.id)`), ['noorder']);
});

test('fmt and lastInfo', () => {
  const app = appWith({ history: [triceps('h1', '2026-11-01', [row(100, 8), row(100, 6)])] });
  assert.equal(app.run('fmt({reps: 8, weight: 100})'), '8 × 100');
  assert.equal(app.run('fmt({reps: 12, repsL: 13, weight: 10})'), '12/13 × 10');
  assert.equal(app.run(`lastInfo('e9')`), '8 × 100 · 6 × 100');
  // No history: falls back to the imported notes text, then a placeholder.
  assert.equal(app.run(`lastInfo('e0')`), app.run(`ex('e0').previous || 'No previous sets yet'`));
  assert.equal(app.run(`lastInfo('e19')`), 'No previous sets yet');
});

test('lastDefaults: catalog weight with no history; leg press starts at 225', () => {
  const app = appWith();
  assert.deepEqual(app.json(`lastDefaults('e9')`), { weight: 110, reps: [], repsL: [] });
  assert.equal(app.json(`lastDefaults('e3')`).weight, 225);
});

test('lastDefaults: heaviest previous weight rounded to the increment, previous reps', () => {
  const app = appWith({ history: [triceps('h1', '2026-11-01', [row(82.5, 9), row(80, 7)])] });
  // 82.5 rounds to 85 at the default 5 lb increment
  assert.deepEqual(app.json(`lastDefaults('e9')`), {
    weight: 85,
    reps: [9, 7],
    repsL: [null, null],
  });
  app.run(`ex('e9').increment = 2.5`);
  assert.equal(app.json(`lastDefaults('e9')`).weight, 82.5);
});

test('sets() creates at least 3 unlogged rows from defaults without saving', () => {
  const app = appWith();
  const before = app.storage.get('pf-liftlog-v2');
  const rows = app.json(`sets('e9')`);
  assert.deepEqual(rows, [
    { weight: 110, reps: 8, repsL: null, logged: false },
    { weight: 110, reps: 8, repsL: null, logged: false },
    { weight: 110, reps: 8, repsL: null, logged: false },
  ]);
  assert.equal(app.storage.get('pf-liftlog-v2'), before, 'viewing must not write storage');
});

test('sets() fills left reps for R/L exercises and plates for plate-loaded ones', () => {
  const app = appWith();
  assert.ok(app.json(`sets('e5')`).every((r) => r.repsL === 8));
  const leg = app.json(`sets('e3')`);
  assert.deepEqual(leg[0].plates, [45, 45, 45, 45, 45]);
  assert.equal(leg[0].weight, 225);
});

test('sets() normalises stored rows: string numbers, and drops repsL when R/L is off', () => {
  const app = appWith({
    sessionSets: { e9: [{ weight: '102', reps: 'x', repsL: 4, logged: true }] },
  });
  assert.deepEqual(app.json(`sets('e9')`), [{ weight: 100, reps: 8, repsL: null, logged: true }]);
});

test('previousBenchmark uses the matching chest order, else any order', () => {
  const app = appWith({
    history: [
      session({
        id: 'a',
        date: '2026-11-02',
        sets: { e6: [row(90, 6), row(90, 5)] },
        orders: { e6: 'first' },
      }),
      session({
        id: 'b',
        date: '2026-11-01',
        sets: { e6: [row(85, 8)] },
        orders: { e6: 'second' },
      }),
    ],
    orders: { e6: 'first' },
  });
  assert.equal(app.json(`previousBenchmark('e6')`).top, 90);
  app.run(`state.session.orders.e6 = 'second'`);
  assert.equal(app.json(`previousBenchmark('e6')`).top, 85);
  assert.equal(app.json(`previousBenchmark('e9')`), null);
});

test('repProgress compares only matching positions where both sets use the top weight', () => {
  const app = appWith({
    history: [triceps('h1', '2026-11-01', [row(100, 8), row(100, 6), row(95, 5)])],
    sessionSets: { e9: [row(100, 9), row(100, 6), row(100, 7), row(100, 9)] },
  });
  const p = app.json(`repProgress('e9', previousBenchmark('e9'))`);
  // set 3 skipped (old weight 95 < top); set 4 has no previous partner
  assert.deepEqual(p, { gained: 1, compared: 2, currentReps: 15, previousReps: 14 });
});

test('repProgress gives no credit for lower-weight or unlogged current sets', () => {
  const app = appWith({
    history: [triceps('h1', '2026-11-01', [row(100, 8), row(100, 6)])],
    sessionSets: { e9: [row(95, 12), row(100, 9, { logged: false })] },
  });
  assert.equal(app.json(`repProgress('e9', previousBenchmark('e9'))`).compared, 0);
});

test('repProgress adds left reps on R/L exercises', () => {
  const app = appWith({
    history: [session({ id: 'h', date: '2026-11-01', sets: { e5: [row(10, 12, { repsL: 13 })] } })],
    sessionSets: { e5: [row(10, 12, { repsL: 15 })] },
  });
  const p = app.json(`repProgress('e5', previousBenchmark('e5'))`);
  assert.deepEqual(p, { gained: 2, compared: 1, currentReps: 27, previousReps: 25 });
});

test('regressionProgress waits until every comparable set is logged', () => {
  const app = appWith({
    history: [triceps('h1', '2026-11-01', [row(100, 8), row(100, 7)])],
    sessionSets: { e9: [row(90, 8), row(90, 8, { logged: false })] },
  });
  assert.equal(app.json(`regressionProgress('e9', previousBenchmark('e9'))`), null);
});

test('regressionProgress flags lower top weight, then fewer reps at the old top weight', () => {
  const weightDown = appWith({
    history: [triceps('h1', '2026-11-01', [row(100, 8), row(100, 7)])],
    sessionSets: { e9: [row(95, 8), row(90, 8), row(110, 8)] },
  });
  assert.deepEqual(weightDown.json(`regressionProgress('e9', previousBenchmark('e9'))`), {
    type: 'weight',
    oldWeight: 100,
    newWeight: 95,
    compared: 2,
    assisted: false,
  });

  const repsDown = appWith({
    history: [triceps('h1', '2026-11-01', [row(100, 8), row(100, 7)])],
    sessionSets: { e9: [row(100, 8), row(100, 5)] },
  });
  assert.deepEqual(repsDown.json(`regressionProgress('e9', previousBenchmark('e9'))`), {
    type: 'reps',
    gained: -2,
    compared: 2,
    currentReps: 13,
    previousReps: 15,
    weight: 100,
  });

  const same = appWith({
    history: [triceps('h1', '2026-11-01', [row(100, 8)])],
    sessionSets: { e9: [row(100, 8)] },
  });
  assert.equal(same.json(`regressionProgress('e9', previousBenchmark('e9'))`), null);
});

test('setsHtml: weights per set, reps alone for bodyweight, same plates grouped', () => {
  const app = loadApp();
  const text = (e, rows) =>
    app
      .run(`setsHtml(${JSON.stringify(e)}, ${JSON.stringify(rows)})`)
      .replace(/<\/?span[^>]*>/g, '');
  const plain = { id: 'x', name: 'Row' };
  assert.equal(
    text(plain, [
      { weight: 100, reps: 8 },
      { weight: 90, reps: 7, repsL: 6 },
    ]),
    '8 × 100 lb · 7/6 × 90 lb',
  );
  assert.equal(
    text(plain, [
      { weight: 0, reps: 17 },
      { weight: 0, reps: 12 },
    ]),
    '17 · 12 reps',
  );
  assert.equal(text(plain, [{ weight: 0, reps: 1 }]), '1 rep');
  // One weighted set: every set keeps its weight. Assisted: 0 lb of assistance is a real load.
  assert.equal(
    text(plain, [
      { weight: 0, reps: 9 },
      { weight: 5, reps: 8 },
    ]),
    '9 × 0 lb · 8 × 5 lb',
  );
  assert.equal(text({ ...plain, assisted: true }, [{ weight: 0, reps: 5 }]), '5 × 0 lb');
  assert.equal(
    text({ ...plain, plateLoaded: true }, [
      { weight: 70, plates: [45, 25], reps: 8 },
      { weight: 70, plates: [45, 25], reps: 7 },
      { weight: 45, plates: [45], reps: 10 },
    ]),
    '8, 7 × [45 + 25] / side · 10 × [45] / side',
  );
});
