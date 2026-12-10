// V14: THIRD position, machine as its own field, and list sorting by most recent use.
// e6 = Chest press · Hammer Strength (order-tracked by name), e9 = Triceps extension (not tracked),
// e12 = Back row · Hammer Strength, e13/e14 = Assisted pull-ups, e15 = Back extension (all Back).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { loadApp, stateWith, session, row } from './helpers/load-app.mjs';

const settle = async () => {
  for (let i = 0; i < 10; i++) await tick();
};
function appWith(opts, loadOpts) {
  const app = loadApp(loadOpts);
  app.set('state', stateWith(app, opts));
  app.run('render()');
  return app;
}

/** Stored data as an older version saved it: positions say 'after', machines are in names. */
function oldData() {
  const app = loadApp();
  const s = stateWith(app, {
    history: [
      session({
        id: 'a',
        date: '2026-12-05',
        sets: { e6: [row(90, 6)] },
        orders: { e6: 'after' },
        notes: { e6: '3rd chest exercise after two ab exercises' },
      }),
      session({
        id: 'b',
        date: '2026-12-04',
        sets: { e6: [row(90, 6)] },
        orders: { e6: 'after' },
        notes: { e6: '2nd chest. After ab' },
      }),
      session({
        id: 'c',
        date: '2026-12-03',
        sets: { e6: [row(90, 6)] },
        orders: { e6: 'after' },
        notes: { e6: 'Last chest exercise.' },
      }),
      session({ id: 'd', date: '2026-12-02', sets: { e6: [row(90, 6)] }, orders: { e6: 'after' } }),
      session({
        id: 'e',
        date: '2026-12-01',
        sets: { e6: [row(90, 6)] },
        orders: { e6: 'after' },
        notes: { e6: 'Went down from 8x90 when done first.' },
      }),
      session({
        id: 'f',
        date: '2026-11-30',
        sets: { e6: [row(95, 6)] },
        orders: { e6: 'first' },
        notes: { e6: '3rd' },
      }),
      // tracked exercise with no stored position (old sessions meant 'after'), and an untracked one
      session({
        id: 'g',
        date: '2026-11-29',
        sets: { e6: [row(90, 6)], e9: [row(100, 8)] },
        notes: { e6: 'Always last', e9: '3rd' },
      }),
    ],
    orders: { e6: 'after' },
  });
  s.session.notes = { e6: '4th today' };
  s.exercises = s.exercises.map(({ machine, ...e }) => e); // older versions had no machine field
  s.exercises.find((e) => e.id === 'e1').name = 'Shoulder press · Hammer Strength';
  s.exercises.find((e) => e.id === 'e6').name = 'Chest press · Hammer Strength';
  return s;
}

test('migrateState: "after" becomes THIRD when the note says 3rd/4th/last, else SECOND', () => {
  const app = loadApp();
  app.set('data', oldData());
  assert.equal(app.run('migrateState(data)'), true);
  const orders = Object.fromEntries(app.json('data.history').map((h) => [h.id, h.orders.e6]));
  assert.deepEqual(orders, {
    a: 'third',
    b: 'second',
    c: 'third',
    d: 'second',
    e: 'second',
    f: 'first',
    g: 'third',
  });
  assert.equal(
    app.json('data.history')[6].orders.e9,
    undefined,
    'untracked exercises get no position',
  );
  assert.equal(app.json('data.session.orders').e6, 'third', 'current session uses its own note');
  assert.equal(app.run('migrateState(data)'), false, 'running again changes nothing');
});

test('migrateState: machines move out of names once; a set machine field is left alone', () => {
  const app = loadApp();
  app.set('data', oldData());
  app.run(
    `Object.assign(data.exercises.find(e => e.id === 'e12'), {name: 'Back row · Hammer Strength', machine: ''})`,
  ); // already migrated; the user put the machine back in the name and cleared the field
  app.run('migrateState(data)');
  const byId = Object.fromEntries(app.json('data.exercises').map((e) => [e.id, e]));
  assert.deepEqual([byId.e1.name, byId.e1.machine], ['Shoulder press', 'Hammer Strength']);
  assert.deepEqual([byId.e6.name, byId.e6.machine], ['Chest press', 'Hammer Strength']);
  assert.deepEqual([byId.e12.name, byId.e12.machine], ['Back row · Hammer Strength', '']);
  assert.equal(byId.e9.machine, '');
  // still order-tracked by name after the machine left the name
  assert.equal(app.run(`tracksOrder(data.exercises.find(e => e.id === 'e6'))`), true);
});

