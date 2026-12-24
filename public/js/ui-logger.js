// Exercise logging screen: previous sets, order picker, set steppers, checkboxes (PR/regression checks), plate picker.

function historyBlock(id) {
  const order = tracksOrder(ex(id)) ? sessionOrder(id) : null,
    prev = recent(id, order),
    fallback = ex(id).previous;
  const all = recent(id);
  return `<div class="section">Previous working sets ${order ? `<span class="tiny">· ${orderLabel(order)}</span>` : ''}</div><div class="list">${
    prev.length
      ? prev
          .map(
            (h, i) =>
              `<div class="historycard"><div class="histdate"><span>${date(h.date)}</span>${i === 0 ? '<span>Last time</span>' : ''}</div><div class="histsets">${h.sets[
                id
              ]
                .filter((s) => s.logged)
                .map((s) =>
                  plateLoaded(ex(id))
                    ? esc(s.reps + ' × [' + plateLabel(s) + '] / side')
                    : esc(fmt(s)) + ' lb',
                )
                .join(
                  ' &nbsp;·&nbsp; ',
                )}</div>${h.notes?.[id] ? `<div class="histnotes">${esc(h.notes[id])}</div>` : ''}</div>`,
          )
          .join('')
      : `<div class="historycard"><div class="histdate">${all.length ? 'No sessions in this position' : 'Imported from your notes'}</div><div class="histsets">${esc(fallback || 'No working-set history yet')}</div><div class="histnotes">${all.length ? 'Try the other exercise order to see its previous sessions.' : 'Your original notes are shown until you log sessions here.'}</div></div>`
  }</div>`;
}

function orderPicker(e) {
  if (!tracksOrder(e)) return '';
  const hints = {
    first: 'Fresh · full strength',
    second: 'After one exercise',
    third: 'Third or later',
  };
  return `<div class="section">Exercise order</div><div class="grid three">${ORDERS.map((o) => `<button class="group ${sessionOrder(e.id) === o ? 'active' : ''}" onclick="setOrder('${e.id}','${o}')"><strong>${orderLabel(o)}</strong><span>${hints[o]}</span></button>`).join('')}</div>`;
}

function setOrder(id, order) {
  if (state.session.orders[id] === order) return;
  state.session.orders[id] = order;
  if (!state.session.sets[id]?.some((x) => x.logged)) {
    delete state.session.sets[id];
  }
  save();
  render();
}

// "Time to go up" cue above the set rows (goUpCue in progress.js).
function goUpBlock(e) {
  const up = goUpCue(e.id);
  if (!up) return '';
  const unit = plateLoaded(e) ? ' lb / side' : ' lb';
  const verb = assisted(e) ? 'Less assistance' : 'Time to go up';
  return `<div class="goup"><b>${assisted(e) ? '↓' : '↑'} ${verb}</b> ${up.reps}+ reps on every set at ${up.from}${unit} last time. Today starts at <b>${up.to}${unit}</b>.</div>`;
}

function stepper(id, i, k, value, increment) {
  return `<div class="stepper"><button aria-label="Decrease ${k}" onclick="change('${id}',${i},'${k}',-${increment})">−</button><strong>${value}</strong><button aria-label="Increase ${k}" onclick="change('${id}',${i},'${k}',${increment})">+</button></div>`;
}

