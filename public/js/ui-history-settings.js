// History list, Settings (sync status, JSON export/import, local reset).

// History draws the newest HISTORY_PAGE sessions; "Show more" adds another page.
const HISTORY_PAGE = 30;
let historyShown = HISTORY_PAGE;

function showMoreHistory() {
  historyShown += HISTORY_PAGE;
  render();
}

function historyView() {
  const h = state.history.slice(0, historyShown),
    left = state.history.length - h.length;
  return `<div class="section">Your saved sessions</div>${
    !h.length
      ? '<div class="card desc">No saved sessions yet. Your original exercise notes are shown within each exercise.</div>'
      : h
          .map(
            (x) =>
              `<div class="card"><div class="row"><div class="grow"><b>${date(x.date)}</b><div class="tiny">${esc(x.category || 'Workout')}</div></div><span class="pill">${Object.values(x.sets).flat().length} sets</span><button class="btn subtle small" onclick="openEditSession('${x.id}')">Edit</button><button class="btn danger small" onclick="deleteSession('${x.id}')">Delete</button></div>${Object.entries(
                x.sets,
              )
                .map(
                  ([id, arr]) =>
                    `<div class="line"></div><b style="font-size:13px">${exerciseTitle(ex(id), id)}</b><div class="desc">${arr.map((s) => (plateLoaded(ex(id)) ? esc(s.reps + ' × [' + plateLabel(s) + '] / side') : esc(fmt(s)) + ' lb')).join(' · ')}</div>`,
                )
                .join('')}</div>`,
          )
          .join('') +
        (left > 0
          ? `<button class="btn subtle full" onclick="showMoreHistory()">Show ${Math.min(left, HISTORY_PAGE)} more (${left} older)</button>`
          : '')
  }`;
}

// How much of the cloud limit this data uses; flagged from 80%.
function sizeLine() {
  const bytes = dataSize(),
    kb = Math.round(bytes / 1000),
    pct = Math.round((bytes / CLOUD_LIMIT) * 100);
  return `<p class="tiny ${pct >= 80 ? 'sizewarn' : ''}">Data size: ${kb.toLocaleString()} KB of ${(CLOUD_LIMIT / 1000).toLocaleString()} KB cloud limit (${pct}%)${pct >= 80 ? '. Getting close: ask for old history to be archived.' : ''}</p>`;
}

function settings() {
  return `<div class="section">Automatic cloud sync</div><div class="card"><b id="cloudStatus">${esc(cloudStatus)}</b>${sizeLine()}<p class="desc">The app automatically saves each change to the cloud, including every set marked DONE. Pull down from the top of the app to force a sync, or tap below.</p><button class="btn full" onclick="manualSync()">↻ Sync now</button><div class="line"></div><label class="tiny" for="syncCode">Sync code (${syncCode() ? 'set on this device' : 'not set on this device'})</label><div class="actions"><input id="syncCode" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste your sync code"><button class="btn subtle" onclick="saveSyncCode()">Save code</button></div><p class="tiny">No account. Each device needs the sync code once; it stays on the device and is not part of Export JSON. All devices with the code share one workout database.</p></div><div class="section">Backup and restore</div><div class="card"><div class="actions"><button class="btn subtle" onclick="exportJSON()">Export JSON</button><button class="btn subtle" onclick="$('import').click()">Import JSON</button></div><input id="import" class="hide" type="file" accept=".json,application/json" onchange="importJSON(this.files[0])"><div class="line"></div><button class="btn danger full" onclick="reset()">Reset local data</button></div>`;
}

// Stores the sync code typed in Settings (empty = forget it), then syncs with it at once.
function saveSyncCode() {
  const code = ($('syncCode')?.value || '').trim();
  if (code) localStorage.setItem(SYNC_CODE_KEY, code);
  else localStorage.removeItem(SYNC_CODE_KEY);
  refused = null;
  toast(code ? 'Sync code saved' : 'Sync code removed');
  render();
  pull(false);
}

function exportJSON() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }),
    u = URL.createObjectURL(blob),
    a = document.createElement('a');
  a.href = u;
  a.download = 'lift-log-' + new Date().toISOString().slice(0, 10) + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 2000);
}

async function importJSON(file) {
  if (!file) return;
  try {
    const d = cleanState(JSON.parse(await file.text()));
    if (!d) throw Error();
    if (!confirm('Replace this device’s workouts with your backup?')) return;
    state = d;
    setNeedsPull(false); // an import is the user's choice: it may replace the cloud copy
    migrateState(state);
    save();
    go('today');
  } catch {
    toast('Invalid backup');
  }
}

function reset() {
  if (
    !confirm(
      'Clear this device’s workout data? The cloud copy is kept and loads back at the next sync.',
    )
  )
    return;
  state = fresh();
  localStorage.setItem(KEY, JSON.stringify(state));
  setDirty(false);
  refused = null;
  // Like a new device: the next cloud check loads the cloud copy back; nothing blank is uploaded.
  setNeedsPull(true);
  go('today');
}