test('splitMachine handles the ways machines were written into names', () => {
  const app = loadApp();
  const cases = {
    'Shoulder press · Hammer Strength': ['Shoulder press', 'Hammer Strength'],
    'Rear delt · Pec deck Matrix Ultra': ['Rear delt · Pec deck', 'Matrix Ultra'],
    'Rear delt · Pec deck Matrix Ultra (One Arm)': [
      'Rear delt · Pec deck (One Arm)',
      'Matrix Ultra',
    ],
    'Leg press · Matrix Magnum (Back on floor)': ['Leg press (Back on floor)', 'Matrix Magnum'],
    'Hack squat Matrix Magnum': ['Hack squat', 'Matrix Magnum'],
    'Triceps extension - Matrix Aura (Durham/Scott)': [
      'Triceps extension (Durham/Scott)',
      'Matrix Aura',
    ],
    'Assisted pull-up Matrix Versa · Rest days': ['Assisted pull-up · Rest days', 'Matrix Versa'],
    'Abdominal Noodles - Matrix Versa': ['Abdominal Noodles', 'Matrix Versa'],
    'Lat Pulldown - Matrix Ultra': ['Lat Pulldown', 'Matrix Ultra'],
    'Decline Chest Press Matrix Magnum': ['Decline Chest Press', 'Matrix Magnum'],
    'Triceps Press Matrix Versa is Pointless': ['Triceps Press is Pointless', 'Matrix Versa'],
    'Ab crunch Matrix Aura (Allen)': ['Ab crunch (Allen)', 'Matrix Aura'],
    'lat pulldown · hammer strength': ['lat pulldown', 'Hammer Strength'],
    'Elevate Core Knee Raises': ['Knee Raises', 'Elevate Core'],
    'Captains Chair Knee Raises': ['Knee Raises', 'Captains Chair'],
    "Captain's Chair Knee Raises": ['Knee Raises', 'Captains Chair'],
    'Elevate Core - Intermediate Scrunches': ['Intermediate Scrunches', 'Elevate Core'],
    // left alone
    'Notes on Matrix Versa line': ['Notes on Matrix Versa line', ''],
    'Cable side deltoids': ['Cable side deltoids', ''],
    'Pull-up Real Bar': ['Pull-up Real Bar', ''],
    'Chest press · Matrix': ['Chest press · Matrix', ''],
    'Matrix Ultra': ['Matrix Ultra', ''],
  };
  for (const [name, [clean, machine]] of Object.entries(cases))
    assert.deepEqual(
      app.json(`splitMachine(${JSON.stringify(name)})`),
      { name: clean, machine },
      name,
    );
});

test('loading old local data converts it on this device without uploading it', async () => {
  const app = loadApp({ storage: { 'pf-liftlog-v2': JSON.stringify(oldData()) } });
  await settle();
  assert.equal(app.json('state.history')[0].orders.e6, 'third');
  assert.equal(JSON.parse(app.storage.get('pf-liftlog-v2')).history[0].orders.e6, 'third');
  assert.equal(
    app.requests.filter((r) => r.method === 'POST').length,
    0,
    'stale local data is not pushed',
  );
});

test('old cloud data is converted after a pull and the converted copy is uploaded', async () => {
  const cloud = oldData();
  const app = loadApp({
    fetch: async (url, init) =>
      new Response(JSON.stringify(init.method === 'POST' ? { ok: true } : { data: cloud })),
  });
  await settle();
  app.flushTimers();
  await settle();
  const post = app.requests.find((r) => r.method === 'POST');
  assert.ok(post, 'converted data uploaded');
  const sent = JSON.parse(post.body).data;
  assert.equal(sent.history[0].orders.e6, 'third');
  assert.equal(sent.exercises.find((e) => e.id === 'e1').machine, 'Hammer Strength');
});

test('already-converted cloud data is not re-uploaded', async () => {
  const cloud = oldData();
  const converter = loadApp();
  converter.set('data', cloud);
  converter.run('migrateState(data)');
  const converted = converter.json('data');
  const app = loadApp({
    fetch: async (url, init) =>
      new Response(JSON.stringify(init.method === 'POST' ? { ok: true } : { data: converted })),
  });
  await settle();
  app.flushTimers();
  await settle();
  assert.equal(app.requests.filter((r) => r.method === 'POST').length, 0);
});

test('importing an old backup converts it', async () => {
  const app = appWith();
  app.context.oldFile = { text: async () => JSON.stringify(oldData()) };
  await app.run('importJSON(oldFile)');
  assert.equal(app.json('state.history')[0].orders.e6, 'third');
  assert.equal(app.run(`ex('e1').machine`), 'Hammer Strength');
});

