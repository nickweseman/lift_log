// Lift Log MCP tool implementations operating on the shared R2 workout document.
// Mirrors the rules in public/js/exercise-rules.js and public/js/progress.js, and runs
// dailyBackup() before any write so cloud snapshots stay intact.

import { BLOB_KEY, MAX_BYTES, dailyBackup } from './sync-handler.mjs';
import { SCOPE_READ, SCOPE_WRITE } from './mcp-auth.mjs';
import { searchWorkouts } from './search.mjs';

const CATS = ['Chest & Abs', 'Back', 'Shoulders & Legs', 'Other'];
const DEFAULT_ORDER = 'second';
const GO_UP_REPS = 10;
const GO_UP_MIN_SETS = 3;
const SAFE_ID = /^[A-Za-z0-9_-]{1,100}$/;

function groups(e) {
  if (Array.isArray(e?.groups)) return e.groups;
  const n = String(e?.name || '').toLowerCase();
  const g = String(e?.group || '').toLowerCase();
  if (n.includes('rest days') && n.includes('pull-up')) return ['Chest & Abs', 'Shoulders & Legs'];
  if (g === 'abs' || n.includes('ab crunch')) return ['Chest & Abs', 'Back', 'Shoulders & Legs'];
  if (g === 'chest' || g === 'triceps' || /chest press|incline press|triceps/.test(n))
    return ['Chest & Abs'];
  if (g === 'back' || g === 'biceps' || /pull-up|pulldown|row|back extension|bicep/.test(n))
    return ['Back'];
  if (['shoulders', 'legs'].includes(g) || /shoulder|delt|leg press|squat/.test(n))
    return ['Shoulders & Legs'];
  return ['Other'];
}

function tracksOrder(e) {
  return (
    e?.trackOrder === true ||
    (e?.trackOrder == null && /chest press|incline press/i.test(e?.name || ''))
  );
}

function inFirstRotation(e) {
  if (!tracksOrder(e)) return false;
  return (
    e?.firstRotation === true ||
    (e?.firstRotation == null && /chest press|incline press/i.test(e?.name || ''))
  );
}

function assisted(e) {
  return e?.assisted === true || (e?.assisted == null && /assisted/i.test(e?.name || ''));
}

function interval(e) {
  return Number(e?.increment) === 2.5 ? 2.5 : 5;
}

function repsRL(e) {
  return e?.repsRL === true || (e?.repsRL == null && /cable side/i.test(e?.name || ''));
}

function plateLoaded(e) {
  return e?.plateLoaded === true || (e?.plateLoaded == null && ['e3', 'e4'].includes(e?.id));
}

function chartMetric(e) {
  return e?.chartMetric === 'reps' ? 'reps' : 'weight';
}

function sortRank(e) {
  const n = Number(e?.sortOrder);
  return Number.isInteger(n) && n >= 1 && n <= 10 ? n : null;
}

function fullName(e) {
  if (!e) return '';
  return e.machine ? `${e.name} · ${e.machine}` : e.name;
}

function bestWeight(state, e) {
  const weights = [];
  for (const h of [...(state.history || []), state.session].filter(Boolean)) {
    for (const s of h.sets?.[e.id] || []) {
      if (s.logged) weights.push(Number(s.weight) || 0);
    }
  }
  if (!weights.length) return null;
  const best = assisted(e) ? Math.min(...weights) : Math.max(...weights);
  return best > 0 || assisted(e) ? best : null;
}

function lastUsedTimes(state) {
  const times = {};
  for (const h of state.history || []) {
    const t = new Date(h.date).getTime();
    if (Number.isNaN(t)) continue;
    for (const [id, rows] of Object.entries(h.sets || {})) {
      if (rows?.some((r) => r.logged) && !(times[id] >= t)) times[id] = t;
    }
  }
  return times;
}

function sortExercises(state, list) {
  const used = lastUsedTimes(state);
  return list
    .slice()
    .sort(
      (a, b) =>
        (sortRank(a) ?? Infinity) - (sortRank(b) ?? Infinity) ||
        (used[b.id] ?? -Infinity) - (used[a.id] ?? -Infinity) ||
        String(a.name).localeCompare(String(b.name)),
    );
}

function lastAtOrder(state, id, order) {
  let t = -Infinity;
  for (const h of state.history || []) {
    if (h.orders?.[id] === order && h.sets?.[id]?.some((s) => s.logged)) {
      t = Math.max(t, new Date(h.date).getTime() || -Infinity);
    }
  }
  return t;
}