function detail() {
  const e = ex(selected),
    s = sets(e.id),
    dual = repsRL(e),
    inc = interval(e),
    metric = chartMetric(e);
  return `<div class="heading"><button class="back" onclick="go('today')" aria-label="Back">${icon('back')}</button><h2>${exerciseTitle(e)}${nextFirstBadge(e)}</h2></div><p class="note">${esc(e.notes || '')}</p>${orderPicker(e)}${historyBlock(e.id)}${goUpBlock(e)}<div class="section">Log working sets <span class="pill">${s.filter((x) => x.logged).length} done</span></div><div class="tiny">${plateLoaded(e) ? 'Choose plates on each side (not total machine weight).' : `Weight changes in ${inc} lb increments.`} Check off each completed set; it saves automatically. ${dual ? 'Right and left reps use separate controls.' : ''}</div><div class="sethead ${plateLoaded(e) ? 'plate-row' : ''}"><span>Set</span><span>${plateLoaded(e) ? 'Plates per side' : 'Weight (lb)'}</span><span>${dual ? 'Reps R / L' : 'Reps'}</span><span>Done</span></div>${s.map((x, i) => `<div class="setrow ${plateLoaded(e) ? 'plate-row' : ''} ${x.logged ? 'done' : ''}"><span class="setnumber">${i + 1}</span>${plateLoaded(e) ? `<button class="plate-picker" onclick="openPlatePicker('${e.id}',${i})" aria-label="Edit plates for set ${i + 1}"><strong>${esc(plateLabel(x))}</strong><small>${x.weight} lb per side</small></button>` : stepper(e.id, i, 'weight', x.weight, inc)}<div>${dual ? `<div style="margin-bottom:4px"><div class="tiny">Right</div>${stepper(e.id, i, 'reps', x.reps, 1)}</div><div class="tiny">Left</div>${stepper(e.id, i, 'repsL', x.repsL ?? x.reps, 1)}` : stepper(e.id, i, 'reps', x.reps, 1)}</div><button aria-label="${x.logged ? 'Undo set' : 'Complete set'}" class="logged ${x.logged ? 'yes' : ''}" onclick="toggle('${e.id}',${i})">${icon('check')}</button></div>`).join('')}<div class="actions"><button class="btn subtle" onclick="addSet('${e.id}')">${icon('plus')}Add set</button><button class="btn subtle" onclick="removeSet('${e.id}')">${icon('minus')}Remove last</button></div><div class="section">Notes for this session</div><textarea class="field" rows="2" placeholder="Optional cues or performance notes" oninput="note('${e.id}',this.value)">${esc(state.session.notes[e.id] || '')}</textarea>${progressChart(e.id)}<div class="section">Exercise details</div><div class="card"><button class="btn subtle full" onclick="openEditExercise('${e.id}')">${icon('edit')}Edit or delete exercise</button><div class="line"></div><div class="tiny">Weight entry</div><b>${plateLoaded(e) ? 'Plates per side' : inc + ' lb increments'}</b><div class="line"></div>${plateLoaded(e) ? '<div class="tiny">Use Edit exercise to change plate-loaded mode.</div>' : `<button class="btn subtle small" onclick="changeIncrement('${e.id}')">Change to ${inc === 5 ? '2.5' : '5'} lb</button>`}<div class="line"></div><div class="tiny">Progress chart</div><div class="row" style="margin-top:6px"><b class="grow">${metric === 'reps' ? 'Rep-based (best set)' : 'Weight-based'}</b><button class="btn subtle small" onclick="changeChartMetric('${e.id}')">Change to ${metric === 'reps' ? 'weight-based' : 'rep-based'}</button></div></div>`;
}

let editingPlates = null;

function openPlatePicker(id, i, history = false) {
  const row = history ? findSession(editingSession)?.sets?.[id]?.[i] : sets(id)[i];
  if (!row) return;
  editingPlates = { id, i, history };
  drawPlatePicker();
}

function drawPlatePicker() {
  if (!editingPlates) return;
  const { id, i, history } = editingPlates,
    row = history ? findSession(editingSession)?.sets?.[id]?.[i] : sets(id)[i];
  if (!row) {
    closePlatePicker();
    return;
  }
  const plates = plateList(row);
  $('plateModal').innerHTML =
    `<div class="plate-modal" role="presentation"><div class="plate-dialog" role="dialog" aria-modal="true" aria-label="Plate picker"><div class="heading"><h2>Plates per side</h2><button class="back" onclick="closePlatePicker()" aria-label="Close">${icon('close')}</button></div><p class="tiny">Add each plate you put on ONE side. Both sides are assumed to match. Machine sled weight is not included.</p><div class="plate-stack"><div class="tiny">Each side</div><div class="plate-display">${esc(plates.join(' + ') || 'No plates')}</div><div class="tiny">${plateTotal(plates)} lb per side</div></div>${PLATES.map((p) => `<div class="plate-choice"><b>${p} lb</b><div class="plate-qty"><button class="btn subtle" onclick="plateAdjust(${p},-1)" aria-label="Remove ${p} pound plate">${icon('minus')}</button><b class="${plates.includes(p) ? '' : 'zero'}">${plates.filter((v) => v === p).length}</b><button class="btn subtle" onclick="plateAdjust(${p},1)" aria-label="Add ${p} pound plate">${icon('plus')}</button></div></div>`).join('')}<button class="btn full" onclick="closePlatePicker()">Done · ${plateTotal(plates)} lb / side</button></div></div>`;
  document.body.classList.add('modal-open');
}

