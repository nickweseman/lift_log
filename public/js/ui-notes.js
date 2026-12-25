// Notes screen: overall session notes (outside History) and per-gym / equipment notes.

let notesTab = 'sessions', // 'sessions' | 'gyms'
  notesCatFilter = 'all',
  selectedGym = null,
  addingGym = false,
  editingGym = null,
  addingEquip = false,
  editingEquip = null;

function gymList() {
  return state.gyms || [];
}

function findGym(id) {
  return gymList().find((g) => g.id === id);
}

function setNotesTab(tab) {
  notesTab = tab;
  selectedGym = null;
  addingGym = false;
  editingGym = null;
  addingEquip = false;
  editingEquip = null;
  render();
  window.scrollTo(0, 0);
}

function setNotesCatFilter(cat) {
  notesCatFilter = cat;
  render();
}

function notesView() {
  if (addingGym) return gymForm();
  if (editingGym) return gymForm(findGym(editingGym));
  if (selectedGym) return gymDetail();
  const sessionNoteCount =
    state.history.filter((h) => (h.sessionNote || '').trim()).length +
    ((state.session.sessionNote || '').trim() ? 1 : 0);
  const gymCount = gymList().length;
  return `<div class="grid notes-tabs"><button class="group ${notesTab === 'sessions' ? 'active' : ''}" onclick="setNotesTab('sessions')"><strong>Session notes</strong><span>${sessionNoteCount} note${sessionNoteCount === 1 ? '' : 's'}</span></button><button class="group ${notesTab === 'gyms' ? 'active' : ''}" onclick="setNotesTab('gyms')"><strong>Gyms &amp; equipment</strong><span>${gymCount} gym${gymCount === 1 ? '' : 's'}</span></button></div>${notesTab === 'gyms' ? gymsTab() : sessionNotesTab()}`;
}

function sessionNotesTab() {
  const filters = ['all', ...CATS];
  const filterBar = `<div class="scroll">${filters
    .map(
      (c) =>
        `<button class="chip ${notesCatFilter === c ? 'active' : ''}" onclick="setNotesCatFilter('${esc(c)}')">${c === 'all' ? 'All' : esc(c)}</button>`,
    )
    .join('')}</div>`;
  const currentNote = (state.session.sessionNote || '').trim();
  const showCurrent =
    currentNote && (notesCatFilter === 'all' || state.category === notesCatFilter);
  const currentCard = showCurrent
    ? `<div class="card note-card current-note"><div class="row"><div class="grow"><div class="tag">Today · In progress</div><div class="tiny">${esc(state.category || 'No body part chosen')}</div></div><button class="btn subtle small" onclick="go('today')">Today</button></div><div class="note-body">${esc(currentNote)}</div></div>`
    : '';
  const items = state.history.filter(
    (h) =>
      (h.sessionNote || '').trim() && (notesCatFilter === 'all' || h.category === notesCatFilter),
  );
  const cards = items
    .map(
      (h) =>
        `<div class="card note-card"><div class="row"><div class="grow"><b>${date(h.date)}</b><div class="tiny">${esc(h.category || 'Workout')}</div></div><button class="btn subtle small" onclick="openEditSession('${h.id}')">Edit</button></div><div class="note-body">${esc(h.sessionNote)}</div></div>`,
    )
    .join('');
  const empty =
    !showCurrent && !items.length
      ? emptyState(
          'note',
          notesCatFilter === 'all'
            ? 'No overall session notes yet. Add one on the Today screen during a workout, or tap Edit on any past session in History.'
            : `No session notes for ${esc(notesCatFilter)} yet.`,
        )
      : '';
  return `${filterBar}<div class="section">Overall session notes</div>${currentCard}${cards}${empty}`;
}

function gymsTab() {
  const gyms = gymList();
  const list = gyms.length
    ? '<div class="list">' +
      gyms
        .map((g) => {
          const count = (g.equipment || []).length;
          const preview = (g.notes || '').trim();
          return `<button class="ex" onclick="openGym('${g.id}')"><div class="grow"><div class="exname">${esc(g.name)}</div>${preview ? `<div class="exsmall">${esc(preview)}</div>` : ''}</div><span class="pill">${count} item${count === 1 ? '' : 's'}</span>${icon('chevron')}</button>`;
        })
        .join('') +
      '</div>'
    : emptyState(
        'dumbbell',
        'No gyms added yet. Add a Planet Fitness location to keep notes on that gym and its specific equipment.',
      );
  return `<div class="section">Your gyms</div>${list}<button class="btn full" onclick="openAddGym()">${icon('plus')}Add gym</button>`;
}

function openGym(id) {
  selectedGym = id;
  addingGym = false;
  editingGym = null;
  addingEquip = false;
  editingEquip = null;
  render();
  window.scrollTo(0, 0);
}

