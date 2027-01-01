import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchWorkouts } from '../lib/search.mjs';

const old = Array.from({ length: 150 }, (_, i) => ({
  id: `s${i}`,
  date: new Date(Date.UTC(2026, 0, 1) - i * 86400000).toISOString(),
  category: 'Back',
  session_note: i === 149 ? 'sore elbow' : '',
  exercises: [{ name: 'Row', note: '', sets: [{ weight_lb: 50, reps: 8 }] }],
}));
const data = {
  sessions: old,
  exercises: [
    {
      id: 'e1',
      full_name: 'Row (Acme)',
      groups: ['Back'],
      best_weight_lb: 60,
      notes: 'seat 3',
      archived: true,
    },
  ],
  gyms: [
    { id: 'g1', name: 'North', notes: '', equipment: [{ name: 'Sled', notes: 'by the door' }] },
  ],
};
const ids = (query, extra = {}) =>
  searchWorkouts(data, { query, limit: 20, ...extra }).results.map((r) => r.id);

test('finds a workout older than the latest 100, exercises and gym equipment', () => {
  assert.deepEqual(ids('elbow'), ['s149']);
  assert.deepEqual(ids('SEAT archived'), ['e1']);
  assert.deepEqual(ids('sled door'), ['g1']);
  assert.deepEqual(ids('nothing-like-this'), []);
});

test('newest first, with date filters and the full count', () => {
  assert.deepEqual(ids('row', { after: '2025-12-30', before: '2026-01-01' }), ['s1', 's2']);
  const r = searchWorkouts(data, { query: 'row', limit: 3 });
  assert.deepEqual([r.count, r.results.length, r.results[0].id], [151, 3, 's0']);
});
