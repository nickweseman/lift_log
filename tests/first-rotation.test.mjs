// Phase 2: FIRST rotation. The chest exercise done FIRST least recently gets a "NEXT FIRST" badge.
// e6 = Chest press · Hammer Strength, e7 = Chest press · Matrix Ultra, e8 = Incline press (Chest & Abs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadApp, stateWith, session, row } from './helpers/load-app.mjs';

function appWith(opts) {
  const app = loadApp();
  app.set('state', stateWith(app, { category: 'Chest & Abs', ...opts }));
  app.run('render()');
  return app;
}
const first = (id, date) =>
  session({ id: id + date, date, sets: { [id]: [row(90, 8)] }, orders: { [id]: 'first' } });
const badged = (app) =>
  [
    ...app
      .el('view')
      .innerHTML.matchAll(
        /openEx\('([^']+)'\)"><div class="grow"><div class="exname">[^]*?<\/div>/g,
      ),
  ]
    .filter((m) => m[0].includes('NEXT FIRST'))
    .map((m) => m[1]);

test('the exercise done FIRST least recently is next', () => {
  const app = appWith({
    history: [first('e6', '2026-12-10'), first('e8', '2026-12-07'), first('e7', '2026-12-02')],
  });
  assert.equal(app.run(`nextFirst('Chest & Abs')`), 'e7');
  assert.deepEqual(badged(app), ['e7']);
});

test('SECOND and THIRD sessions do not count; never done FIRST is next', () => {
  const app = appWith({
    history: [
      first('e6', '2026-12-10'),
      first('e7', '2026-12-07'),
      session({
        id: 's',
        date: '2026-12-11',
        sets: { e8: [row(80, 8)] },
        orders: { e8: 'second' },
      }),
    ],
  });
  assert.equal(app.run(`nextFirst('Chest & Abs')`), 'e8');
});

test('the badge shows on the logger heading too, and moves once the workout is saved', () => {
  const app = appWith({
    history: [first('e6', '2026-12-09'), first('e8', '2026-12-08'), first('e7', '2026-12-07')],
  });
  app.run(`openEx('e7')`);
  assert.match(
    app.el('view').innerHTML,
    /<h2>[^<]*(<span class="machine">[^<]*<\/span>)? <span class="nextfirst">NEXT FIRST<\/span><\/h2>/,
  );
  app.run(
    `setOrder('e7', 'first'); sets('e7').forEach(r => r.logged = true); go('today'); finish()`,
  );
  assert.equal(app.run(`nextFirst('Chest & Abs')`), 'e8');
});

test('only exercises in the rotation take part; turning one off removes it', () => {
  const app = appWith({
    history: [first('e6', '2026-12-10'), first('e8', '2026-12-07'), first('e7', '2026-12-02')],
  });
  app.run(`ex('e7').firstRotation = false; render()`);
  assert.equal(app.run(`nextFirst('Chest & Abs')`), 'e8');
  assert.equal(app.run(`inFirstRotation(ex('e9'))`), false, 'triceps is not in it');
  app.run(`ex('e7').firstRotation = true; ex('e8').trackOrder = false`);
  assert.equal(
    app.run(`nextFirst('Chest & Abs')`),
    'e7',
    'not order-tracked -> not in the rotation',
  );
  app.run(`ex('e7').firstRotation = false`);
  assert.equal(app.run(`nextFirst('Chest & Abs')`), null, 'one member left: no badge');
});

test('Edit exercise: turning FIRST rotation on also turns on Track order', () => {
  const app = appWith({ history: [first('e6', '2026-12-10')] });
  app.run(`openEditExercise('e12')`);
  assert.match(app.el('view').innerHTML, /id="editFirstRotation" >/);
  app.el('editExName').value = app.run(`ex('e12').name`);
  app.el('editMachine').value = '';
  app.queries.set('input[name="editGroup"]:checked', [{ value: 'Chest & Abs' }]);
  app.el('editIncrement').value = '5';
  app.el('editSortOrder').value = '';
  app.el('editTrackOrder').checked = false;
  app.el('editFirstRotation').checked = true;
  app.run('updateExercise({preventDefault(){}})');
  assert.deepEqual(app.json(`[ex('e12').firstRotation, ex('e12').trackOrder]`), [true, true]);
  assert.equal(app.run(`inFirstRotation(ex('e12'))`), true);
  app.run(`openEditExercise('e6')`);
  assert.match(
    app.el('view').innerHTML,
    /id="editFirstRotation" checked/,
    'chest presses start in it',
  );
});

