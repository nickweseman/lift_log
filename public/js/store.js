// App state: load from localStorage (with v1 migration), save, and Netlify cloud sync (pull/push).
// Also holds small DOM helpers ($, esc, toast) used everywhere.

let state;

function fresh() {
  const s = {
    exercises: structuredClone(initial),
    category: null,
    session: { date: new Date().toISOString(), sets: {}, notes: {}, orders: {} },
    history: [],
  };
  migrateState(s); // the built-in catalog still has machines in its names
  return s;
}

// Brings data saved by older versions up to date, in place. Safe to run any number of times (once
// converted, nothing is left to change). Returns true if anything changed.
// - V14 positions: 'after' (second or later) becomes 'third' when the session note says 3rd, 4th,
//   last..., else 'second'. Saved sessions of order-tracked exercises with no stored position (old
//   chest-press sessions, which meant 'after') get one the same way.
// - V14 machines: exercises without a `machine` field get it split out of their name.
function migrateState(s) {
  let changed = false;
  const tracked = new Set((s.exercises || []).filter((e) => tracksOrder(e)).map((e) => e.id));
  const fromAfter = (note) => (orderFromNote(note) === 'third' ? 'third' : 'second');
  for (const h of s.history || []) {
    for (const [id, order] of Object.entries(h.orders || {}))
      if (order === 'after') {
        h.orders[id] = fromAfter(h.notes?.[id]);
        changed = true;
      }
    for (const id of Object.keys(h.sets || {}))
      if (tracked.has(id) && !h.orders?.[id]) {
        h.orders ||= {};
        h.orders[id] = fromAfter(h.notes?.[id]);
        changed = true;
      }
  }
  const current = s.session?.orders || {};
  for (const [id, order] of Object.entries(current))
    if (order === 'after') {
      current[id] = fromAfter(s.session.notes?.[id]);
      changed = true;
    }
  for (const e of s.exercises || [])
    if (e.machine === undefined) {
      const split = splitMachine(e.name);
      e.name = split.name;
      e.machine = split.machine;
      changed = true;
    }
  return changed;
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

// Convert old local data in memory and on this device, WITHOUT marking it dirty: a stale device must
// not push its old copy over newer cloud data. The startup pull() fetches the cloud copy, converts
// that, and uploads the result.
if (migrateState(state)) localStorage.setItem(KEY, JSON.stringify(state));

// Do not restore an old body-part choice for a session with no logged sets.
if (
  !Object.values(state.session.sets || {}).some(
    (rows) => Array.isArray(rows) && rows.some((row) => row.logged),
  )
)
  state.category = null;

// Set while this device has changes the cloud has not accepted yet. Kept in localStorage (its own key;
// KEY is untouched) so that unsynced changes survive the app being closed: without it, the next start
// would pull the older cloud copy over them.
const UNSYNCED_KEY = KEY + ':unsynced';
function setDirty(value) {
  dirty = value;
  try {
    if (value) localStorage.setItem(UNSYNCED_KEY, '1');
    else localStorage.removeItem(UNSYNCED_KEY);
  } catch {}
}

// Wait this long after the last change before uploading, so a burst of taps is one upload.
const PUSH_DELAY = 1000;

let page = 'today',
  selected = null,
  cloudStatus = 'Connecting…',
  syncTimer = null,
  syncing = false,
  dirty = localStorage.getItem(UNSYNCED_KEY) === '1',
  revision = 0,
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
  setDirty(true);
  revision++;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => push(), PUSH_DELAY);
}

async function api(method, data) {
  const r = await fetch('/api/sync', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: method === 'POST' ? JSON.stringify({ data }) : undefined,
    cache: 'no-store',
  });
  if (!r.ok) throw Object.assign(Error('Sync request failed: ' + r.status), { status: r.status });
  return r.json();
}

async function pull(automatic = false) {
  if (dirty) {
    await push(true);
    if (dirty) {
      if (!refused) cloudStatus = 'Offline · local changes pending';
      renderStatus();
      return;
    }
  }
  cloudStatus = 'Checking cloud…';
  renderStatus();
  try {
    const response = await api('GET');
    // Same as this device already has (the usual case on tab focus): nothing to replace or redraw, so a
    // half-filled form or note on screen is left alone.
    if (response.data && JSON.stringify(response.data) === JSON.stringify(state)) {
      // up to date
    } else if (response.data) {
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
      setDirty(false);
      // Cloud data from an older version: convert it and upload the converted copy.
      if (migrateState(state)) save();
      render();
    } else {
      setDirty(true);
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

// Cloud size limit (netlify/lib/sync-handler.mjs MAX_BYTES) and this device's data size in bytes, as sent.
const CLOUD_LIMIT = 5000000;
function dataSize() {
  return new TextEncoder().encode(JSON.stringify({ data: state })).length;
}

// HTTP status when the cloud REFUSED the last save (e.g. 413 = over 5 MB): retrying the same data will
// not help, so the app says so instead of "Offline · retrying". null after a good save or a network error.
let refused = null;

async function push(force = false) {
  if (syncing || (!dirty && !force)) return;
  syncing = true;
  const snapshot = structuredClone(state),
    version = revision;
  cloudStatus = 'Saving…';
  renderStatus();
  try {
    await api('POST', snapshot);
    if (version === revision) setDirty(false);
    refused = null;
    cloudStatus =
      'Synced · ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch (e) {
    setDirty(true);
    const status = e?.status >= 400 && e.status < 500 ? e.status : null;
    if (status && refused !== status)
      toast(
        status === 413
          ? 'Cloud is full: data is over 5 MB. Saved on this device only.'
          : `Cloud refused the save (error ${status}). Saved on this device only.`,
      );
    refused = status;
    cloudStatus =
      status === 413
        ? 'NOT SYNCED · cloud full (over 5 MB) · saved on this device'
        : status
          ? `NOT SYNCED · cloud refused (${status}) · saved on this device`
          : 'Offline · retrying';
  } finally {
    syncing = false;
    renderStatus();
    if (dirty) {
      clearTimeout(syncTimer);
      // A refused save is retried rarely (only a change on the server or smaller data can fix it).
      syncTimer = setTimeout(() => push(), refused ? 60000 : 3000);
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
