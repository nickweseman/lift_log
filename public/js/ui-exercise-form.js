// Add, edit and delete (archive) an exercise.

let adding = false,
  editingExercise = null,
  editingSession = null;

function openAdd() {
  adding = true;
  editingExercise = null;
  selected = null;
  render();
  window.scrollTo(0, 0);
}

function cancelAdd() {
  adding = false;
  editingExercise = null;
  render();
}

function addExerciseForm() {
  const group = state.category || 'Other';
  return `<div class="heading"><button class="back" onclick="cancelAdd()" aria-label="Back">${icon('back')}</button><h2>Add exercise</h2></div><p class="desc">Just name it and choose its workout group. Defaults: 5 lb steps, three working sets, 8 reps. You can change increments later.</p><form class="card addform" onsubmit="createExercise(event)"><div><div class="fieldlabel">Exercise name</div><input class="field" id="newExerciseName" placeholder="e.g. Pec deck" maxlength="85" required autocomplete="off" autofocus></div><div><div class="fieldlabel">Machine (optional)</div><input class="field" id="newMachine" list="machineList" placeholder="e.g. Hammer Strength" maxlength="40" autocomplete="off">${machineOptions()}</div><div><div class="fieldlabel">Available in these groups</div><div class="checks">${CATS.map((c) => `<label class="checkopt"><input type="checkbox" name="newGroup" value="${esc(c)}" ${c === group ? 'checked' : ''}>${esc(c)}</label>`).join('')}</div></div><div><div class="fieldlabel">Sort order (optional)</div><select class="select" id="newSortOrder"><option value="" selected>Blank — show after ranked exercises</option>${Array.from({ length: 10 }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('')}</select><p class="tiny">1 shows first; 10 shows last among ranked exercises. Blank or equal ranks: most recently used first. Applies to every assigned group.</p></div><div><div class="fieldlabel">Progress chart</div><select class="select" id="newChartMetric"><option value="weight" selected>Weight-based (default)</option><option value="reps">Rep-based (best set)</option></select></div><label class="checkopt"><input type="checkbox" id="newPlateLoaded"> <span><b>Plate loaded</b><small>Pick plates per side</small></span></label><label class="checkopt"><input type="checkbox" id="newAssisted"> <span><b>Assisted</b><small>Less weight = stronger, like assisted pull-ups</small></span></label><label class="checkopt"><input type="checkbox" id="newRepsRL"> <span><b>Reps R/L</b><small>Separate right and left rep counts</small></span></label><label class="checkopt"><input type="checkbox" id="newTrackOrder"> <span><b>Track order</b><small>FIRST, SECOND, THIRD / AFTER, like the chest presses</small></span></label><label class="checkopt"><input type="checkbox" id="newFirstRotation"> <span><b>FIRST rotation</b><small>Badge the one done FIRST least recently; turns on Track order</small></span></label><button class="btn full" type="submit">Add exercise</button></form>`;
}

// Suggestions for the Machine field: the usual lines plus any machine already used.
function machineOptions() {
  const names = new Set(KNOWN_MACHINES);
  for (const e of state.exercises) if (e.machine) names.add(e.machine);
  return `<datalist id="machineList">${[...names].map((m) => `<option value="${esc(m)}">`).join('')}</datalist>`;
}

function readSortOrder(id) {
  const value = $(id).value;
  return value === '' ? null : Number(value);
}

function createExercise(event) {
  event.preventDefault();
  const name = $('newExerciseName').value.trim(),
    groupsSelected = [...document.querySelectorAll('input[name="newGroup"]:checked')].map(
      (el) => el.value,
    );
  if (!name) {
    toast('Enter an exercise name');
    return;
  }
  if (!groupsSelected.length) {
    toast('Choose at least one group');
    return;
  }
  const id = 'custom-' + crypto.randomUUID();
  state.exercises.push({
    id,
    name,
    groups: groupsSelected,
    group: groupsSelected[0],
    weight: '0',
    notes: '',
    previous: '',
    increment: 5,
    chartMetric: $('newChartMetric').value === 'reps' ? 'reps' : 'weight',
    plateLoaded: $('newPlateLoaded').checked,
    repsRL: $('newRepsRL').checked,
    assisted: $('newAssisted').checked,
    machine: $('newMachine').value.trim(),
    trackOrder: $('newTrackOrder').checked || $('newFirstRotation').checked,
    firstRotation: $('newFirstRotation').checked,
    sortOrder: readSortOrder('newSortOrder'),
  });
  save();
  adding = false;
  selected = id;
  render();
  window.scrollTo(0, 0);
  toast('Exercise added');
}

function openEditExercise(id) {
  editingExercise = id;
  adding = false;
  selected = null;
  render();
  window.scrollTo(0, 0);
}