function closeGym() {
  selectedGym = null;
  addingEquip = false;
  editingEquip = null;
  render();
  window.scrollTo(0, 0);
}

function openAddGym() {
  addingGym = true;
  editingGym = null;
  render();
  window.scrollTo(0, 0);
}

function openEditGym(id) {
  editingGym = id;
  addingGym = false;
  render();
  window.scrollTo(0, 0);
}

function closeGymForm() {
  addingGym = false;
  editingGym = null;
  render();
}

function gymForm(g = null) {
  return `<div class="heading"><button class="back" onclick="closeGymForm()" aria-label="Back">${icon('back')}</button><h2>${g ? 'Edit gym' : 'Add gym'}</h2></div><form class="card addform" onsubmit="saveGym(event)"><div><div class="fieldlabel">Gym name</div><input class="field" id="gymName" placeholder="e.g. Durham / Scott, Home PF" maxlength="80" required autocomplete="off" value="${esc(g?.name || '')}"></div><div><div class="fieldlabel">General gym notes (optional)</div><textarea class="field" id="gymNotes" rows="3" placeholder="Parking, hours, crowd levels, layout…">${esc(g?.notes || '')}</textarea></div><div class="actions"><button class="btn" type="submit">${g ? 'Save changes' : 'Add gym'}</button><button class="btn subtle" type="button" onclick="closeGymForm()">Cancel</button></div>${g ? `<button class="btn danger full" type="button" onclick="deleteGym('${g.id}')">Delete gym</button>` : ''}</form>`;
}

function saveGym(event) {
  event.preventDefault();
  const name = ($('gymName')?.value || '').trim();
  if (!name) {
    toast('Enter a gym name');
    return;
  }
  const notes = ($('gymNotes')?.value || '').trim();
  state.gyms ||= [];
  if (editingGym) {
    const g = findGym(editingGym);
    if (!g) return;
    g.name = name;
    g.notes = notes;
    editingGym = null;
    save();
    render();
    toast('Gym updated');
    return;
  }
  const id = 'gym-' + crypto.randomUUID();
  state.gyms.push({ id, name, notes, equipment: [] });
  addingGym = false;
  selectedGym = id;
  save();
  render();
  window.scrollTo(0, 0);
  toast('Gym added');
}

function deleteGym(id) {
  const g = findGym(id);
  if (!g || !confirm(`Delete ${g.name} and all its equipment notes?`)) return;
  state.gyms = gymList().filter((x) => x.id !== id);
  editingGym = null;
  selectedGym = null;
  addingEquip = false;
  editingEquip = null;
  save();
  render();
  toast('Gym deleted');
}

function updateGymNote(id, value) {
  const g = findGym(id);
  if (!g) return;
  g.notes = value;
  save();
}

// Full equipment list for the dropdown: active exercises, known/used machine lines, and any custom
// equipment previously added to gyms.
function equipmentCatalog() {
  const sortCI = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' });
  const exSet = new Set();
  for (const e of state.exercises) if (!e.archived) exSet.add(fullName(e));
  const exercises = [...exSet].sort(sortCI);

  const machSet = new Set(KNOWN_MACHINES);
  for (const e of state.exercises) if (e.machine) machSet.add(e.machine);
  for (const x of exSet) machSet.delete(x);
  const machines = [...machSet].sort(sortCI);

  const customSet = new Set();
  for (const g of gymList()) {
    for (const q of g.equipment || []) {
      if (q.name && !exSet.has(q.name) && !machSet.has(q.name)) customSet.add(q.name);
    }
  }
  const custom = [...customSet].sort(sortCI);
  return { exercises, machines, custom };
}

function equipmentSelectHtml(selectedValue = '') {
  const { exercises, machines, custom } = equipmentCatalog();
  const known = new Set([...exercises, ...machines, ...custom]);
  const isCustom = selectedValue === '__other__' || (selectedValue && !known.has(selectedValue));
  const selVal = isCustom ? '__other__' : selectedValue;
  const opt = (v) =>
    `<option value="${esc(v)}" ${selVal === v ? 'selected' : ''}>${esc(v)}</option>`;
  return `<select class="select" id="equipSelect" onchange="onEquipSelectChange(this.value)"><option value="" ${!selVal ? 'selected' : ''}>Choose equipment…</option>${exercises.length ? `<optgroup label="Exercises">${exercises.map(opt).join('')}</optgroup>` : ''}${machines.length ? `<optgroup label="Machine lines">${machines.map(opt).join('')}</optgroup>` : ''}${custom.length ? `<optgroup label="Custom equipment">${custom.map(opt).join('')}</optgroup>` : ''}<option value="__other__" ${selVal === '__other__' ? 'selected' : ''}>＋ Add other equipment…</option></select><div id="customEquipWrap" class="${isCustom ? '' : 'hide'}" style="margin-top:10px"><div class="fieldlabel">New equipment name</div><input class="field" id="customEquipName" placeholder="e.g. Smith machine, Cable tower" maxlength="85" autocomplete="off" value="${isCustom && selectedValue !== '__other__' ? esc(selectedValue) : ''}"></div>`;
}

