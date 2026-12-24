// App state: load from localStorage (with v1 migration), save, and cloud sync (pull/push) via /api/sync.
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

// Ids end up inside inline onclick="...('id')" handlers, so only the characters the app itself generates
// (e0, custom-<uuid>, <uuid>) are accepted. Anyone with the site URL can write the cloud copy.
const SAFE_ID = /^[A-Za-z0-9_-]{1,100}$/;

// Checks data from localStorage, the cloud or an import, and repairs missing parts in place
// (session/sets/notes/orders, rows, category). Returns it, or null when it is unusable or unsafe.
function cleanState(s) {
  if (!s || typeof s !== 'object' || !Array.isArray(s.exercises) || !Array.isArray(s.history))
    return null;
  const plain = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
  const cleanSession = (x) => {
    x.sets = plain(x.sets);
    x.notes = plain(x.notes);
    x.orders = plain(x.orders);
    for (const part of [x.sets, x.notes, x.orders])
      for (const id of Object.keys(part)) if (!SAFE_ID.test(id)) return false;
    for (const id of Object.keys(x.sets))
      x.sets[id] = Array.isArray(x.sets[id])
        ? x.sets[id].filter((r) => r && typeof r === 'object')
        : [];
    if (x.sessionNote !== undefined && typeof x.sessionNote !== 'string')
      x.sessionNote = String(x.sessionNote ?? '');
    if (typeof x.date !== 'string' || Number.isNaN(new Date(x.date).getTime()))
      x.date = new Date().toISOString();
    return true;
  };
  for (const e of s.exercises) {
    if (!e || typeof e !== 'object' || !SAFE_ID.test(e.id)) return null;
    if (typeof e.name !== 'string') e.name = String(e.name ?? e.id);
  }
  for (const h of s.history) {
    if (!h || typeof h !== 'object') return null;
    h.id ??= crypto.randomUUID();
    if (!SAFE_ID.test(h.id) || !cleanSession(h)) return null;
  }
  if (s.gyms !== undefined) {
    if (!Array.isArray(s.gyms)) return null;
    for (const g of s.gyms) {
      if (!g || typeof g !== 'object') return null;
      g.id ??= 'gym-' + crypto.randomUUID();
      if (!SAFE_ID.test(g.id)) return null;
      if (typeof g.name !== 'string') g.name = String(g.name ?? '');
      if (g.notes !== undefined && typeof g.notes !== 'string') g.notes = String(g.notes ?? '');
      if (g.equipment !== undefined && !Array.isArray(g.equipment)) return null;
      g.equipment = (g.equipment || []).filter((q) => q && typeof q === 'object');
      for (const q of g.equipment) {
        q.id ??= 'eq-' + crypto.randomUUID();
        if (!SAFE_ID.test(q.id)) return null;
        if (typeof q.name !== 'string') q.name = String(q.name ?? '');
        if (typeof q.notes !== 'string') q.notes = String(q.notes ?? '');
      }
    }
  }
  s.session = plain(s.session);
  if (!cleanSession(s.session)) return null;
  s.category = CATS.includes(s.category) ? s.category : null;
  // Do not restore an old body-part choice for a session with no logged sets.
  if (!Object.values(s.session.sets).some((rows) => rows.some((row) => row.logged)))
    s.category = null;
  return s;
}

try {
  state = cleanState(JSON.parse(localStorage.getItem(KEY)));
} catch {}

// Set when this device starts with no data of its own (new phone, cleared site data, Reset). Until one
// cloud check succeeds, nothing is uploaded: a blank device must not replace the cloud's workouts.
const NEEDS_PULL_KEY = KEY + ':needs-pull';
let needsPull = localStorage.getItem(NEEDS_PULL_KEY) === '1';
function setNeedsPull(value) {
  needsPull = value;
  try {
    if (value) localStorage.setItem(NEEDS_PULL_KEY, '1');
    else localStorage.removeItem(NEEDS_PULL_KEY);
  } catch {}
}

if (!state) {
  let old;
  try {
    old = JSON.parse(localStorage.getItem('pf-liftlog-v1'));
  } catch {}
  state =
    old && Array.isArray(old.exercises)
      ? cleanState({
          exercises: old.exercises,
          category: null,
          session: old.session || fresh().session,
          history: old.history || [],
        })
      : null;
  if (!state) {
    state = fresh();
    setNeedsPull(true);
  }
}

// Convert old local data in memory and on this device, WITHOUT marking it dirty: a stale device must
// not push its old copy over newer cloud data. The startup pull() fetches the cloud copy, converts
// that, and uploads the result.
if (migrateState(state)) localStorage.setItem(KEY, JSON.stringify(state));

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
  lastSyncAt = null, // time of the last successful sync since the app opened (shown in Settings)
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

// Sync code: the shared secret the Cloudflare host requires on /api/sync (`Authorization: Bearer <code>`).
// Entered once per device in Settings and kept in its own localStorage key, so it is never part of the
// workout data, Export JSON or the cloud copy. Hosts that do not check it ignore the header.
const SYNC_CODE_KEY = KEY + ':sync-code';
function syncCode() {
  try {
    return localStorage.getItem(SYNC_CODE_KEY) || '';
  } catch {
    return '';
  }
}

async function api(method, data) {
  const code = syncCode();
  const r = await fetch('/api/sync', {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(code ? { Authorization: 'Bearer ' + code } : {}),
    },
    body: method === 'POST' ? JSON.stringify({ data }) : undefined,
    cache: 'no-store',
  });
  if (!r.ok) throw Object.assign(Error('Sync request failed: ' + r.status), { status: r.status });
  return r.json();
}