test('Add exercise saves the FIRST rotation choice', () => {
  const app = appWith();
  app.run('openAdd()');
  assert.match(app.el('view').innerHTML, /id="newFirstRotation"/);
  app.el('newExerciseName').value = 'Pec fly';
  app.el('newMachine').value = '';
  app.queries.set('input[name="newGroup"]:checked', [{ value: 'Chest & Abs' }]);
  app.el('newSortOrder').value = '';
  app.el('newFirstRotation').checked = true;
  app.run('createExercise({preventDefault(){}})');
  const added = app.json('state.exercises').at(-1);
  assert.deepEqual([added.firstRotation, added.trackOrder], [true, true]);
});

test('Edit exercise: unticking only Track order turns order tracking and the rotation off', () => {
  const app = appWith({
    history: [first('e6', '2026-12-10'), first('e8', '2026-12-07'), first('e7', '2026-12-02')],
  });
  app.run(`openEditExercise('e7')`);
  assert.match(app.el('view').innerHTML, /id="editFirstRotation" checked/);
  app.el('editExName').value = app.run(`ex('e7').name`);
  app.el('editMachine').value = '';
  app.queries.set('input[name="editGroup"]:checked', [{ value: 'Chest & Abs' }]);
  app.el('editIncrement').value = '5';
  app.el('editSortOrder').value = '';
  app.el('editTrackOrder').checked = false;
  app.el('editFirstRotation').checked = true; // left as it was
  app.run('updateExercise({preventDefault(){}})');
  assert.deepEqual(app.json(`[ex('e7').trackOrder, ex('e7').firstRotation]`), [false, false]);
  assert.equal(app.run(`tracksOrder(ex('e7'))`), false);
  assert.equal(
    app.run(`nextFirst('Chest & Abs')`),
    'e8',
    'rotation is now chest press HS / incline',
  );
  app.run(`openEx('e7')`);
  assert.doesNotMatch(app.el('view').innerHTML, /Exercise order/, 'no FIRST/SECOND/THIRD picker');
});

// NEXT SECOND: of the rotation members other than NEXT FIRST, the one done SECOND least recently.
const second = (id, date) =>
  session({ id: id + date + 's', date, sets: { [id]: [row(80, 8)] }, orders: { [id]: 'second' } });
const badgedSecond = (app) =>
  [
    ...app
      .el('view')
      .innerHTML.matchAll(
        /openEx\('([^']+)'\)"><div class="grow"><div class="exname">[^]*?<\/div>/g,
      ),
  ]
    .filter((m) => m[0].includes('NEXT SECOND'))
    .map((m) => m[1]);

test('NEXT SECOND is the other member done SECOND least recently', () => {
  const app = appWith({
    history: [
      first('e6', '2026-12-10'),
      first('e8', '2026-12-07'),
      first('e7', '2026-12-02'),
      second('e8', '2026-12-10'),
      second('e6', '2026-12-02'),
    ],
  });
  assert.equal(app.run(`nextFirst('Chest & Abs')`), 'e7');
  assert.equal(app.run(`nextSecond('Chest & Abs')`), 'e6', 'e7 is NEXT FIRST, so not NEXT SECOND');
  assert.deepEqual(badged(app), ['e7']);
  assert.deepEqual(badgedSecond(app), ['e6']);
});

test('NEXT SECOND never picks NEXT FIRST, and never done SECOND counts as oldest', () => {
  const app = appWith({
    history: [first('e6', '2026-12-10'), first('e8', '2026-12-07'), second('e6', '2026-12-08')],
  });
  // e7 never done FIRST -> NEXT FIRST; of e6/e8, e8 was never done SECOND.
  assert.equal(app.run(`nextFirst('Chest & Abs')`), 'e7');
  assert.equal(app.run(`nextSecond('Chest & Abs')`), 'e8');
});

test('NEXT SECOND shows on the logger heading, and none with one rotation member', () => {
  const app = appWith({
    history: [first('e6', '2026-12-09'), first('e8', '2026-12-08'), first('e7', '2026-12-07')],
  });
  const id = app.run(`nextSecond('Chest & Abs')`);
  app.run(`openEx('${id}')`);
  assert.match(
    app.el('view').innerHTML,
    /<span class="nextfirst nextsecond">NEXT SECOND<\/span><\/h2>/,
  );
  app.run(`ex('e7').firstRotation = false; ex('e8').firstRotation = false`);
  assert.equal(app.run(`nextSecond('Chest & Abs')`), null);
});
