// History list, Settings (sync status, JSON export/import, local reset).

// History draws the newest HISTORY_PAGE sessions; "Show more" adds another page.
const HISTORY_PAGE = 30;
let historyShown = HISTORY_PAGE;

function showMoreHistory() {
  historyShown += HISTORY_PAGE;
  render();
}

// History is split by month ("December 2026"), so a card's date needs only the weekday and day.
const monthLabel = (d) =>
  new Date(d).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
const dayLabel = (d) =>
  new Date(d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

function historyView() {
  const h = state.history.slice(0, historyShown),
    left = state.history.length - h.length;
  return `${
    !h.length
      ? emptyState(
          'clock',
          'No saved sessions yet. Your original exercise notes are shown within each exercise.',
        )
      : h
          .map(
            (x, i) =>
              `${i && monthLabel(h[i - 1].date) === monthLabel(x.date) ? '' : `<div class="section">${monthLabel(x.date)}</div>`}<div class="card"><div class="row"><div class="grow"><b>${dayLabel(x.date)}</b><div class="tiny">${esc(x.category || 'Workout')} · ${Object.values(x.sets).flat().length} sets</div></div><button class="btn subtle small" onclick="openEditSession('${x.id}')">Edit</button><button class="btn danger small iconbtn" onclick="deleteSession('${x.id}')" aria-label="Delete session from ${date(x.date)}">${icon('trash')}</button></div>${x.sessionNote ? `<div class="session-note-box">${esc(x.sessionNote)}</div>` : ''}${Object.entries(
                x.sets,
              )
                .map(
                  ([id, arr]) =>
                    `<div class="histex"><b>${exerciseTitle(ex(id), id)}</b><div class="desc">${setsHtml(ex(id), arr)}</div></div>`,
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
  return `<div class="section">Automatic cloud sync</div><div class="card"><div class="syncstate"><i id="syncDot" class="${syncTone()}"></i><b id="cloudStatus">${esc(cloudStatus)}</b></div>${sizeLine()}<p class="desc">The app automatically saves each change to the cloud, including every set marked DONE. Pull down from the top of the app to force a sync, or tap below.</p><button class="btn full" onclick="manualSync()">${icon('sync')}Sync now</button></div><div class="card">${syncCodeSection()}<p class="tiny">No account. Each device needs the sync code once; it stays on the device and is not part of Export JSON. All devices with the code share one workout database.</p></div><div class="section">Backup and restore</div><div class="card"><div class="actions"><button class="btn subtle" onclick="exportJSON()">${icon('download')}Export JSON</button><button class="btn subtle" onclick="$('import').click()">${icon('upload')}Import JSON</button></div><input id="import" class="hide" type="file" accept=".json,application/json" onchange="importJSON(this.files[0])"><div class="line"></div><button class="btn danger full" onclick="reset()">Reset local data</button></div>`;
}

// ---- Sync code (Settings) ----
// Saved state: a masked indicator (last 2 characters only), the last sync time, Replace / Remove.
// Entry state (no code yet, or Replace tapped): the password field. A new code is checked against the server
// BEFORE it is stored, so a wrong code never replaces a working one. The code is never put in the page
// except as typed into the field.
let codeEntryOpen = false,
  codeChecking = false,
  codeMsg = null; // {ok: boolean, text} shown under the sync code until Settings is opened again

const clockTime = (d) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

function syncCodeSection() {
  const code = syncCode(),
    msg = `<p id="syncCodeMsg" class="tiny ${codeMsg && !codeMsg.ok ? 'sizewarn' : 'codeok'}" role="status">${esc(codeMsg?.text || '')}</p>`;
  if (code && !codeEntryOpen)
    return `<div class="fieldlabel">Sync code</div><div class="codesaved"><b>Sync code saved on this device</b><span class="codemask" aria-label="code ending in ${esc(code.slice(-2))}">••••••${esc(code.slice(-2))}</span></div><p class="tiny">${lastSyncAt ? 'Last successful sync: ' + clockTime(lastSyncAt) : 'No successful sync since the app opened'}</p>${msg}<div class="actions"><button class="btn subtle" onclick="replaceSyncCode()">Replace code</button><button class="btn subtle" onclick="removeSyncCode()">Remove code</button></div>`;
  return `<label class="fieldlabel" for="syncCode">${code ? 'New sync code' : 'Sync code (not set on this device)'}</label><input class="field" id="syncCode" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste your sync code">${msg}<div class="actions"><button class="btn subtle" id="saveCodeBtn" onclick="saveSyncCode()">Save code</button>${code ? '<button class="btn subtle" onclick="cancelSyncCode()">Cancel</button>' : ''}</div>${code ? '<p class="tiny">The saved code stays in use until the new one is accepted.</p>' : ''}`;
}

// Updates the message in place (no re-render, so a typed code stays in the field to fix it).
function setCodeMsg(ok, text) {
  codeMsg = { ok, text };
  const el = $('syncCodeMsg');
  if (el) {
    el.textContent = text;
    el.className = 'tiny ' + (ok ? 'codeok' : 'sizewarn');
  }
}

function setCodeChecking(value) {
  codeChecking = value;
  const b = $('saveCodeBtn');
  if (b) {
    b.disabled = value;
    b.textContent = value ? 'Checking…' : 'Save code';
  }
}

// Checks the typed code with one authenticated GET /api/sync; stores it only if the server accepts it.
async function saveSyncCode() {
  if (codeChecking) return;
  const code = ($('syncCode')?.value || '').trim();
  if (!code) return setCodeMsg(false, 'Enter the sync code first.');
  const had = !!syncCode();
  setCodeChecking(true);
  setCodeMsg(true, 'Checking the code with the server…');
  let status = 0;
  try {
    status = (
      await fetch('/api/sync', { headers: { Authorization: 'Bearer ' + code }, cache: 'no-store' })
    ).status;
  } catch {}
  setCodeChecking(false);
  if (status === 200) {
    localStorage.setItem(SYNC_CODE_KEY, code);
    codeEntryOpen = false;
    refused = null;
    codeMsg = { ok: true, text: 'Code accepted · syncing…' };
    render();
    await pull(true);
    codeMsg = cloudStatus.startsWith('Synced')
      ? { ok: true, text: 'Code accepted · synced ' + clockTime(lastSyncAt) }
      : { ok: false, text: 'Code accepted, but the sync did not finish: ' + cloudStatus };
    if (page === 'settings') render();
    return;
  }
  const after = had ? ' Your saved code is unchanged.' : ' Nothing was saved.';
  setCodeMsg(
    false,
    (status === 401
      ? 'Server rejected this code. Check for stray spaces or a missing character.'
      : status
        ? `Could not check the code (server error ${status}).`
        : 'Could not reach the server to check the code (offline?).') + after,
  );
}

function replaceSyncCode() {
  codeEntryOpen = true;
  codeMsg = null;
  render();
  $('syncCode')?.focus();
}

function cancelSyncCode() {
  codeEntryOpen = false;
  codeMsg = null;
  render();
}

function removeSyncCode() {
  if (
    !confirm(
      'Remove the sync code from this device? It stops syncing until a code is entered again. Your workouts stay on this device.',
    )
  )
    return;
  localStorage.removeItem(SYNC_CODE_KEY);
  codeEntryOpen = false;
  codeMsg = { ok: true, text: 'Sync code removed from this device.' };
  render();
  pull(true);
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