// For a device that never saw the cloud (needsPull): adds its saved sessions, its exercises and an
// in-progress session with logged sets to the cloud copy, in place, where the cloud has no such id.
// Returns true if anything was added.
function adoptLocal(cloud, local) {
  let added = false;
  const exerciseIds = new Set(cloud.exercises.map((e) => e.id));
  for (const e of local.exercises)
    if (!exerciseIds.has(e.id)) {
      cloud.exercises.push(e);
      added = true;
    }
  const historyIds = new Set(cloud.history.map((h) => h.id));
  for (const h of local.history)
    if (!historyIds.has(h.id)) {
      cloud.history.push(h);
      added = true;
    }
  if (added) cloud.history.sort((a, b) => new Date(b.date) - new Date(a.date));
  if (Array.isArray(local.gyms) && local.gyms.length) {
    cloud.gyms ||= [];
    const gymIds = new Set(cloud.gyms.map((g) => g.id));
    for (const g of local.gyms)
      if (!gymIds.has(g.id)) {
        cloud.gyms.push(g);
        added = true;
      }
  }
  const logged = (s) => Object.values(s.sets).some((rows) => rows.some((r) => r.logged));
  if (logged(local.session) && !logged(cloud.session)) {
    cloud.session = local.session;
    cloud.category = local.category;
    added = true;
  }
  return added;
}

async function pull(automatic = false) {
  // Local changes first: upload them (whole-document last write wins), unless this device has never
  // seen the cloud copy (needsPull): then the cloud copy is loaded instead.
  if (dirty && !needsPull) {
    await push(true);
    if (dirty) {
      if (!refused) cloudStatus = 'Offline · local changes pending';
      renderStatus();
      return;
    }
  }
  cloudStatus = 'Checking cloud…';
  renderStatus();
  const startRevision = revision;
  try {
    const response = await api('GET');
    // A change made on this device while the request was out is newer than this answer: keep it.
    if (revision !== startRevision && !needsPull) {
      renderStatus();
      push();
      return;
    }
    const cloud = response.data ? cleanState(response.data) : null;
    if (response.data && !cloud) {
      // Damaged or unsafe cloud data is never loaded. The next change here uploads this device's copy.
      cloudStatus = 'Cloud copy is damaged · using this device’s copy';
      if (!automatic) toast('Cloud data is damaged; kept this device’s copy');
      renderStatus();
      return;
    }
    if (cloud && JSON.stringify(cloud) === JSON.stringify(state)) {
      // Same as this device already has (the usual case on tab focus): nothing to replace or redraw,
      // so a half-filled form or note on screen is left alone.
      setDirty(false);
    } else if (cloud) {
      // A device that never saw the cloud keeps what it logged meanwhile: its sessions and exercises are
      // added to the cloud copy (nothing in the cloud copy is replaced), then uploaded.
      const adopted = needsPull ? adoptLocal(cloud, state) : false;
      state = cloud;
      localStorage.setItem(KEY, JSON.stringify(state));
      setDirty(false);
      setNeedsPull(false);
      // Cloud data from an older version: convert it and upload the converted copy.
      if (migrateState(state) || adopted) save();
      render();
    } else {
      // Empty cloud: this device's data becomes the cloud copy.
      setNeedsPull(false);
      setDirty(true);
      revision++;
      await push(true);
      if (dirty) return; // the upload failed or was refused; push() set the status
    }
    setNeedsPull(false);
    // Nothing waiting to upload any more (e.g. after Reset): a refusal is no longer current.
    if (refused && !dirty) {
      refused = null;
      render();
    }
    cloudStatus =
      'Synced · ' +
      (lastSyncAt = new Date()).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (!automatic) toast('Cloud sync complete');
  } catch (e) {
    if (e?.status === 401) {
      cloudStatus = 'NOT SYNCED · enter the sync code in Settings · saved on this device';
      if (!automatic) toast('Sync code missing or wrong: enter it in Settings');
    } else {
      cloudStatus = 'Offline · saved on this device';
      if (!automatic) toast('Offline; changes remain on device');
    }
  }
  renderStatus();
}

// Cloud size limit (lib/sync-handler.mjs MAX_BYTES) and this device's data size in bytes, as sent.
const CLOUD_LIMIT = 5000000;
function dataSize() {
  return new TextEncoder().encode(JSON.stringify({ data: state })).length;
}

// HTTP status when the cloud REFUSED the last save (e.g. 413 = over 5 MB): retrying the same data will
// not help, so the app says so instead of "Offline · retrying". null after a good save or a network error.
let refused = null;

async function push(force = false) {
  // A blank device uploads nothing until it has seen the cloud copy (see needsPull).
  if (syncing || needsPull || (!dirty && !force)) return;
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
      'Synced · ' +
      (lastSyncAt = new Date()).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch (e) {
    setDirty(true);
    const status = e?.status >= 400 && e.status < 500 ? e.status : null;
    if (status && refused !== status)
      toast(
        status === 413
          ? 'Cloud is full: data is over 5 MB. Saved on this device only.'
          : status === 401
            ? 'Sync code missing or wrong: enter it in Settings. Saved on this device only.'
            : `Cloud refused the save (error ${status}). Saved on this device only.`,
      );
    refused = status;
    cloudStatus =
      status === 413
        ? 'NOT SYNCED · cloud full (over 5 MB) · saved on this device'
        : status === 401
          ? 'NOT SYNCED · enter the sync code in Settings · saved on this device'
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
  const dot = $('syncDot');
  if (dot) dot.className = syncTone();
}

// Color of the dot beside the sync status in Settings: synced, refused, or in between.
function syncTone() {
  if (cloudStatus.startsWith('Synced')) return 'ok';
  return cloudStatus.startsWith('NOT SYNCED') ? 'bad' : '';
}

function manualSync() {
  pull(false);
}
