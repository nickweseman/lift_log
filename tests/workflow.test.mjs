// End-to-end flows through the real UI functions (rendering into the fake DOM).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadApp, stateWith, session, row } from './helpers/load-app.mjs';

function appWith(opts, loadOpts) {
  const app = loadApp(loadOpts);
  app.set('state', stateWith(app, opts));
  app.run('render()');
  return app;
}
const triceps = (rows) => [session({ id: 'h1', date: '2026-11-01', sets: { e9: rows } })];
const overlay = (app) => app.el('celebration').innerHTML;

test('home screen renders the picker, rules and four nav tabs', () => {
  const app = appWith();
  const view = app.el('view').innerHTML;
  assert.match(view, />Choose a body part</);
  assert.match(view, />Choose a body part </);
  assert.doesNotMatch(view, /💪/);
  assert.match(view, /Training rules/);
  assert.equal((app.el('nav').innerHTML.match(/class="nav/g) || []).length, 4);
  assert.equal(app.el('title').textContent, 'Today’s workout');
});

test('choosing a body part lists its exercises, sorted, without archived ones', () => {
  const app = appWith();
  app.run(`ex('e19').sortOrder = 1; ex('e14').archived = true`);
  app.run(`setCat('Back')`);
  const view = app.el('view').innerHTML;
  assert.match(view, /Back row <span class="machine">Hammer Strength<\/span>/);
  assert.doesNotMatch(view, /Hack squat/);
  assert.doesNotMatch(view, /Assisted pull-up · Rest days/);
  // ranked Ab crunch (e19) is listed before unranked Back row (e12)
  assert.ok(view.indexOf('Ab crunch · Matrix circuit') < view.indexOf('Back row'));
});

test('opening an exercise shows its logger', () => {
  const app = appWith();
  app.run(`openEx('e9')`);
  assert.equal(app.el('title').textContent, 'Log exercise');
  assert.match(app.el('view').innerHTML, /Triceps extension/);
  assert.match(app.el('view').innerHTML, /Log working sets/);
});

test('just opening an exercise does not save or upload; the first edit does', () => {
  const app = appWith();
  const before = app.storage.get('pf-liftlog-v2');
  app.timers.length = 0;
  app.run(`openEx('e9'); go('today'); openEx('e3')`);
  assert.equal(app.storage.get('pf-liftlog-v2'), before);
  assert.equal(app.timers.filter((t) => t.ms === 1000).length, 0, 'no cloud push scheduled');
  assert.equal(app.run('dirty'), false);
  app.run(`change('e9', 0, 'reps', 1)`);
  assert.equal(JSON.parse(app.storage.get('pf-liftlog-v2')).session.sets.e9[0].reps, 9);
  assert.equal(app.timers.at(-1).ms, 1000);
});

test('Today screen shows plates for plate-loaded sets and lb for the rest', () => {
  const app = appWith({
    sessionSets: {
      e3: [row(90, 10, { plates: [45, 45] })],
      e9: [row(100, 8)],
    },
  });
  const view = app.el('view').innerHTML;
  assert.match(view, /10 × \[45 \+ 45\] \/ side/);
  assert.match(view, /8 × 100 lb/);
  assert.doesNotMatch(view, /10 × 90 lb/);
});

test('checking a heavier set celebrates a weight PR once', () => {
  const app = appWith({ history: triceps([row(100, 8), row(100, 7)]) });
  app.run(`sets('e9')[0].weight = 105; toggle('e9', 0)`);
  assert.match(overlay(app), /NEW WEIGHT PR!/);
  assert.equal(app.json('state.session.prCelebrated')['e9:all'].weight, 105);
  app.run(`dismissPR(); sets('e9')[1].weight = 105; toggle('e9', 1)`);
  assert.equal(overlay(app), '');
});

test('more reps at the previous top weight celebrates a rep PR', () => {
  const app = appWith({ history: triceps([row(100, 8), row(100, 7)]) });
  app.run(`sets('e9')[0].reps = 9; toggle('e9', 0)`);
  assert.match(overlay(app), /NEW REP PR!/);
  assert.match(overlay(app), /\+1 rep at 100 lb/);
});

test('fewer reps shows the regression alert once, after all comparable sets', () => {
  const app = appWith({ history: triceps([row(100, 8), row(100, 7)]) });
  app.run(`toggle('e9', 0)`);
  assert.equal(overlay(app), '');
  app.run(`sets('e9')[1].reps = 5; toggle('e9', 1)`);
  assert.match(overlay(app), /REPS WENT DOWN/);
  app.run(`dismissPR(); toggle('e9', 1); toggle('e9', 1)`);
  assert.equal(overlay(app), '');
});

test('lower weight on every comparable set shows the weight regression alert', () => {
  const app = appWith({ history: triceps([row(100, 8), row(100, 7)]) });
  app.run(`sets('e9').forEach(r => r.weight = 95); toggle('e9', 0); toggle('e9', 1)`);
  assert.match(overlay(app), /WEIGHT WENT DOWN/);
});

test('no history means no PR or regression overlay', () => {
  const app = appWith();
  app.run(`sets('e9')[0].weight = 500; toggle('e9', 0)`);
  assert.equal(overlay(app), '');
  assert.equal(app.run(`sets('e9')[0].logged`), true);
});

test('finish() needs a logged set', () => {
  const app = appWith();
  app.run('finish()');
  assert.match(app.el('toast').innerHTML, /Log at least one working set first/);
  assert.equal(app.json('state.history').length, 0);
});

test('finish() saves only logged sets to history and starts a clean session', () => {
  const app = appWith({
    category: 'Chest & Abs',
    sessionSets: {
      e9: [row(100, 8), row(100, 6, { logged: false })],
      e18: [row(55, 8, { logged: false })],
    },
    orders: { e6: 'first' },
  });
  app.run(`note('e9', 'felt strong'); finish()`);
  const [saved] = app.json('state.history');
  assert.equal(saved.category, 'Chest & Abs');
  assert.deepEqual(Object.keys(saved.sets), ['e9']);
  assert.equal(saved.sets.e9.length, 1);
  assert.equal(saved.notes.e9, 'felt strong');
  assert.deepEqual(saved.orders, { e6: 'first' });
  assert.equal(app.json('state.category'), null);
  assert.deepEqual(app.json('state.session.sets'), {});
  assert.equal(app.run('page'), 'history');
});

test('add/remove set keeps at least one row', () => {
  const app = appWith();
  app.run(`addSet('e9')`);
  assert.equal(app.run(`sets('e9').length`), 4);
  app.run(`removeSet('e9'); removeSet('e9'); removeSet('e9'); removeSet('e9')`);
  assert.equal(app.run(`sets('e9').length`), 1);
});

test('steppers never go below zero', () => {
  const app = appWith();
  app.run(`change('e9', 0, 'reps', -100)`);
  assert.equal(app.run(`sets('e9')[0].reps`), 0);
});

test('plate picker adjusts plates and the per-side total', () => {
  const app = appWith();
  app.run(`openPlatePicker('e3', 0); plateAdjust(10, 1); plateAdjust(45, -1)`);
  assert.deepEqual(app.json(`sets('e3')[0].plates`), [45, 45, 45, 45, 10]);
  assert.equal(app.run(`sets('e3')[0].weight`), 190);
  app.run('closePlatePicker()');
  assert.equal(app.el('plateModal').innerHTML, '');
});

test('deleting an exercise archives it and keeps its history', () => {
  const app = appWith({ history: triceps([row(100, 8)]), sessionSets: { e9: [row(100, 8)] } });
  app.run(`deleteExercise('e9')`);
  assert.equal(app.run(`ex('e9').archived`), true);
  assert.equal(app.json('state.session.sets').e9, undefined);
  assert.equal(app.json('state.history')[0].sets.e9.length, 1);
});

test('deleteExercise does nothing when the user cancels', () => {
  const app = appWith({}, { confirm: () => false });
  app.run(`deleteExercise('e9')`);
  assert.equal(app.run(`ex('e9').archived`), undefined);
});

test('editing a saved session: sets, date, category, re-sorting', () => {
  const app = appWith({
    history: [
      session({ id: 'new', date: '2026-11-10T12:00:00.000Z', sets: { e9: [row(100, 8)] } }),
      session({
        id: 'old',
        date: '2026-11-01T12:00:00.000Z',
        sets: { e9: [row(90, 8)], e18: [row(55, 10)] },
      }),
    ],
  });
  app.run(`openEditSession('old')`);
  assert.equal(app.el('title').textContent, 'Edit session');
  app.run(
    `changeHistorySet('e9', 0, 'weight', 5); addHistorySet('e9'); removeHistorySet('e18', 0)`,
  );
  app.el('editSessionDate').value = '2026-11-20';
  app.el('editSessionCategory').value = 'Back';
  app.run('saveSessionEdit()');
  const [first, second] = app.json('state.history');
  assert.equal(first.id, 'old');
  assert.equal(first.category, 'Back');
  assert.deepEqual(
    first.sets.e9.map((r) => r.weight),
    [95, 95],
  );
  assert.equal(first.sets.e18, undefined);
  assert.equal(second.id, 'new');
});

test('deleting a saved session removes it', () => {
  const app = appWith({ history: triceps([row(100, 8)]) });
  app.run(`deleteSession('h1')`);
  assert.deepEqual(app.json('state.history'), []);
});

test('history view escapes exercise names', () => {
  const app = appWith({ history: triceps([row(100, 8)]) });
  app.run(`ex('e9').name = '<img src=x>'; go('history')`);
  assert.match(app.el('view').innerHTML, /&lt;img src=x&gt;/);
  assert.doesNotMatch(app.el('view').innerHTML, /<img src=x>/);
});

test('importJSON rejects files that are not a backup', async () => {
  const app = appWith();
  app.context.badFile = { text: async () => '{"exercises": 1}' };
  await app.run('importJSON(badFile)');
  assert.match(app.el('toast').innerHTML, /Invalid backup/);
  assert.equal(app.json('state.exercises').length, 20);
});

test('importJSON replaces state with a valid backup', async () => {
  const app = appWith();
  const backup = stateWith(app, { history: triceps([row(100, 8)]) });
  app.context.goodFile = { text: async () => JSON.stringify(backup) };
  await app.run('importJSON(goodFile)');
  assert.equal(app.json('state.history')[0].id, 'h1');
});