test('a brand-new device starts with machines already split out', () => {
  const app = loadApp();
  assert.equal(app.run(`ex('e1').name`), 'Shoulder press');
  assert.equal(app.run(`ex('e1').machine`), 'Hammer Strength');
  assert.ok(app.json('state.exercises').every((e) => typeof e.machine === 'string'));
});

test('the order picker offers FIRST, SECOND and THIRD / AFTER', () => {
  const app = appWith();
  app.run(`openEx('e6')`);
  const html = app.el('view').innerHTML;
  assert.match(html, /class="grid three"/);
  for (const o of ['first', 'second', 'third'])
    assert.match(html, new RegExp(`setOrder\\('e6','${o}'\\)`));
  assert.match(
    html,
    /group active" onclick="setOrder\('e6','second'\)/,
    'SECOND is the untapped default',
  );
  app.run(`setOrder('e6', 'third')`);
  assert.match(
    app.el('view').innerHTML,
    /Previous working sets <span class="tiny">· THIRD \/ AFTER/,
  );
});

test('THIRD sessions are compared only with THIRD sessions', () => {
  const app = appWith({
    history: [
      session({
        id: 's',
        date: '2026-12-02',
        sets: { e6: [row(85, 8)] },
        orders: { e6: 'second' },
      }),
      session({ id: 't', date: '2026-12-01', sets: { e6: [row(75, 8)] }, orders: { e6: 'third' } }),
    ],
    orders: { e6: 'third' },
  });
  assert.equal(app.json(`previousBenchmark('e6')`).top, 75);
  app.run(`setOrder('e6', 'second')`);
  assert.equal(app.json(`previousBenchmark('e6')`).top, 85);
});

test('the machine shows as a chip next to the name on Today, the logger, History and the editor', () => {
  const app = appWith({
    category: 'Shoulders & Legs',
    sessionSets: { e1: [row(100, 8)] },
    history: [session({ id: 'h', date: '2026-12-01', sets: { e1: [row(100, 8)] } })],
  });
  app.run(`ex('e1').name = 'Shoulder press'; ex('e1').machine = 'Hammer Strength'; render()`);
  const chip = 'Shoulder press <span class="machine">Hammer Strength</span>';
  assert.ok(
    app.el('view').innerHTML.includes(`<div class="exname">${chip}</div>`),
    'exercise list',
  );
  assert.ok(app.el('view').innerHTML.includes(`<b>${chip}</b>`), "today's logged");
  app.run(`openEx('e1')`);
  assert.ok(app.el('view').innerHTML.includes(`<h2>${chip}</h2>`), 'logger heading');
  app.run(`go('history')`);
  assert.ok(app.el('view').innerHTML.includes(chip), 'history');
  app.run(`openEditSession('h')`);
  assert.ok(app.el('view').innerHTML.includes(chip), 'session editor');
});

test('machine chips are escaped, and exercises without a machine show no chip', () => {
  const app = appWith({ category: 'Back' });
  app.run(`ex('e12').machine = '<b>x</b>'; ex('e13').machine = ''; render()`);
  const html = app.el('view').innerHTML;
  assert.match(html, /<span class="machine">&lt;b&gt;x&lt;\/b&gt;<\/span>/);
  assert.doesNotMatch(html, new RegExp(`${app.run(`ex('e13').name`)} <span class="machine">`));
});

test('PR pop-up names the exercise with its machine', () => {
  const app = appWith({
    history: [session({ id: 'h', date: '2026-12-01', sets: { e1: [row(100, 8)] } })],
  });
  app.run(`ex('e1').name = 'Shoulder press'; ex('e1').machine = 'Hammer Strength'`);
  app.run(`sets('e1')[0].weight = 105; toggle('e1', 0)`);
  assert.match(app.el('celebration').innerHTML, /Shoulder press · Hammer Strength/);
});

test('Add exercise has a Machine field with suggestions, and saves it', () => {
  const app = appWith({ category: 'Back' });
  app.run(`ex('e12').machine = 'Life Fitness'`);
  app.run('openAdd()');
  const html = app.el('view').innerHTML;
  assert.match(html, /id="newMachine" list="machineList"/);
  for (const m of [
    'Hammer Strength',
    'Matrix Ultra',
    'Matrix Versa',
    'Matrix Magnum',
    'Matrix Aura',
    'Life Fitness',
  ])
    assert.ok(html.includes(`<option value="${m}">`), m);
  app.el('newExerciseName').value = 'Pec deck';
  app.el('newMachine').value = '  Matrix Ultra ';
  app.queries.set('input[name="newGroup"]:checked', [{ value: 'Back' }]);
  app.el('newSortOrder').value = '';
  app.run('createExercise({preventDefault(){}})');
  const added = app.json('state.exercises').at(-1);
  assert.deepEqual([added.name, added.machine], ['Pec deck', 'Matrix Ultra']);
});

