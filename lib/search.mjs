// Text search over every saved workout, exercise and gym. Pure and read-only.
const join = (...parts) => parts.filter(Boolean).join(' · ');
const setText = (s) =>
  `${s.reps}${s.reps_left != null ? `/${s.reps_left}` : ''}${s.weight_lb ? ` × ${s.weight_lb} lb` : ''}`;

/** sessions: detailed formatSession rows. exercises: exerciseSummary rows. gyms: as stored. */
function rowsOf({ sessions, exercises, gyms }) {
  return [
    ...exercises.map((e) => ({
      id: e.id,
      type: 'exercise',
      title: e.full_name,
      date: null,
      status: e.archived ? 'archived' : null,
      text: join(
        e.groups.join(', '),
        e.best_weight_lb ? `best ${e.best_weight_lb} lb` : '',
        e.notes,
      ),
    })),
    ...gyms.map((g) => ({
      id: g.id,
      type: 'gym',
      title: g.name,
      date: null,
      status: null,
      text: join(
        g.notes,
        ...(g.equipment || []).map((q) => (q.notes ? `${q.name} (${q.notes})` : q.name)),
      ),
    })),
    ...sessions.map((s) => ({
      id: s.id,
      type: 'workout',
      title: s.category || 'Workout',
      date: s.date || null,
      status: null,
      text: join(
        s.session_note,
        ...s.exercises.map(
          (e) => `${e.name}: ${e.sets.map(setText).join(', ')}${e.note ? ` (${e.note})` : ''}`,
        ),
      ),
    })),
  ];
}

/** Any word may match. More matching words first, then newest. `after` is inclusive, `before` is not. */
export function searchWorkouts(data, { query, after, before, limit }) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const day = (r) => String(r.date || '').slice(0, 10);
  const scored = rowsOf(data)
    .filter(
      (r) => (!after || (day(r) && day(r) >= after)) && (!before || (day(r) && day(r) < before)),
    )
    .map((row) => {
      const hay =
        `${row.type} ${row.title} ${row.status || ''} ${day(row)} ${row.text}`.toLowerCase();
      return { row, hits: words.filter((w) => hay.includes(w)).length };
    })
    .filter((x) => x.hits)
    .sort((a, b) => b.hits - a.hits || day(b.row).localeCompare(day(a.row)));
  return { query, count: scored.length, results: scored.slice(0, limit).map((x) => x.row) };
}
