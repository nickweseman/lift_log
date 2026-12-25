// Reading history: previous sessions, default sets, PR and regression math, and the current session's set rows.

function loggedCount() {
  return Object.values(state.session.sets)
    .flat()
    .filter((s) => s.logged).length;
}

function sessionOrder(id) {
  return state.session.orders?.[id] || DEFAULT_ORDER;
}

const PREVIOUS_SESSIONS = 5; // previous sessions shown on the logger

function recent(id, order = null) {
  const rows = state.history.filter((h) => h.sets?.[id]?.some((s) => s.logged));
  if (!order) return rows.slice(0, PREVIOUS_SESSIONS);
  return rows
    .filter((h) => (h.orders?.[id] || DEFAULT_ORDER) === order)
    .slice(0, PREVIOUS_SESSIONS);
}

// Weight PR of an exercise: the heaviest weight ever logged (the lightest for assisted exercises, where
// 0 = no assistance counts), from all saved sessions, every position, and sets checked off today. Per side
// for plate-loaded exercises. null when nothing is logged (or only 0 lb on a normal exercise).
function bestWeight(id) {
  const e = ex(id),
    weights = [];
  for (const h of [...state.history, state.session])
    for (const s of h.sets?.[id] || []) if (s.logged) weights.push(Number(s.weight) || 0);
  if (!weights.length) return null;
  const best = bestOf(e, weights);
  return best > 0 || assisted(e) ? best : null;
}

// Most reps of one logged set (the better side for R/L exercises, like the rep-based chart).
function setReps(s) {
  return Math.max(Number(s.reps) || 0, Number(s.repsL) || 0);
}

// Rep PR of an exercise: the most reps ever logged in one set, from the same sets as bestWeight().
// null when no reps are logged.
function bestReps(id) {
  let best = 0;
  for (const h of [...state.history, state.session])
    for (const s of h.sets?.[id] || []) if (s.logged) best = Math.max(best, setReps(s));
  return best || null;
}

// Text for the badge on the right of each exercise in the list: its weight PR, or its rep PR when the
// exercise is rep-based (chartMetric) or was only ever logged without weight.
function bestLabel(e) {
  const best = chartMetric(e) === 'reps' ? null : bestWeight(e.id);
  if (best == null) {
    const reps = bestReps(e.id);
    return reps == null ? '—' : `${reps} ${reps === 1 ? 'rep' : 'reps'}`;
  }
  return plateLoaded(e) ? `${best} lb/side` : `${best} lb`;
}

// Run when order tracking is switched ON for an exercise that already has history: every saved
// session of it with no stored order gets one from its note (orderFromNote), and a session with no
// note or no position word counts as FIRST (the user's rule). Stored orders are never changed.
// Returns how many sessions were set each way.
function backfillOrders(id) {
  const counts = { first: 0, second: 0, third: 0 };
  for (const h of state.history) {
    if (!h.sets?.[id] || h.orders?.[id]) continue;
    const order = orderFromNote(h.notes?.[id]) || 'first';
    h.orders ||= {};
    h.orders[id] = order;
    counts[order]++;
  }
  return counts;
}

// Latest saved-session time (ms) per exercise id that has logged sets. Unfinished sets in today's
// session do not count, so the list does not reshuffle mid-workout.
function lastUsedTimes() {
  const times = {};
  for (const h of state.history) {
    const t = new Date(h.date).getTime();
    if (Number.isNaN(t)) continue;
    for (const [id, rows] of Object.entries(h.sets || {}))
      if (rows?.some((r) => r.logged) && !(times[id] >= t)) times[id] = t;
  }
  return times;
}

// Exercise list order: sort rank 1-10 first; blank ranks and equal ranks by most recently used;
// never-used exercises last, by name. Returns a new array.
function sortExercises(list) {
  const used = lastUsedTimes();
  return list
    .slice()
    .sort(
      (a, b) =>
        exerciseSort(a, b) ||
        (used[b.id] ?? -Infinity) - (used[a.id] ?? -Infinity) ||
        String(a.name).localeCompare(String(b.name)),
    );
}

// When a rotation member was last saved at an order position: the latest session date where it was
// logged at that position (-Infinity if never).
function lastAtOrder(id, order) {
  let t = -Infinity;
  for (const h of state.history)
    if (h.orders?.[id] === order && h.sets?.[id]?.some((s) => s.logged))
      t = Math.max(t, new Date(h.date).getTime() || -Infinity);
  return t;
}

// FIRST-rotation members of a body-part group, in list order.
function rotationMembers(category) {
  return sortExercises(
    state.exercises.filter(
      (e) => !e.archived && inFirstRotation(e) && groups(e).includes(category),
    ),
  );
}

// The member of a list whose latest saved session at `order` is oldest (never counts as oldest; ties
// follow the list order).
function leastRecentAt(members, order) {
  let next = members[0];
  for (const e of members) if (lastAtOrder(e.id, order) < lastAtOrder(next.id, order)) next = e;
  return next.id;
}

