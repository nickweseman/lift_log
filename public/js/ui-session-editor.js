// Editing and deleting a saved session from History.

function findSession(id) {
  return state.history.find((h) => h.id === id);
}

function openEditSession(id) {
  editingSession = id;
  selected = null;
  adding = false;
  editingExercise = null;
  render();
  window.scrollTo(0, 0);
}

function cancelEditSession() {
  editingSession = null;
  render();
}

function sessionEditor() {
  const h = findSession(editingSession);
  if (!h) return '<div class="card">Session not found</div>';
  const d = new Date(h.date);
  const dateValue = Number.isNaN(d.getTime())
    ? ''
    : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `<div class="heading"><button class="back" onclick="cancelEditSession()" aria-label="Back">${icon('back')}</button><h2>Edit saved session</h2></div><div class="card"><div class="fieldlabel">Date</div><input class="field" type="date" id="editSessionDate" value="${dateValue}"><div class="fieldlabel" style="margin-top:14px">Workout category</div><select class="select" id="editSessionCategory">${CATS.map((c) => `<option ${h.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select><div class="fieldlabel" style="margin-top:14px">Overall session notes</div><textarea class="field" id="editSessionNote" rows="3" placeholder="Optional overall notes for this workout" onchange="updateHistorySessionNote(this.value)">${esc(h.sessionNote || '')}</textarea></div><div class="section">Saved working sets</div>${Object.entries(
    h.sets || {},
  )
    .map(
      ([id, arr]) =>
        `<div class="card"><div class="row"><b class="grow">${exerciseTitle(ex(id), id)}</b><button class="btn danger small" onclick="removeSessionExercise('${id}')">Remove</button></div><div class="sethead ${plateLoaded(ex(id)) ? 'plate-row' : ''}"><span>Set</span><span>${plateLoaded(ex(id)) ? 'Plates per side' : 'Weight (lb)'}</span><span>${arr.some((x) => x.repsL != null) ? 'Reps R / L' : 'Reps'}</span><span></span></div>${arr.map((x, i) => `<div class="setrow ${plateLoaded(ex(id)) ? 'plate-row' : ''}"><span class="setnumber">${i + 1}</span>${plateLoaded(ex(id)) ? `<button class="plate-picker" onclick="openPlatePicker('${id}',${i},true)"><strong>${esc(plateLabel(x))}</strong><small>${esc(x.weight)} lb per side</small></button>` : historyStepper(id, i, 'weight', x.weight, interval(ex(id) || {}))}<div>${x.repsL != null ? historyStepper(id, i, 'reps', x.reps, 1) + historyStepper(id, i, 'repsL', x.repsL, 1) : historyStepper(id, i, 'reps', x.reps, 1)}</div><button class="logged remove" aria-label="Remove set ${i + 1}" onclick="removeHistorySet('${id}',${i})">${icon('trash')}</button></div>`).join('')}<button class="btn subtle small" onclick="addHistorySet('${id}')">${icon('plus')}Add set</button>${tracksOrder(ex(id) || { name: '' }) ? `<div class="fieldlabel" style="margin-top:12px">Exercise order</div><select class="select" onchange="updateHistoryOrder('${id}',this.value)">${ORDERS.map((o) => `<option value="${o}" ${(h.orders?.[id] || DEFAULT_ORDER) === o ? 'selected' : ''}>${orderLabel(o)}</option>`).join('')}</select>` : ''}<div class="fieldlabel" style="margin-top:12px">Notes</div><textarea class="field" rows="2" onchange="updateHistoryNote('${id}',this.value)">${esc(h.notes?.[id] || '')}</textarea></div>`,
    )
    .join(
      '',
    )}<div class="actions"><button class="btn" onclick="saveSessionEdit()">Save &amp; close</button><button class="btn subtle" onclick="cancelEditSession()">Close</button></div><button class="btn danger full" onclick="deleteSession('${h.id}')">Delete entire session</button><p class="tiny">Adjustments save to your device and sync automatically. Previous-session benchmarks update from your edited records.</p>`;
}

function historyStepper(id, i, k, value, delta) {
  return `<div class="stepper"><button onclick="changeHistorySet('${id}',${i},'${k}',-${delta})">−</button><strong>${Number(value) || 0}</strong><button onclick="changeHistorySet('${id}',${i},'${k}',${delta})">+</button></div>`;
}

function changeHistorySet(id, i, k, delta) {
  const row = findSession(editingSession)?.sets?.[id]?.[i];
  if (!row) return;
  row[k] = Math.max(0, Math.round((Number(row[k] || 0) + delta) * 100) / 100);
  save();
  render();
}

function addHistorySet(id) {
  const rows = findSession(editingSession)?.sets?.[id];
  if (!rows) return;
  const last = rows.at(-1);
  rows.push({ ...structuredClone(last || { weight: 0, reps: 8, repsL: null }), logged: true });
  save();
  render();
}

function removeHistorySet(id, i) {
  const h = findSession(editingSession);
  if (!h?.sets?.[id]) return;
  h.sets[id].splice(i, 1);
  if (!h.sets[id].length) delete h.sets[id];
  save();
  render();
}

function removeSessionExercise(id) {
  const h = findSession(editingSession);
  if (!h || !confirm('Remove this exercise and its sets from this saved session?')) return;
  delete h.sets[id];
  delete h.notes?.[id];
  delete h.orders?.[id];
  save();
  render();
}

function updateHistoryNote(id, value) {
  const h = findSession(editingSession);
  if (!h) return;
  h.notes ||= {};
  h.notes[id] = value;
  save();
}

function updateHistorySessionNote(value) {
  const h = findSession(editingSession);
  if (!h) return;
  const sn = String(value || '').trim();
  if (sn) h.sessionNote = sn;
  else delete h.sessionNote;
  save();
}

function updateHistoryOrder(id, value) {
  const h = findSession(editingSession);
  if (!h) return;
  h.orders ||= {};
  h.orders[id] = value;
  save();
  render();
}

function saveSessionEdit() {
  const h = findSession(editingSession);
  if (!h) return;
  const val = $('editSessionDate').value;
  if (!val) {
    toast('Select a date');
    return;
  }
  h.date = new Date(val + 'T12:00:00').toISOString();
  h.category = $('editSessionCategory').value;
  const sn = ($('editSessionNote')?.value || '').trim();
  if (sn) h.sessionNote = sn;
  else delete h.sessionNote;
  state.history.sort((a, b) => new Date(b.date) - new Date(a.date));
  save();
  editingSession = null;
  render();
  toast('Saved session updated');
}

function deleteSession(id) {
  const h = findSession(id);
  if (
    !h ||
    !confirm(`Permanently delete the saved workout from ${date(h.date)}?\n\nThis cannot be undone.`)
  )
    return;
  state.history = state.history.filter((x) => x.id !== id);
  editingSession = null;
  save();
  render();
  toast('Session deleted');
}
