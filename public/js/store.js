// App state: load from localStorage (with v1 migration), save, and Netlify cloud sync (pull/push).
// Also holds small DOM helpers ($, esc, toast) used everywhere.

let state;

function fresh() {
  return {
    exercises: structuredClone(initial),
    category: null,
    session: { date: new Date().toISOString(), sets: {}, notes: {}, orders: {} },
    history: [],
  };
}

try {
  state = JSON.parse(localStorage.getItem(KEY));
} catch {}

if (!state || !Array.isArray(state.exercises)) {
  let old;
  try {
    old = JSON.parse(localStorage.getItem('pf-liftlog-v1'));
  } catch {}
  state =
    old && Array.isArray(old.exercises)
      ? {
          exercises: old.exercises,
          category: null,
          session: old.session || fresh().session,
          history: old.history || [],
        }
      : fresh();
}

state.category = CATS.includes(state.category) ? state.category : null;

state.session ||= fresh().session;

state.session.orders ||= {};

state.history ||= [];

// Do not restore an old body-part choice for a session with no logged sets.
if (
  !Object.values(state.session.sets || {}).some(
    (rows) => Array.isArray(rows) && rows.some((row) => row.logged),
  )
)
  state.category = null;

let page = 'today',
  selected = null,
  cloudStatus = 'Connecting…',
  syncTimer = null,
  syncing = false,
  dirty = false,
  revision = 0,
  syncedRevision = 0,
  pullStartY = null,
  pullStartedAt = 0;

const $ = (id) => document.getElementById(id),
  esc = (x) =>
    String(x ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );

const ex = (id) => state.exercises.find((e) => e.id === id);

const date = (d) =>
  new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

function toast(s) {
  $('toast').innerHTML = '<div class="toast">' + esc(s) + '</div>';
  setTimeout(() => ($('toast').innerHTML = ''), 2300);
}

function save() {
  localStorage.setItem(KEY, JSON.stringify(state));
  dirty = true;
  revision++;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => push(), 250);
}

async function api(method, data) {
  const r = await fetch('/api/sync', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: method === 'POST' ? JSON.stringify({ data }) : undefined,
    cache: 'no-store',
  });
  if (!r.ok) throw Error('Sync request failed: ' + r.status);
  return r.json();
}

async function pull(automatic = false) {
  if (dirty) {
    await push(true);
    if (dirty) {
      cloudStatus = 'Offline · local changes pending';
      renderStatus();
      return;
    }
  }
  cloudStatus = 'Checking cloud…';
  renderStatus();
  try {
    const response = await api('GET');
    if (response.data) {
      state = response.data;
      state.session ||= fresh().session;
      state.session.orders ||= {};
      state.history ||= [];
      state.category = CATS.includes(state.category) ? state.category : null;
      if (
        !Object.values(state.session.sets || {}).some(
          (rows) => Array.isArray(rows) && rows.some((row) => row.logged),
        )
      )
        state.category = null;
      localStorage.setItem(KEY, JSON.stringify(state));
      dirty = false;
      render();
    } else {
      dirty = true;
      revision++;
      await push(true);
    }
    cloudStatus =
      'Synced · ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (!automatic) toast('Cloud sync complete');
  } catch (e) {
    cloudStatus = 'Offline · saved on this device';
    if (!automatic) toast('Offline; changes remain on device');
  }
  renderStatus();
}

async function push(force = false) {
  if (syncing || (!dirty && !force)) return;
  syncing = true;
  const snapshot = structuredClone(state),
    version = revision;
  cloudStatus = 'Saving…';
  renderStatus();
  try {
    await api('POST', snapshot);
    syncedRevision = version;
    if (version === revision) dirty = false;
    cloudStatus =
      'Synced · ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch (e) {
    cloudStatus = 'Offline · retrying';
    dirty = true;
  } finally {
    syncing = false;
    renderStatus();
    if (dirty) {
      clearTimeout(syncTimer);
      syncTimer = setTimeout(() => push(), 3000);
    }
  }
}

function renderStatus() {
  const el = $('cloudStatus');
  if (el) el.textContent = cloudStatus;
}

function manualSync() {
  pull(false);
}