// The FIRST-rotation exercise due next in a body-part group: the one whose latest saved FIRST session is
// oldest (never done FIRST counts as oldest; ties follow the list order). null with fewer than 2 members.
function nextFirst(category) {
  const members = rotationMembers(category);
  if (members.length < 2) return null;
  return leastRecentAt(members, 'first');
}

// The FIRST-rotation exercise to do SECOND next: of the members other than NEXT FIRST, the one whose
// latest saved SECOND session is oldest (same tie rule). null with fewer than 2 members.
function nextSecond(category) {
  const first = nextFirst(category);
  if (!first) return null;
  return leastRecentAt(
    rotationMembers(category).filter((e) => e.id !== first),
    'second',
  );
}

// "NEXT FIRST" / "NEXT SECOND" badge after the exercise's name when it is due next in any of its groups.
function nextFirstBadge(e) {
  if (!inFirstRotation(e)) return '';
  if (groups(e).some((c) => nextFirst(c) === e.id))
    return ' <span class="nextfirst">NEXT FIRST</span>';
  if (groups(e).some((c) => nextSecond(c) === e.id))
    return ' <span class="nextfirst nextsecond">NEXT SECOND</span>';
  return '';
}

function lastInfo(id) {
  const h = recent(id)[0];
  if (h) {
    if (repsOnly(ex(id), h.sets[id])) return repsText(h.sets[id].filter((s) => s.logged));
    return h.sets[id]
      .filter((s) => s.logged)
      .map((s) => fmt(s))
      .join(' · ');
  }
  return ex(id)?.previous || 'No previous sets yet';
}

// Bodyweight sets (0 lb throughout) read as reps alone. On an assisted exercise 0 lb is a real load.
function repsOnly(e, rows) {
  return !assisted(e) && rows.length > 0 && rows.every((s) => !Number(s.weight));
}

const repCount = (s) => (s.repsL != null ? `${s.reps}/${s.repsL}` : `${s.reps}`);

function repsText(rows) {
  const text = rows.map(repCount).join(' · ');
  return text + (text === '1' ? ' rep' : ' reps');
}

// One exercise's sets as HTML, the same on every screen. Each .oneset moves to the next line whole.
// Plate-loaded: neighbouring sets with the same plates share one label ("8, 7, 6 × [45 + 25] / side").
function setsHtml(e, rows) {
  let parts;
  if (plateLoaded(e)) {
    const runs = [];
    for (const s of rows) {
      const plates = plateLabel(s);
      if (runs.at(-1)?.plates === plates) runs.at(-1).reps.push(repCount(s));
      else runs.push({ plates, reps: [repCount(s)] });
    }
    parts = runs.map((r) => `${r.reps.join(', ')} × [${r.plates}] / side`);
  } else if (repsOnly(e, rows)) parts = [repsText(rows)];
  else parts = rows.map((s) => fmt(s) + ' lb');
  return parts.map((p) => `<span class="oneset">${esc(p)}</span>`).join(' · ');
}

function fmt(s) {
  return s.repsL != null ? `${s.reps}/${s.repsL} × ${s.weight}` : `${s.reps} × ${s.weight}`;
}

// The training rule: 3-4 hard sets of 5-10 reps at one weight. Reaching the top of the range on every set
// means it is time to add weight.
const GO_UP_REPS = 10;
const GO_UP_MIN_SETS = 3;

// The session today's defaults come from: the newest one in the same position (order-tracked exercises),
// else the newest of any position.
function defaultsSession(id) {
  const rows = recent(id, tracksOrder(ex(id)) ? sessionOrder(id) : null);
  return rows[0] || recent(id)[0] || null;
}

// "Time to go up" (a message only; today's rows keep last time's weight and reps): when every logged set of that session (at least 3) was at one weight and reached
// 10+ reps (both sides for R/L exercises), returns {from, to, reps}: last weight, next weight (one
// increment up; per side for plate-loaded), the fewest reps done. Otherwise null.
function goUpCue(id) {
  const e = ex(id),
    h = defaultsSession(id),
    done = h?.sets[id]?.filter((s) => s.logged) || [];
  if (done.length < GO_UP_MIN_SETS) return null;
  const from = Number(done[0].weight) || 0;
  if (from <= 0 || done.some((s) => (Number(s.weight) || 0) !== from)) return null;
  // Assisted: one increment less help (not below 0).
  const step = assisted(e) ? -interval(e) : interval(e);
  const reps = done.map((s) =>
    Math.min(Number(s.reps) || 0, s.repsL == null ? Infinity : Number(s.repsL) || 0),
  );
  if (Math.min(...reps) < GO_UP_REPS) return null;
  // On the exercise's increment grid, like today's default rows (plate-loaded weights are per side).
  let to = from + step;
  if (!plateLoaded(e)) to = Math.round(to / interval(e)) * interval(e);
  return { from, to: Math.max(0, Math.round(to * 10) / 10), reps: Math.min(...reps) };
}