function rotationPicks(state, category) {
  const members = sortExercises(
    state,
    (state.exercises || []).filter(
      (e) => !e.archived && inFirstRotation(e) && groups(e).includes(category),
    ),
  );
  if (members.length < 2) return null;
  let first = members[0];
  for (const e of members) {
    if (lastAtOrder(state, e.id, 'first') < lastAtOrder(state, first.id, 'first')) first = e;
  }
  const rest = members.filter((e) => e.id !== first.id);
  let second = rest[0];
  for (const e of rest) {
    if (lastAtOrder(state, e.id, 'second') < lastAtOrder(state, second.id, 'second')) second = e;
  }
  return {
    next_first: { id: first.id, name: fullName(first) },
    next_second: second ? { id: second.id, name: fullName(second) } : null,
  };
}

function goUpCue(state, e, order = null) {
  const sessions = (state.history || []).filter((h) => {
    if (!h.sets?.[e.id]?.some((s) => s.logged)) return false;
    if (order && tracksOrder(e)) return (h.orders?.[e.id] || DEFAULT_ORDER) === order;
    return true;
  });
  const latest = sessions[0];
  if (!latest) return null;
  const rows = (latest.sets[e.id] || []).filter((s) => s.logged);
  if (rows.length < GO_UP_MIN_SETS) return null;
  const w = Number(rows[0].weight) || 0;
  if (!rows.every((r) => (Number(r.weight) || 0) === w)) return null;
  const hit = rows.every(
    (r) =>
      (Number(r.reps) || 0) >= GO_UP_REPS && (r.repsL == null || Number(r.repsL) >= GO_UP_REPS),
  );
  if (!hit) return null;
  const inc = interval(e);
  const rounded = Math.round(w / inc) * inc;
  const nextWeight = assisted(e) ? Math.max(0, rounded - inc) : rounded + inc;
  return {
    last_weight_lb: w,
    suggested_next_weight_lb: nextWeight,
    sets_at_10_plus: rows.length,
    per_side: plateLoaded(e),
  };
}

function exerciseSummary(state, e) {
  return {
    id: e.id,
    name: e.name,
    machine: e.machine || '',
    full_name: fullName(e),
    groups: groups(e),
    increment: interval(e),
    plate_loaded: plateLoaded(e),
    reps_rl: repsRL(e),
    track_order: tracksOrder(e),
    first_rotation: inFirstRotation(e),
    assisted: assisted(e),
    chart_metric: chartMetric(e),
    sort_order: sortRank(e),
    best_weight_lb: bestWeight(state, e),
    notes: e.notes || '',
    archived: Boolean(e.archived),
  };
}

function formatSession(state, h, { detailed = false } = {}) {
  const byId = new Map((state.exercises || []).map((e) => [e.id, e]));
  const exercises = Object.entries(h.sets || {})
    .map(([id, rows]) => {
      const logged = (rows || []).filter((r) => r.logged);
      if (!logged.length) return null;
      const e = byId.get(id);
      const entry = {
        exercise_id: id,
        name: e ? fullName(e) : id,
        order: h.orders?.[id] || null,
        note: h.notes?.[id] || '',
        set_count: logged.length,
      };
      if (detailed) {
        entry.sets = logged.map((r) => ({
          weight_lb: Number(r.weight) || 0,
          reps: Number(r.reps) || 0,
          ...(r.repsL != null ? { reps_left: Number(r.repsL) || 0 } : {}),
          ...(Array.isArray(r.plates) && r.plates.length ? { plates_per_side: r.plates } : {}),
        }));
      }
      return entry;
    })
    .filter(Boolean);

  return {
    id: h.id || 'current',
    date: h.date,
    category: h.category || null,
    session_note: h.sessionNote || '',
    exercises,
  };
}

async function loadState(store) {
  const data = await store.get(BLOB_KEY, { type: 'json' });
  if (!data || !Array.isArray(data.exercises) || !Array.isArray(data.history)) {
    throw new Error('Workout database is empty or unavailable');
  }
  return data;
}

async function saveState(store, state, now) {
  const raw = JSON.stringify(state);
  if (raw.length > MAX_BYTES) throw new Error('Workout database exceeds 5 MB limit');
  await dailyBackup(store, now());
  await store.set(BLOB_KEY, raw);
}