function onEquipSelectChange(val) {
  const wrap = $('customEquipWrap');
  if (wrap) wrap.className = val === '__other__' ? '' : 'hide';
  if (val === '__other__') $('customEquipName')?.focus();
}

function openAddEquip() {
  addingEquip = true;
  editingEquip = null;
  render();
}

function openEditEquip(eqId) {
  editingEquip = eqId;
  addingEquip = false;
  render();
}

function closeEquipForm() {
  addingEquip = false;
  editingEquip = null;
  render();
}

function equipNoteForm(g) {
  const item = editingEquip ? (g.equipment || []).find((q) => q.id === editingEquip) : null;
  return `<form class="card addform" onsubmit="saveEquipNote(event)"><div><div class="fieldlabel">Equipment</div>${equipmentSelectHtml(item?.name || '')}</div><div><div class="fieldlabel">Equipment notes (optional)</div><textarea class="field" id="equipNoteText" rows="3" placeholder="Seat setting, weight feel, broken pin, machine model…">${esc(item?.notes || '')}</textarea></div><div class="actions"><button class="btn" type="submit">${item ? 'Save changes' : 'Add equipment'}</button><button class="btn subtle" type="button" onclick="closeEquipForm()">Cancel</button></div></form>`;
}

function saveEquipNote(event) {
  event.preventDefault();
  const g = findGym(selectedGym);
  if (!g) return;
  const picked = $('equipSelect')?.value || '';
  const name = picked === '__other__' ? ($('customEquipName')?.value || '').trim() : picked.trim();
  if (!name) {
    toast(picked === '__other__' ? 'Enter an equipment name' : 'Choose equipment');
    return;
  }
  const notes = ($('equipNoteText')?.value || '').trim();
  g.equipment ||= [];
  if (editingEquip) {
    const item = g.equipment.find((q) => q.id === editingEquip);
    if (!item) return;
    item.name = name;
    item.notes = notes;
    editingEquip = null;
    save();
    render();
    toast('Equipment updated');
    return;
  }
  g.equipment.push({ id: 'eq-' + crypto.randomUUID(), name, notes });
  addingEquip = false;
  save();
  render();
  toast('Equipment added');
}

function deleteEquipNote(eqId) {
  const g = findGym(selectedGym);
  const item = (g?.equipment || []).find((q) => q.id === eqId);
  if (!g || !item || !confirm(`Remove ${item.name} from ${g.name}?`)) return;
  g.equipment = g.equipment.filter((q) => q.id !== eqId);
  if (editingEquip === eqId) editingEquip = null;
  save();
  render();
  toast('Equipment removed');
}

function gymDetail() {
  const g = findGym(selectedGym);
  if (!g) return '<div class="card">Gym not found</div>';
  const items = g.equipment || [];
  const formOpen = addingEquip || editingEquip;
  return `<div class="heading"><button class="back" onclick="closeGym()" aria-label="Back">${icon('back')}</button><h2>${esc(g.name)}</h2><button class="btn subtle small" onclick="openEditGym('${g.id}')">Edit</button></div><div class="section">General gym notes</div><textarea class="field" id="gymGeneralNote" rows="2" placeholder="Parking, hours, crowd levels, layout…" oninput="updateGymNote('${g.id}', this.value)">${esc(g.notes || '')}</textarea><div class="section">Equipment <span class="pill">${items.length}</span></div>${formOpen ? equipNoteForm(g) : `<button class="btn full" style="margin-bottom:10px" onclick="openAddEquip()">${icon('plus')}Add equipment</button>`}${
    items.length
      ? items
          .map(
            (q) =>
              `<div class="card note-card"><div class="row"><b class="grow">${esc(q.name)}</b><button class="btn subtle small" onclick="openEditEquip('${q.id}')">Edit</button><button class="btn danger small iconbtn" onclick="deleteEquipNote('${q.id}')" aria-label="Remove ${esc(q.name)}">${icon('trash')}</button></div>${(q.notes || '').trim() ? `<div class="note-body">${esc(q.notes)}</div>` : ''}</div>`,
          )
          .join('')
      : emptyState(
          'dumbbell',
          'No equipment listed for this gym yet. Tap above to pick from your equipment list or add a custom piece.',
        )
  }`;
}