function lastDefaults(id) {
  const h = defaultsSession(id),
    prev = h?.sets[id]?.filter((s) => s.logged) || [];
  const e = ex(id);
  let number = e.id === 'e3' ? 225 : parseFloat(e.weight) || 0;
  if (prev.length)
    number = bestOf(
      e,
      prev.map((x) => Number(x.weight) || 0),
    );
  const inc = interval(e);
  if (!plateLoaded(e)) number = Math.round(number / inc) * inc;
  // Same weight and reps as last time, even when the go-up cue shows: the cue is only a message
  // (the user's choice, 2026-12-20).
  return {
    weight: number,
    reps: prev.map((x) => parseInt(x.reps, 10) || 8),
    repsL: prev.map((x) => (x.repsL == null ? null : parseInt(x.repsL, 10) || Number(x.reps) || 8)),
  };
}

function previousBenchmark(id) {
  const order = tracksOrder(ex(id)) ? sessionOrder(id) : null;
  const h = recent(id, order)[0] || recent(id)[0];
  const rows = h?.sets?.[id]?.filter((x) => x.logged) || [];
  if (!rows.length) return null;
  return {
    rows,
    top: bestOf(
      ex(id),
      rows.map((x) => Number(x.weight) || 0),
    ),
  };
}

function repProgress(id, benchmark) {
  const current = sets(id),
    prev = benchmark.rows,
    limit = Math.min(current.length, prev.length);
  let gained = 0,
    compared = 0,
    previousReps = 0,
    currentReps = 0;
  for (let i = 0; i < limit; i++) {
    const now = current[i],
      old = prev[i];
    // No credit for extra sets or lowered-weight sets; pair only matching positions.
    if (!now.logged || Number(now.weight) !== benchmark.top || Number(old.weight) !== benchmark.top)
      continue;
    compared++;
    const actual = Number(now.reps) || 0,
      prior = Number(old.reps) || 0;
    currentReps += actual;
    previousReps += prior;
    // On an exercise with separate left/right counts, require the weaker side to improve.
    if (now.repsL != null && old.repsL != null) {
      currentReps += Number(now.repsL) || 0;
      previousReps += Number(old.repsL) || 0;
    }
  }
  gained = currentReps - previousReps;
  return { gained, compared, currentReps, previousReps };
}

// Assess regressions only once each of the baseline's comparable sets is complete.
// More sets this session don't count. Lower weight is a warning only if the entire
// comparison range stays below the previous session's highest weight.
function regressionProgress(id, benchmark) {
  const now = sets(id),
    old = benchmark.rows,
    limit = Math.min(now.length, old.length);
  if (!limit || now.slice(0, limit).some((row) => !row.logged)) return null;
  const e = ex(id);
  const peak = bestOf(
    e,
    now.slice(0, limit).map((row) => Number(row.weight) || 0),
  );
  if (isStronger(e, benchmark.top, peak))
    return {
      type: 'weight',
      oldWeight: benchmark.top,
      newWeight: peak,
      compared: limit,
      assisted: assisted(e),
    };
  // Compare only matching positions where both sets use the baseline's top weight.
  // A lower-weight set earns no rep credit, and cannot cause a rep regression by itself.
  const rep = repProgress(id, benchmark);
  if (rep.compared > 0 && rep.gained < 0) return { type: 'reps', ...rep, weight: benchmark.top };
  return null;
}

function sets(id) {
  const e = ex(id),
    inc = interval(e);
  if (state.session.sets[id]) {
    for (const row of state.session.sets[id]) {
      if (!Number.isFinite(row.weight))
        row.weight = Math.round((parseFloat(row.weight) || 0) / inc) * inc;
      if (!Number.isFinite(row.reps)) row.reps = parseInt(row.reps, 10) || 8;
      if (repsRL(e)) {
        if (!Number.isFinite(row.repsL)) row.repsL = parseInt(row.repsL, 10) || row.reps;
      } else if (row.repsL != null) {
        row.repsL = null;
      }
    }
  }
  if (!state.session.sets[id]) {
    const d = lastDefaults(id),
      dual = repsRL(e);
    state.session.sets[id] = Array.from({ length: Math.max(d.reps.length, 3) }, (_, i) => ({
      weight: d.weight,
      reps: d.reps[i] ?? d.reps.at(-1) ?? 8,
      repsL: dual ? (d.repsL[i] ?? d.repsL.at(-1) ?? d.reps[i] ?? 8) : null,
      logged: false,
    }));
    if (plateLoaded(e)) {
      for (const row of state.session.sets[id]) {
        row.plates ||= fromWeight(row.weight);
        row.weight = plateTotal(row.plates);
      }
    }
    // Not saved here: just viewing an exercise must not upload. The rows are saved with the
    // first real edit (change/toggle/addSet/... all call save()); until then a pull may drop
    // them and they are simply rebuilt from the same defaults.
  }
  return state.session.sets[id];
}