test('Edit exercise shows and saves the machine, including clearing it', () => {
  const app = appWith();
  app.run(`ex('e12').name = 'Back row'; ex('e12').machine = 'Hammer Strength'`);
  app.run(`openEditExercise('e12')`);
  assert.match(app.el('view').innerHTML, /id="editMachine"[^>]*value="Hammer Strength"/);
  app.el('editExName').value = 'Back row';
  app.el('editMachine').value = '';
  app.queries.set('input[name="editGroup"]:checked', [{ value: 'Back' }]);
  app.el('editIncrement').value = '5';
  app.el('editSortOrder').value = '';
  app.run('updateExercise({preventDefault(){}})');
  assert.equal(app.run(`ex('e12').machine`), '');
  assert.equal(
    JSON.parse(app.storage.get('pf-liftlog-v2')).exercises.find((e) => e.id === 'e12').machine,
    '',
  );
});

test('turning Track order on reports FIRST / SECOND / THIRD counts', () => {
  const app = appWith({
    history: [
      session({
        id: '1',
        date: '2026-12-03',
        sets: { e12: [row(80, 8)] },
        notes: { e12: '1st ab' },
      }),
      session({ id: '2', date: '2026-12-02', sets: { e12: [row(80, 8)] }, notes: { e12: '2nd' } }),
      session({
        id: '3',
        date: '2026-12-01',
        sets: { e12: [row(80, 8)] },
        notes: { e12: 'Last after biceps' },
      }),
    ],
  });
  app.run(`openEditExercise('e12')`);
  app.el('editExName').value = app.run(`ex('e12').name`);
  app.queries.set('input[name="editGroup"]:checked', [{ value: 'Back' }]);
  app.el('editIncrement').value = '5';
  app.el('editSortOrder').value = '';
  app.el('editTrackOrder').checked = true;
  app.run('updateExercise({preventDefault(){}})');
  assert.match(app.el('toast').innerHTML, /Order on · past: 1 1st, 1 2nd, 1 3rd\+/);
  assert.deepEqual(
    app.json('state.history').map((h) => h.orders.e12),
    ['first', 'second', 'third'],
  );
});

test('sorting: rank first; blank and tied ranks by most recent use; never used last by name', () => {
  const app = appWith({
    history: [
      session({ id: 'new', date: '2026-12-09', sets: { e15: [row(170, 8)], e14: [row(100, 8)] } }),
      session({ id: 'mid', date: '2026-12-05', sets: { e13: [row(30, 8)] } }),
      session({ id: 'old', date: '2026-11-01', sets: { e12: [row(80, 8)], e17: [row(85, 8)] } }),
      // logged sets only: an unlogged row does not count as use
      session({ id: 'x', date: '2026-12-10', sets: { e16: [row(85, 8, { logged: false })] } }),
    ],
  });
  app.run(`
    ['e12','e13','e14','e15','e16','e17','e19'].forEach(id => ex(id).sortOrder = null);
    ex('e12').sortOrder = 2; ex('e17').sortOrder = 2; ex('e13').sortOrder = 2; ex('e19').sortOrder = 1;
  `);
  const order = app.json(
    `sortExercises(['e12','e13','e14','e15','e16','e17','e19'].map(ex)).map(e => e.id)`,
  );
  // rank 1: e19 | rank 2 by recency: e13 (12-05), then e12 and e17 (11-01, tie -> by name)
  // blank by recency: e15 and e14 (12-09, tie -> by name) | never used: e16
  const names = app.json(`['e12','e17','e14','e15'].map(id => ex(id).name)`);
  const rank2Tie = names[0].localeCompare(names[1]) <= 0 ? ['e12', 'e17'] : ['e17', 'e12'];
  const blankTie = names[2].localeCompare(names[3]) <= 0 ? ['e14', 'e15'] : ['e15', 'e14'];
  assert.deepEqual(order, ['e19', 'e13', ...rank2Tie, ...blankTie, 'e16']);
});

test("today's unfinished sets do not reshuffle the list", () => {
  const app = appWith({
    category: 'Back',
    history: [session({ id: 'h', date: '2026-12-01', sets: { e15: [row(170, 8)] } })],
    sessionSets: { e12: [row(80, 8)] },
  });
  app.run(`state.exercises.forEach(e => e.sortOrder = null); render()`);
  const view = app.el('view').innerHTML;
  const html = view.slice(view.indexOf('Back <span class="tiny">'));
  const pos = (id) => html.indexOf(`openEx('${id}')`);
  assert.ok(pos('e15') < pos('e12'), 'the saved session counts; the in-progress one does not');
});