function plateAdjust(p, delta) {
  if (!editingPlates || !PLATES.includes(p)) return;
  const { id, i, history } = editingPlates,
    row = history ? findSession(editingSession)?.sets?.[id]?.[i] : sets(id)[i];
  if (!row) return;
  let plates = plateList(row);
  if (delta > 0) {
    if (plates.length >= 30) return;
    plates.push(p);
  } else {
    const index = plates.indexOf(p);
    if (index < 0) return;
    plates.splice(index, 1);
  }
  plates.sort((a, b) => b - a);
  row.plates = plates;
  row.weight = plateTotal(plates);
  save();
  drawPlatePicker();
}

function closePlatePicker() {
  editingPlates = null;
  $('plateModal').innerHTML = '';
  document.body.classList.remove('modal-open');
  render();
}

function change(id, i, k, delta) {
  const s = sets(id)[i];
  s[k] = Math.max(0, Math.round((Number(s[k] ?? 0) + delta) * 100) / 100);
  save();
  render();
}

function toggle(id, i) {
  const row = sets(id)[i],
    wasLogged = row.logged,
    benchmark = previousBenchmark(id);
  row.logged = !row.logged;
  if (!wasLogged && benchmark) {
    const pr = (state.session.prCelebrated ||= {});
    const identifier = id + ':' + (tracksOrder(ex(id)) ? sessionOrder(id) : 'all');
    const tracked = (pr[identifier] ||= { weight: benchmark.top, reps: 0, warning: null });
    const weight = Number(row.weight);
    const e = ex(id);
    if (isStronger(e, weight, benchmark.top) && isStronger(e, weight, tracked.weight)) {
      tracked.weight = weight;
      save();
      render();
      celebratePR(
        'weight',
        { weight, previous: benchmark.top, assisted: assisted(e) },
        fullName(e),
      );
      return;
    }
    const progress = repProgress(id, benchmark);
    if (progress.compared > 0 && progress.gained > 0 && progress.gained > tracked.reps) {
      tracked.reps = progress.gained;
      save();
      render();
      celebratePR('reps', { ...progress, weight: benchmark.top }, fullName(ex(id)));
      return;
    }
    const down = regressionProgress(id, benchmark);
    if (down && !tracked.warning) {
      tracked.warning = down.type;
      save();
      render();
      showRegression(down, fullName(ex(id)));
      return;
    }
  }
  save();
  render();
}

function addSet(id) {
  const s = sets(id),
    last = s.at(-1);
  s.push({
    weight: last?.weight || 0,
    reps: last?.reps || 8,
    repsL: last?.repsL ?? null,
    plates: last?.plates ? last.plates.slice() : undefined,
    logged: false,
  });
  save();
  render();
}

function removeSet(id) {
  if (sets(id).length <= 1) return;
  sets(id).pop();
  save();
  render();
}

function note(id, v) {
  state.session.notes[id] = v;
  save();
}

function changeIncrement(id) {
  const e = ex(id);
  e.increment = interval(e) === 5 ? 2.5 : 5;
  save();
  render();
}

function changeChartMetric(id) {
  const e = ex(id);
  if (!e) return;
  e.chartMetric = chartMetric(e) === 'reps' ? 'weight' : 'reps';
  save();
  render();
}
