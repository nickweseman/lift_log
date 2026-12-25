// Today screen: body-part picker, exercise list, today's logged sets, training rules, finishing a workout.

function groupCount(c) {
  return state.exercises.filter((e) => !e.archived && groups(e).includes(c)).length;
}

function setCat(c) {
  state.category = c;
  save();
  render();
}

function go(p) {
  page = p;
  if (p === 'history') historyShown = HISTORY_PAGE; // each visit starts at the newest page
  selected = null;
  adding = false;
  editingExercise = null;
  editingSession = null;
  selectedGym = null;
  addingGym = false;
  editingGym = null;
  addingEquip = false;
  editingEquip = null;
  if (p === 'settings') {
    codeEntryOpen = false; // Settings opens on the saved-code view, with no old message
    codeMsg = null;
  }
  render();
  window.scrollTo(0, 0);
}

function openEx(id) {
  adding = false;
  editingExercise = null;
  selected = id;
  render();
  window.scrollTo(0, 0);
}

function warmupSteps(steps) {
  return `<div class="steps">${steps.map((s) => `<div>${s.map((x) => `<span>${x}</span>`).join('')}</div>`).join('')}</div>`;
}

function rules() {
  return `<div class="section">Training rules</div><div class="card"><div class="rules"><div class="tag">Warm-up</div><b>First main exercise</b>${warmupSteps(
    [
      ['10 reps', '@ 25%', '30 sec rest'],
      ['5 reps', '@ 50%', '30–60 sec rest'],
      ['3 reps', '@ 75%', '60–90 sec rest'],
    ],
  )}<b>Related exercises</b>${warmupSteps([['5 reps', '@ 50%', '30–60 sec rest']])}<div class="muted">Then begin working sets.</div><div class="line"></div><div class="tag">Working sets</div>Do <b>3–4 hard sets</b> with the same weight, staying within <b>5–10 reps</b>. Stop when your last set reaches 5 reps, or when the 6th rep is such a grind that you’re pretty sure another set would fall below 5 reps.</div></div>`;
}

function catPicker() {
  return `<div class="section">Which body part are we working out today?</div><div class="grid">${CATS.map((c) => `<button class="group ${state.category === c ? 'active' : ''}" onclick="setCat('${c}')"><strong>${c}</strong><span>${groupCount(c)} exercise${groupCount(c) === 1 ? '' : 's'}</span></button>`).join('')}</div>`;
}

function listing() {
  const matches = sortExercises(
    state.exercises.filter((e) => !e.archived && groups(e).includes(state.category)),
  );
  return `<div class="section">${esc(state.category || 'Choose a body part')} ${state.category ? '<span class="tiny">· ' + matches.length + (matches.length === 1 ? ' exercise' : ' exercises') + '</span>' : ''}</div>${
    !state.category
      ? emptyState(
          'dumbbell',
          'Choose one of the four body-part groups above to see its compatible exercises.',
        )
      : '<div class="list prlist">' +
        matches
          .map(
            (e) =>
              `<button class="ex" onclick="openEx('${e.id}')"><div class="grow"><div class="exname">${exerciseTitle(e)}${nextFirstBadge(e)}</div><div class="exsmall">Last: ${esc(lastInfo(e.id))}</div></div><span class="pill" title="Best logged (PR)"${bestLabel(e) === '—' ? ' data-empty' : ''}>${esc(bestLabel(e))}</span>${icon('chevron')}</button>`,
          )
          .join('') +
        `</div><button class="btn subtle full" onclick="openAdd()">${icon('plus')}Add exercise</button>`
  }`;
}