export const TOOL_DEFS = [
  {
    name: 'get_summary',
    scope: SCOPE_READ,
    description:
      'Get an overview of Lift Log: total saved workouts, date range, latest session, in-progress session status, gym count, and NEXT FIRST / NEXT SECOND rotation picks per category.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_exercises',
    scope: SCOPE_READ,
    description:
      'List exercises in the Lift Log catalog with machine, body-part groups, weight PR, flags, and notes.',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string', enum: CATS, description: 'Filter by body-part category.' },
        query: {
          type: 'string',
          description: 'Case-insensitive substring match on name or machine.',
        },
        include_archived: {
          type: 'boolean',
          description: 'Include archived exercises (default false).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_exercise_history',
    scope: SCOPE_READ,
    description:
      'Get recent saved sessions, weight PR, and active go-up cue for a specific exercise (by exercise_id or name query).',
    inputSchema: {
      type: 'object',
      properties: {
        exercise_id: { type: 'string', description: 'Exact exercise id (e.g. e6).' },
        query: {
          type: 'string',
          description: 'Case-insensitive name/machine match if exercise_id is omitted.',
        },
        order: {
          type: 'string',
          enum: ['first', 'second', 'third'],
          description: 'Filter by workout position for order-tracked exercises.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          description: 'Max sessions to return (default 10).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_sessions',
    scope: SCOPE_READ,
    description:
      'List saved workout sessions newest-first, optionally filtered by category, date range (YYYY-MM-DD), or only sessions with overall session notes.',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string', enum: CATS },
        from: { type: 'string', description: 'Start date inclusive (YYYY-MM-DD).' },
        to: { type: 'string', description: 'End date inclusive (YYYY-MM-DD).' },
        only_with_notes: {
          type: 'boolean',
          description: 'Only return sessions that have an overall sessionNote.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 100,
          description: 'Max sessions to return (default 20).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_session',
    scope: SCOPE_READ,
    description:
      'Get full set-by-set details of a saved workout session by session_id, or pass "current" for the in-progress workout.',
    inputSchema: {
      type: 'object',
      properties: {
        session_id: { type: 'string', description: 'Saved session id, or "current".' },
      },
      required: ['session_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_gyms',
    scope: SCOPE_READ,
    description: 'List all gyms, their general notes, and their equipment lists/notes.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'search_workouts',
    scope: SCOPE_READ,
    description:
      'Search by words across every saved workout (no limit on age), plus exercises and gyms with their equipment and notes.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description:
            'Words from an exercise, machine, note, gym, equipment or category. Any word may match; best matches first.',
        },
        after: { type: 'string', description: 'Only records on or after this date (YYYY-MM-DD).' },
        before: { type: 'string', description: 'Only records before this date (YYYY-MM-DD).' },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 100,
          description: 'Max results (default 20).',
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_session_note',
    scope: SCOPE_WRITE,
    description:
      'Set, update, or clear (empty string) the overall sessionNote on a saved session (by session_id) or the in-progress session ("current").',
    inputSchema: {
      type: 'object',
      properties: {
        session_id: { type: 'string', description: 'Saved session id, or "current".' },
        note: {
          type: 'string',
          description: 'Overall session note text (empty string clears it).',
        },
      },
      required: ['session_id', 'note'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_exercise_notes',
    scope: SCOPE_WRITE,
    description: 'Update the persistent cues/notes shown on the logger for an exercise.',
    inputSchema: {
      type: 'object',
      properties: {
        exercise_id: { type: 'string', description: 'Exact exercise id (e.g. e6).' },
        notes: { type: 'string', description: 'New exercise notes/cues text.' },
      },
      required: ['exercise_id', 'notes'],
      additionalProperties: false,
    },
  },
  {
    name: 'upsert_gym',
    scope: SCOPE_WRITE,
    description: 'Create a new gym or update an existing gym name and general notes.',
    inputSchema: {
      type: 'object',
      properties: {
        gym_id: {
          type: 'string',
          description: 'Existing gym id to update (omit to create a new gym).',
        },
        name: { type: 'string', description: 'Gym name (required when creating).' },
        notes: { type: 'string', description: 'General gym notes (optional).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'upsert_gym_equipment',
    scope: SCOPE_WRITE,
    description:
      'Add an equipment item to a gym or update an existing equipment item. Equipment notes are optional.',
    inputSchema: {
      type: 'object',
      properties: {
        gym_id: { type: 'string', description: 'Target gym id.' },
        equipment_id: {
          type: 'string',
          description: 'Existing equipment id to update (omit to add).',
        },
        name: {
          type: 'string',
          description: 'Equipment name (e.g. "Chest press · Hammer Strength" or custom).',
        },
        notes: { type: 'string', description: 'Optional notes for this equipment (default "").' },
      },
      required: ['gym_id'],
      additionalProperties: false,
    },
  },
];

export const TOOL_BY_NAME = new Map(TOOL_DEFS.map((t) => [t.name, t]));

export async function callTool(name, args = {}, store, { now = () => new Date() } = {}) {
  const a = args && typeof args === 'object' ? args : {};
  const state = await loadState(store);

  if (name === 'get_summary') {
    const history = state.history || [];
    const activeExercises = (state.exercises || []).filter((e) => !e.archived);
    const rotations = {};
    for (const c of CATS) {
      const pick = rotationPicks(state, c);
      if (pick) rotations[c] = pick;
    }
    const inProgressCount = Object.values(state.session?.sets || {})
      .flat()
      .filter((s) => s.logged).length;
    return {
      total_sessions: history.length,
      latest_session: history[0] ? formatSession(state, history[0]) : null,
      oldest_session_date: history.length ? history[history.length - 1].date : null,
      in_progress: {
        category: state.category || null,
        logged_sets: inProgressCount,
        session_note: state.session?.sessionNote || '',
      },
      active_exercises: activeExercises.length,
      gyms_count: (state.gyms || []).length,
      rotations,
    };
  }

  if (name === 'list_exercises') {
    const q = String(a.query || '')
      .trim()
      .toLowerCase();
    let list = (state.exercises || []).filter((e) => a.include_archived || !e.archived);
    if (a.category) list = list.filter((e) => groups(e).includes(a.category));
    if (q) list = list.filter((e) => fullName(e).toLowerCase().includes(q));
    return {
      exercises: sortExercises(state, list).map((e) => exerciseSummary(state, e)),
    };
  }

  if (name === 'get_exercise_history') {
    let e = null;
    if (a.exercise_id) {
      e = (state.exercises || []).find((x) => x.id === a.exercise_id);
    } else if (a.query) {
      const q = String(a.query).trim().toLowerCase();
      e =
        (state.exercises || []).find((x) => !x.archived && fullName(x).toLowerCase() === q) ||
        (state.exercises || []).find((x) => !x.archived && fullName(x).toLowerCase().includes(q)) ||
        (state.exercises || []).find((x) => fullName(x).toLowerCase().includes(q));
    }
    if (!e) throw new Error('Exercise not found');
    const limit = Math.min(50, Math.max(1, Number(a.limit) || 10));
    let rows = (state.history || []).filter((h) => h.sets?.[e.id]?.some((s) => s.logged));
    if (a.order && tracksOrder(e)) {
      rows = rows.filter((h) => (h.orders?.[e.id] || DEFAULT_ORDER) === a.order);
    }
    const sessions = rows.slice(0, limit).map((h) => ({
      session_id: h.id,
      date: h.date,
      category: h.category || null,
      order: tracksOrder(e) ? h.orders?.[e.id] || DEFAULT_ORDER : null,
      note: h.notes?.[e.id] || '',
      session_note: h.sessionNote || '',
      sets: (h.sets[e.id] || [])
        .filter((s) => s.logged)
        .map((s) => ({
          weight_lb: Number(s.weight) || 0,
          reps: Number(s.reps) || 0,
          ...(s.repsL != null ? { reps_left: Number(s.repsL) || 0 } : {}),
          ...(Array.isArray(s.plates) && s.plates.length ? { plates_per_side: s.plates } : {}),
        })),
    }));
    return {
      exercise: exerciseSummary(state, e),
      go_up_cue: goUpCue(state, e, a.order || null),
      total_matching_sessions: rows.length,
      sessions,
    };
  }

  if (name === 'list_sessions') {
    const limit = Math.min(100, Math.max(1, Number(a.limit) || 20));
    let list = state.history || [];
    if (a.category) list = list.filter((h) => h.category === a.category);
    if (a.from) list = list.filter((h) => String(h.date || '').slice(0, 10) >= String(a.from));
    if (a.to) list = list.filter((h) => String(h.date || '').slice(0, 10) <= String(a.to));
    if (a.only_with_notes) list = list.filter((h) => Boolean((h.sessionNote || '').trim()));
    return {
      total_matching: list.length,
      sessions: list.slice(0, limit).map((h) => formatSession(state, h)),
    };
  }

  if (name === 'get_session') {
    if (a.session_id === 'current') {
      return {
        session: formatSession(
          state,
          { ...(state.session || {}), id: 'current', category: state.category || null },
          { detailed: true },
        ),
      };
    }
    const h = (state.history || []).find((x) => x.id === a.session_id);
    if (!h) throw new Error('Session not found');
    return { session: formatSession(state, h, { detailed: true }) };
  }

  if (name === 'list_gyms') {
    return {
      gyms: (state.gyms || []).map((g) => ({
        id: g.id,
        name: g.name,
        notes: g.notes || '',
        equipment: (g.equipment || []).map((q) => ({
          id: q.id,
          name: q.name,
          notes: q.notes || '',
        })),
      })),
    };
  }

  if (name === 'search_workouts') {
    const query = String(a.query || '')
      .trim()
      .slice(0, 300);
    if (!query) throw new Error('Provide at least one word in query');
    const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
    return searchWorkouts(
      {
        sessions: (state.history || []).map((h) => formatSession(state, h, { detailed: true })),
        exercises: (state.exercises || []).map((e) => exerciseSummary(state, e)),
        gyms: state.gyms || [],
      },
      {
        query,
        after: date(a.after),
        before: date(a.before),
        limit: Math.min(100, Math.max(1, Math.floor(Number(a.limit)) || 20)),
      },
    );
  }

  if (name === 'update_session_note') {
    const note = String(a.note ?? '').trim();
    if (a.session_id === 'current') {
      state.session ||= { date: now().toISOString(), sets: {}, notes: {}, orders: {} };
      if (note) state.session.sessionNote = note;
      else delete state.session.sessionNote;
      await saveState(store, state, now);
      return { ok: true, session_id: 'current', session_note: state.session.sessionNote || '' };
    }
    const h = (state.history || []).find((x) => x.id === a.session_id);
    if (!h) throw new Error('Session not found');
    if (note) h.sessionNote = note;
    else delete h.sessionNote;
    await saveState(store, state, now);
    return { ok: true, session_id: h.id, session_note: h.sessionNote || '' };
  }

  if (name === 'update_exercise_notes') {
    const e = (state.exercises || []).find((x) => x.id === a.exercise_id);
    if (!e) throw new Error('Exercise not found');
    e.notes = String(a.notes ?? '').trim();
    await saveState(store, state, now);
    return { ok: true, exercise_id: e.id, name: fullName(e), notes: e.notes };
  }

  if (name === 'upsert_gym') {
    state.gyms ||= [];
    if (a.gym_id) {
      if (!SAFE_ID.test(a.gym_id)) throw new Error('Invalid gym_id');
      const g = state.gyms.find((x) => x.id === a.gym_id);
      if (!g) throw new Error('Gym not found');
      if (a.name !== undefined) {
        const n = String(a.name).trim();
        if (!n) throw new Error('Gym name cannot be empty');
        g.name = n.slice(0, 80);
      }
      if (a.notes !== undefined) g.notes = String(a.notes).trim();
      await saveState(store, state, now);
      return { ok: true, gym: g };
    }
    const nameStr = String(a.name || '')
      .trim()
      .slice(0, 80);
    if (!nameStr) throw new Error('Gym name is required');
    const gym = {
      id: 'gym-' + crypto.randomUUID(),
      name: nameStr,
      notes: String(a.notes || '').trim(),
      equipment: [],
    };
    state.gyms.push(gym);
    await saveState(store, state, now);
    return { ok: true, gym };
  }

  if (name === 'upsert_gym_equipment') {
    state.gyms ||= [];
    const g = state.gyms.find((x) => x.id === a.gym_id);
    if (!g) throw new Error('Gym not found');
    g.equipment ||= [];
    if (a.equipment_id) {
      if (!SAFE_ID.test(a.equipment_id)) throw new Error('Invalid equipment_id');
      const item = g.equipment.find((q) => q.id === a.equipment_id);
      if (!item) throw new Error('Equipment item not found');
      if (a.name !== undefined) {
        const n = String(a.name).trim();
        if (!n) throw new Error('Equipment name cannot be empty');
        item.name = n.slice(0, 85);
      }
      if (a.notes !== undefined) item.notes = String(a.notes).trim();
      await saveState(store, state, now);
      return { ok: true, gym_id: g.id, equipment: item };
    }
    const eqName = String(a.name || '')
      .trim()
      .slice(0, 85);
    if (!eqName) throw new Error('Equipment name is required');
    const item = {
      id: 'eq-' + crypto.randomUUID(),
      name: eqName,
      notes: String(a.notes || '').trim(),
    };
    g.equipment.push(item);
    await saveState(store, state, now);
    return { ok: true, gym_id: g.id, equipment: item };
  }

  throw new Error(`Unknown tool: ${name}`);
}
