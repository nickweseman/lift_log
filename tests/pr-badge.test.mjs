// Phase 2: the badge next to each listed exercise shows its weight PR; the logger shows 5 previous sessions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadApp, stateWith, session, row } from './helpers/load-app.mjs';

function appWith(opts) {
  const app = loadApp();
  app.set('state', stateWith(app, opts));
  app.run('render()');
  return app;
}
const badge = (app, id) => {
  const html = app.el('view').innerHTML;
  const start = html.indexOf(`openEx('${id}')`);
  return html.slice(start).match(/<span class="pill"[^>]*>([^<]*)<\/span>/)[1];
};

test('the list badge shows the heaviest weight ever logged, not the starting weight', () => {
  const app = appWith({
    category: 'Back',
    history: [
      session({ id: 'a', date: '2026-12-05', sets: { e15: [row(170, 10), row(175, 6)] } }),
      session({ id: 'b', date: '2026-11-05', sets: { e15: [row(185, 5)] } }),
      // unlogged sets do not count
      session({ id: 'c', date: '2026-11-01', sets: { e15: [row(300, 5, { logged: false })] } }),
    ],
  });
  app.run(`ex('e15').weight = '120'; render()`);
  assert.equal(badge(app, 'e15'), '185 lb');
  assert.equal(app.run(`bestWeight('e15')`), 185);
});

test('the PR counts every order position and sets checked off today', () => {
  const app = appWith({
    category: 'Chest & Abs',
    history: [
      session({ id: 'a', date: '2026-12-05', sets: { e6: [row(90, 6)] }, orders: { e6: 'first' } }),
      session({ id: 'b', date: '2026-12-04', sets: { e6: [row(95, 6)] }, orders: { e6: 'third' } }),
    ],
    sessionSets: { e6: [row(100, 5), row(110, 3, { logged: false })] },
  });
  assert.equal(badge(app, 'e6'), '100 lb');
});

test('no logged sets shows a dash; plate-loaded exercises show per side', () => {
  const app = appWith({
    category: 'Shoulders & Legs',
    history: [session({ id: 'a', date: '2026-12-05', sets: { e3: [row(135, 10)] } })],
  });
  app.run(`ex('e1').weight = '100'; render()`);
  assert.equal(badge(app, 'e1'), '—');
  assert.equal(badge(app, 'e3'), '135 lb/side');
});

test('rep-based exercises show the most reps in one set, with or without weight', () => {
  const app = appWith({
    category: 'Back',
    history: [
      session({ id: 'a', date: '2026-12-05', sets: { e15: [row(20, 12), row(0, 15)] } }),
      session({ id: 'b', date: '2026-11-05', sets: { e15: [row(0, 30, { logged: false })] } }),
    ],
    sessionSets: { e15: [row(0, 14, { repsL: 16 }), row(0, 40, { logged: false })] },
  });
  assert.equal(badge(app, 'e15'), '20 lb'); // weight-based is still the default
  app.run(`ex('e15').chartMetric = 'reps'; render()`);
  assert.equal(badge(app, 'e15'), '16 reps');
  app.run(`state.history = []; state.session.sets = {}; render()`);
  assert.equal(badge(app, 'e15'), '—');
});

test('an exercise only ever logged at 0 lb shows reps without changing its setting', () => {
  const app = appWith({
    category: 'Back',
    history: [session({ id: 'a', date: '2026-12-05', sets: { e15: [row(0, 1)] } })],
  });
  assert.equal(badge(app, 'e15'), '1 rep');
  app.run(`state.history[0].sets.e15[0].reps = 11; render()`);
  assert.equal(badge(app, 'e15'), '11 reps');
  // Assisted: 0 lb is a real weight PR (no assistance).
  app.run(`ex('e15').assisted = true; render()`);
  assert.equal(badge(app, 'e15'), '0 lb');
});

test('the logger shows the 5 most recent previous sessions', () => {
  const history = Array.from({ length: 7 }, (_, i) =>
    session({
      id: 'h' + i,
      date: `2026-11-${String(20 - i).padStart(2, '0')}`,
      sets: { e9: [row(100 + i, 8)] },
    }),
  );
  const app = appWith({ history });
  app.run(`openEx('e9')`);
  const html = app.el('view').innerHTML;
  assert.equal((html.match(/class="historycard"/g) || []).length, 5);
  assert.equal((html.match(/<span>Last time<\/span>/g) || []).length, 1);
  assert.match(html, /8 × 104 lb/);
  assert.doesNotMatch(html, /8 × 105 lb/);
});

test('order-tracked exercises show up to 5 sessions in the chosen position', () => {
  const history = Array.from({ length: 8 }, (_, i) =>
    session({
      id: 'h' + i,
      date: `2026-11-${String(20 - i).padStart(2, '0')}`,
      sets: { e6: [row(80 + i, 8)] },
      orders: { e6: i % 4 === 0 ? 'first' : 'second' },
    }),
  );
  const app = appWith({ history });
  app.run(`openEx('e6')`);
  assert.equal((app.el('view').innerHTML.match(/class="historycard"/g) || []).length, 5);
  app.run(`setOrder('e6', 'first')`);
  assert.equal((app.el('view').innerHTML.match(/class="historycard"/g) || []).length, 2);
});
