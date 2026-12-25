// Phase 2: FIRST / SECOND / THIRD-or-later order tracking for any exercise.
// e12 = Back row (not order-tracked by default), e6 = Chest press · Hammer Strength (tracked by name).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadApp, stateWith, session, row } from './helpers/load-app.mjs';

function appWith(opts) {
  const app = loadApp();
  app.set('state', stateWith(app, opts));
  app.run('render()');
  return app;
}

/** Fill the Edit exercise form for `id` the way the user would, then submit it. */
function editExercise(app, id, { trackOrder, groups = ['Back'] }) {
  app.run(`openEditExercise('${id}')`);
  app.el('editExName').value = app.run(`ex('${id}').name`);
  app.queries.set(
    'input[name="editGroup"]:checked',
    groups.map((value) => ({ value })),
  );
  app.el('editIncrement').value = '5';
  app.el('editSortOrder').value = '';
  app.el('editTrackOrder').checked = trackOrder;
  app.run('updateExercise({preventDefault(){}})');
}

const backRowHistory = () => [
  session({ id: 's1', date: '2026-12-09', sets: { e12: [row(80, 8)] }, notes: { e12: '1st ab' } }),
  session({
    id: 's2',
    date: '2026-12-08',
    sets: { e12: [row(75, 9)] },
    notes: { e12: '2nd before lat pulldown' },
  }),
  session({
    id: 's3',
    date: '2026-12-07',
    sets: { e12: [row(75, 8)] },
    notes: { e12: 'Last after biceps' },
  }),
  session({ id: 's4', date: '2026-12-06', sets: { e12: [row(70, 8)] } }),
  session({
    id: 's5',
    date: '2026-12-05',
    sets: { e12: [row(70, 8)] },
    notes: { e12: 'Felt strong' },
  }),
  session({
    id: 's6',
    date: '2026-12-04',
    sets: { e12: [row(70, 8)] },
    notes: { e12: 'Lots of rest before 2nd set' },
  }),
  // already has a stored order: must not be changed even though the note says 1st
  session({
    id: 's7',
    date: '2026-12-03',
    sets: { e12: [row(65, 8)] },
    notes: { e12: '1st' },
    orders: { e12: 'second' },
  }),
  // a session without this exercise must not get an order for it
  session({ id: 's8', date: '2026-12-02', sets: { e9: [row(100, 8)] }, notes: { e12: '2nd' } }),
];

test('backfillOrders sets past sessions from notes; no note or no position word = FIRST', () => {
  const app = appWith({ history: backRowHistory() });
  assert.deepEqual(app.json(`backfillOrders('e12')`), { first: 4, second: 1, third: 1 });
  const orders = Object.fromEntries(app.json('state.history').map((h) => [h.id, h.orders.e12]));
  assert.deepEqual(orders, {
    s1: 'first',
    s2: 'second',
    s3: 'third',
    s4: 'first',
    s5: 'first',
    s6: 'first',
    s7: 'second',
    s8: undefined,
  });
});

test('Add exercise form has the Track order checkbox right below Reps R/L', () => {
  const app = appWith();
  app.run('openAdd()');
  const html = app.el('view').innerHTML;
  const rl = html.indexOf('id="newRepsRL"');
  const order = html.indexOf('id="newTrackOrder"');
  assert.ok(rl > 0 && order > rl, 'Track order follows Reps R/L');
  assert.ok(order < html.indexOf('type="submit"'));
  assert.match(html, /<b>Track order<\/b><small>FIRST, SECOND, THIRD \/ AFTER/);
});

test('adding an exercise with Track order on gives it the FIRST / SECOND / THIRD picker', () => {
  const app = appWith({ category: 'Back' });
  app.run('openAdd()');
  app.el('newExerciseName').value = 'Ab wheel';
  app.queries.set('input[name="newGroup"]:checked', [{ value: 'Back' }]);
  app.el('newSortOrder').value = '';
  app.el('newTrackOrder').checked = true;
  app.run('createExercise({preventDefault(){}})');
  const added = app.json('state.exercises').at(-1);
  assert.equal(added.name, 'Ab wheel');
  assert.equal(added.trackOrder, true);
  assert.match(app.el('view').innerHTML, /Exercise order/);
  assert.match(app.el('view').innerHTML, /<strong>SECOND<\/strong>/);
  assert.match(app.el('view').innerHTML, /<strong>THIRD \/ AFTER<\/strong>/);
});