function editExerciseForm() {
  const e = ex(editingExercise);
  if (!e) return '<div class="card">Exercise not found</div>';
  return `<div class="heading"><button class="back" onclick="cancelEditExercise()" aria-label="Back">${icon('back')}</button><h2>Edit exercise</h2></div><form class="card" onsubmit="updateExercise(event)"><label class="fieldlabel">Exercise name</label><input class="field" id="editExName" maxlength="85" required value="${esc(e.name)}"><label class="fieldlabel" style="margin-top:16px;display:block">Machine (optional)</label><input class="field" id="editMachine" list="machineList" placeholder="e.g. Hammer Strength" maxlength="40" autocomplete="off" value="${esc(e.machine || '')}">${machineOptions()}<div class="fieldlabel" style="margin-top:16px">Available in these groups</div><div class="checks">${CATS.map((c) => `<label class="checkopt"><input type="checkbox" name="editGroup" value="${esc(c)}" ${groups(e).includes(c) ? 'checked' : ''}>${esc(c)}</label>`).join('')}</div><div class="fieldlabel" style="margin-top:16px">Sort order (optional)</div><select class="select" id="editSortOrder"><option value="" ${sortRank(e) == null ? 'selected' : ''}>Blank — show after ranked exercises</option>${Array.from({ length: 10 }, (_, i) => `<option value="${i + 1}" ${sortRank(e) === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select><p class="tiny">Rank applies in every group. Blank or equal ranks: most recently used first; never-used ones last.</p><div class="fieldlabel" style="margin-top:16px">Default weight increment</div><select class="select" id="editIncrement"><option value="5" ${interval(e) === 5 ? 'selected' : ''}>5 lb</option><option value="2.5" ${interval(e) === 2.5 ? 'selected' : ''}>2.5 lb</option></select><div class="fieldlabel" style="margin-top:16px">Progress chart &amp; Best</div><select class="select" id="editChartMetric"><option value="weight" ${chartMetric(e) === 'weight' ? 'selected' : ''}>Weight-based (default)</option><option value="reps" ${chartMetric(e) === 'reps' ? 'selected' : ''}>Rep-based (best set)</option></select><label class="checkopt" style="margin-top:16px"><input type="checkbox" id="editPlateLoaded" ${plateLoaded(e) ? 'checked' : ''}> <span><b>Plate loaded</b><small>Choose plates per side</small></span></label><label class="checkopt" style="margin-top:10px"><input type="checkbox" id="editAssisted" ${assisted(e) ? 'checked' : ''}> <span><b>Assisted</b><small>Less weight = stronger (PRs, badge, go-up cue)</small></span></label><label class="checkopt" style="margin-top:10px"><input type="checkbox" id="editRepsRL" ${repsRL(e) ? 'checked' : ''}> <span><b>Reps R/L</b><small>Separate right and left rep counts</small></span></label><label class="checkopt" style="margin-top:10px"><input type="checkbox" id="editTrackOrder" ${tracksOrder(e) ? 'checked' : ''}> <span><b>Track order</b><small>FIRST, SECOND, THIRD / AFTER</small></span></label>${tracksOrder(e) ? '' : '<p class="tiny">Turning this on sorts past sessions by their notes: 1st → FIRST; 2nd → SECOND; 3rd, 4th, last → THIRD / AFTER; no note → FIRST. Fix any one in History → Edit.</p>'}<label class="checkopt" style="margin-top:10px"><input type="checkbox" id="editFirstRotation" ${inFirstRotation(e) ? 'checked' : ''}> <span><b>FIRST rotation</b><small>Badge the one done FIRST least recently; turns on Track order</small></span></label><div class="fieldlabel" style="margin-top:16px">Exercise notes</div><textarea class="field" id="editExNotes" rows="3">${esc(e.notes || '')}</textarea><div class="actions"><button class="btn" type="submit">Save changes</button><button class="btn subtle" type="button" onclick="cancelEditExercise()">Cancel</button></div><button class="btn danger full" type="button" onclick="deleteExercise('${e.id}')">Delete exercise</button><p class="tiny">Deleting hides this exercise from workout groups but preserves its past session records.</p></form>`;
}

function cancelEditExercise() {
  editingExercise = null;
  render();
}

function updateExercise(event) {
  event.preventDefault();
  const e = ex(editingExercise);
  if (!e) return;
  const name = $('editExName').value.trim();
  const list = [...document.querySelectorAll('input[name="editGroup"]:checked')].map(
    (x) => x.value,
  );
  if (!name || !list.length) {
    toast('Enter a name and select a group');
    return;
  }
  const wasTrackingOrder = tracksOrder(e),
    wasInRotation = inFirstRotation(e);
  e.name = name;
  e.groups = list;
  e.group = list[0];
  e.increment = Number($('editIncrement').value);
  e.chartMetric = $('editChartMetric').value === 'reps' ? 'reps' : 'weight';
  e.plateLoaded = $('editPlateLoaded').checked;
  e.repsRL = $('editRepsRL').checked;
  e.assisted = $('editAssisted').checked;
  // The rotation needs order tracking: ticking FIRST rotation turns tracking on; unticking Track order
  // takes the exercise out of the rotation (so a still-ticked rotation box cannot switch tracking back on).
  const track = $('editTrackOrder').checked,
    rotation = $('editFirstRotation').checked;
  const rotationTurnedOn = rotation && !wasInRotation;
  e.trackOrder = track || rotationTurnedOn;
  e.firstRotation = e.trackOrder && rotation;
  e.machine = $('editMachine').value.trim();
  e.sortOrder = readSortOrder('editSortOrder');
  e.notes = $('editExNotes').value.trim();
  let message = 'Exercise updated';
  if (e.trackOrder && !wasTrackingOrder) {
    const counts = backfillOrders(e.id);
    if (counts.first + counts.second + counts.third)
      message = `Order on · past: ${counts.first} 1st, ${counts.second} 2nd, ${counts.third} 3rd+`;
  }
  editingExercise = null;
  save();
  render();
  toast(message);
}

function deleteExercise(id) {
  const e = ex(id);
  if (
    !e ||
    !confirm(
      `Delete ${fullName(e)} from workout choices?\n\nPast logged sessions will be preserved.`,
    )
  )
    return;
  e.archived = true;
  delete state.session.sets[id];
  delete state.session.notes[id];
  delete state.session.orders[id];
  editingExercise = null;
  selected = null;
  save();
  render();
  toast('Exercise deleted · history preserved');
}