function todaysLogged() {
  const entries = Object.entries(state.session.sets || {})
    .map(([id, rows]) => ({ id, rows: rows.filter((r) => r.logged) }))
    .filter((x) => x.rows.length);
  if (!entries.length) return '';
  return `<div class="section">Today’s logged exercises <span class="tiny">· ${loggedCount()} set${loggedCount() === 1 ? '' : 's'}</span></div><div class="card logged-today-list">${entries.map(({ id, rows }) => `<div class="today-entry"><div class="today-entry-copy"><b>${exerciseTitle(ex(id), id)}</b><div class="tiny">${setsHtml(ex(id), rows)}</div>${tracksOrder(ex(id) || { name: '' }) ? `<div class="tiny">${orderLabel(sessionOrder(id))}</div>` : ''}</div><button class="btn subtle small" onclick="openEx('${id}')" aria-label="Edit today's ${esc(fullName(ex(id)) || id)} sets">Edit</button></div>`).join('')}</div><p class="tiny">Tap Edit to adjust weights or reps, check or uncheck sets, or add or remove sets. All edits sync automatically.</p>`;
}

function savedToday() {
  const today = new Date().toDateString();
  const matches = state.history.filter((h) => new Date(h.date).toDateString() === today);
  if (!matches.length) return '';
  return `<div class="section">Saved earlier today <span class="pill">${matches.length}</span></div>${matches
    .map(
      (h) =>
        `<div class="card saved-today"><div class="row"><div class="grow"><b>${esc(h.category || 'Workout')}</b><div class="tiny">${Object.values(h.sets || {}).flat().length} saved sets</div></div><button class="btn subtle small" onclick="openEditSession('${h.id}')">Edit session</button></div>${h.sessionNote ? `<div class="session-note-box">${esc(h.sessionNote)}</div>` : ''}${Object.entries(
          h.sets || {},
        )
          .map(
            ([id, arr]) =>
              `<div class="today-entry"><div class="today-entry-copy"><b>${exerciseTitle(ex(id), id)}</b><div class="tiny">${setsHtml(ex(id), arr)}</div></div></div>`,
          )
          .join('')}</div>`,
    )
    .join('')}`;
}

// Shown on Today while the cloud refuses saves, so it is never mistaken for a short offline spell.
function syncWarning() {
  if (!refused) return '';
  return `<div class="card syncwarn"><b>Not syncing to the cloud</b><p class="desc">${refused === 413 ? 'Your data is over the 5 MB cloud limit.' : refused === 401 ? 'The sync code is missing or wrong: enter it in Settings.' : `The cloud refused the save (error ${refused}).`} Everything is still saved on this phone. Export JSON from Settings as a backup.</p></div>`;
}

function setSessionNote(v) {
  state.session.sessionNote = v;
  save();
}

function sessionNoteBlock() {
  return `<div class="section">Session notes</div><textarea class="field" id="sessionNote" rows="2" placeholder="Overall notes for today’s workout (energy, gym, how it felt…)" oninput="setSessionNote(this.value)">${esc(state.session.sessionNote || '')}</textarea>`;
}

function home() {
  return `${syncWarning()}${todaysLogged()}${savedToday()}${catPicker()}${listing()}${sessionNoteBlock()}${rules()}<button class="btn full finish ${loggedCount() ? '' : 'subtle'}" onclick="finish()">Save &amp; finish this session</button>`;
}

function finish() {
  if (!loggedCount()) {
    toast('Log at least one working set first');
    return;
  }
  const recorded = {};
  for (const [id, s] of Object.entries(state.session.sets)) {
    if (s.some((x) => x.logged)) recorded[id] = structuredClone(s.filter((x) => x.logged));
  }
  // Store the position of every order-tracked exercise explicitly, including the untapped default
  // (SECOND / AFTER), so a saved session never depends on how a missing order is read later.
  const orders = structuredClone(state.session.orders || {});
  for (const id of Object.keys(recorded)) if (tracksOrder(ex(id))) orders[id] = sessionOrder(id);
  const sessionNote = (state.session.sessionNote || '').trim();
  state.history.unshift({
    id: crypto.randomUUID(),
    date: new Date().toISOString(),
    category: state.category,
    sets: recorded,
    orders,
    notes: structuredClone(state.session.notes),
    ...(sessionNote ? { sessionNote } : {}),
  });
  state.session = fresh().session;
  state.category = null;
  save();
  go('history');
  toast('Workout saved');
}