test('adding an exercise with Track order off has no picker', () => {
  const app = appWith({ category: 'Back' });
  app.run('openAdd()');
  app.el('newExerciseName').value = 'Plain curl';
  app.queries.set('input[name="newGroup"]:checked', [{ value: 'Back' }]);
  app.el('newSortOrder').value = '';
  app.el('newTrackOrder').checked = false;
  app.run('createExercise({preventDefault(){}})');
  assert.equal(app.json('state.exercises').at(-1).trackOrder, false);
  assert.doesNotMatch(app.el('view').innerHTML, /Exercise order/);
});

test('Edit exercise shows the checkbox: on for chest presses, off (with help text) otherwise', () => {
  const app = appWith();
  app.run(`openEditExercise('e6')`);
  assert.match(app.el('view').innerHTML, /id="editTrackOrder" checked/);
  assert.doesNotMatch(app.el('view').innerHTML, /sorts past sessions by their notes/);
  app.run(`openEditExercise('e12')`);
  assert.match(app.el('view').innerHTML, /id="editTrackOrder" >/);
  assert.match(app.el('view').innerHTML, /sorts past sessions by their notes/);
});

test('turning Track order on for an existing exercise backfills its history and saves', () => {
  const app = appWith({ history: backRowHistory() });
  editExercise(app, 'e12', { trackOrder: true });
  assert.equal(app.run(`ex('e12').trackOrder`), true);
  assert.equal(app.json('state.history')[0].orders.e12, 'first');
  assert.equal(app.json('state.history')[1].orders.e12, 'second');
  assert.equal(app.json('state.history')[2].orders.e12, 'third');
  assert.match(app.el('toast').innerHTML, /Order on · past: 4 1st, 1 2nd, 1 3rd\+/);
  const saved = JSON.parse(app.storage.get('pf-liftlog-v2'));
  assert.equal(saved.history[0].orders.e12, 'first');
});

test('after turning it on, the logger compares only sessions in the same position', () => {
  const app = appWith({ history: backRowHistory() });
  editExercise(app, 'e12', { trackOrder: true });
  app.run(`openEx('e12')`);
  assert.match(app.el('view').innerHTML, /Exercise order/);
  // untapped default is SECOND, as with the chest presses: the newest SECOND session is s2 (75 lb)
  assert.equal(app.json(`previousBenchmark('e12')`).top, 75);
  app.run(`setOrder('e12', 'first')`);
  assert.equal(app.json(`previousBenchmark('e12')`).top, 80);
  assert.equal(app.run(`sets('e12')[0].weight`), 80);
});

test('saving an already-tracked exercise does not rewrite its history', () => {
  const app = appWith({
    history: [
      session({ id: 'c1', date: '2026-12-01', sets: { e6: [row(90, 6)] }, notes: { e6: '1st' } }),
    ],
  });
  editExercise(app, 'e6', { trackOrder: true, groups: ['Chest & Abs'] });
  assert.equal(app.json('state.history')[0].orders.e6, undefined);
  assert.match(app.el('toast').innerHTML, /Exercise updated/);
});

test('turning Track order off hides the picker and leaves stored orders alone', () => {
  const app = appWith({
    history: [
      session({
        id: 'c1',
        date: '2026-12-01',
        sets: { e6: [row(90, 6)] },
        orders: { e6: 'first' },
      }),
    ],
  });
  editExercise(app, 'e6', { trackOrder: false, groups: ['Chest & Abs'] });
  assert.equal(app.run(`ex('e6').trackOrder`), false);
  app.run(`openEx('e6')`);
  assert.doesNotMatch(app.el('view').innerHTML, /Exercise order/);
  assert.equal(app.json('state.history')[0].orders.e6, 'first');
});

test('finishing a workout stores the position of tracked exercises, even the untapped default', () => {
  const app = appWith({
    category: 'Back',
    sessionSets: { e12: [row(80, 8)], e9: [row(100, 8)], e6: [row(90, 6)] },
    orders: { e6: 'first' },
  });
  app.run(`ex('e12').trackOrder = true; finish()`);
  assert.deepEqual(app.json('state.history')[0].orders, { e6: 'first', e12: 'second' });
});

test('Today screen and session editor show the position for newly tracked exercises', () => {
  const app = appWith({
    sessionSets: { e12: [row(80, 8)] },
    orders: { e12: 'first' },
    history: [
      session({
        id: 'h',
        date: '2026-12-01',
        sets: { e12: [row(80, 8)] },
        orders: { e12: 'third' },
      }),
    ],
  });
  app.run(`ex('e12').trackOrder = true; render()`);
  assert.match(app.el('view').innerHTML, /<div class="tiny">FIRST<\/div>/);
  app.run(`openEditSession('h')`);
  assert.match(app.el('view').innerHTML, /<option value="third" selected>THIRD \/ AFTER/);
});
