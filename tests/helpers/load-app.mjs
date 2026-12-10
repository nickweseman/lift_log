// Loads the real browser scripts (public/js/*.js, in index.html order) into a Node vm
// sandbox with a minimal fake DOM, localStorage, fetch and timers. No dependencies.
//
//   const app = loadApp({ storage: { 'pf-liftlog-v2': JSON.stringify(state) } });
//   app.run('groups(ex("e0"))')         -> value from inside the app (live object)
//   app.json('state.history')           -> plain copy (safe for assert.deepStrictEqual)
//   app.set('state', someObject)        -> assign an app-level variable
//
// Timers never fire on their own (so the 250 ms / 3 s sync retries can't hang a test);
// call app.flushTimers() to run what is queued.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const PUBLIC = path.join(ROOT, 'public');

export function scriptOrder() {
  const html = readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
  return [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
}

function fakeElement(id) {
  return {
    id,
    innerHTML: '',
    textContent: '',
    value: '',
    checked: false,
    files: [],
    click() {},
    focus() {},
    querySelector: () => null,
    addEventListener() {},
  };
}

export function loadApp({ storage = {}, fetch, confirm = () => true, now } = {}) {
  const elements = new Map();
  const store = new Map(Object.entries(storage));
  const timers = [];
  let timerIds = 0;
  const listeners = {};
  const requests = [];
  const queries = new Map(); // selector -> fake elements returned by querySelectorAll

  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, fakeElement(id));
      return elements.get(id);
    },
    querySelectorAll: (selector) => queries.get(selector) || [],
    createElement: (tag) => fakeElement(tag),
    addEventListener: (type, fn) => (listeners['document:' + type] ||= []).push(fn),
    body: { classList: { add() {}, remove() {} } },
    hidden: false,
  };

  const defaultFetch = async () => {
    throw new Error('offline (test default)');
  };

  const sandbox = {
    document,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
    navigator: { onLine: true },
    fetch: async (url, init = {}) => {
      requests.push({ url, ...init });
      return (fetch || defaultFetch)(url, init);
    },
    setTimeout: (fn, ms) => {
      const id = ++timerIds;
      timers.push({ fn, ms, id });
      return id;
    },
    clearTimeout: (id) => {
      const i = timers.findIndex((t) => t.id === id);
      if (i >= 0) timers.splice(i, 1);
    },
    confirm,
    scrollTo() {},
    addEventListener: (type, fn) => (listeners['window:' + type] ||= []).push(fn),
    console,
    structuredClone,
    TextEncoder,
    crypto: globalThis.crypto,
    URL,
    Blob,
    Response,
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  const context = vm.createContext(sandbox);
  if (now) vm.runInContext(fakeDateSource(now), context);

  for (const src of scriptOrder()) {
    const file = path.join(PUBLIC, src);
    vm.runInContext(readFileSync(file, 'utf8'), context, { filename: file });
  }

  const run = (code) => vm.runInContext(code, context);
  return {
    context,
    run,
    json: (expr) => JSON.parse(run(`JSON.stringify(${expr})`) ?? 'null'),
    set(name, value) {
      context.__incoming = JSON.parse(JSON.stringify(value));
      run(`${name} = __incoming; delete globalThis.__incoming;`);
    },
    el: (id) => document.getElementById(id),
    storage: store,
    requests,
    queries,
    listeners,
    timers,
    flushTimers() {
      const due = timers.splice(0);
      for (const t of due) t.fn();
    },
  };
}

// Freezes `new Date()` / Date.now() inside the sandbox at an ISO time, so date tests are stable.
function fakeDateSource(iso) {
  return `(() => {
    const Real = Date, fixed = new Real(${JSON.stringify(iso)}).getTime();
    class FakeDate extends Real {
      constructor(...a) { a.length ? super(...a) : super(fixed); }
      static now() { return fixed; }
    }
    globalThis.Date = FakeDate;
  })();`;
}

/** A saved-history entry: sets is {exerciseId: [{weight, reps, repsL?, logged}]} */
export function session({ id, date, category = 'Chest & Abs', sets, orders = {}, notes = {} }) {
  return { id, date, category, sets, orders, notes };
}

/** A state object in the stored format, built on the app's own starting catalog. */
export function stateWith(
  app,
  { history = [], sessionSets = {}, orders = {}, category = null } = {},
) {
  const s = app.json('fresh()');
  s.history = history;
  s.session.sets = sessionSets;
  s.session.orders = orders;
  s.category = category;
  return s;
}

export const row = (weight, reps, extra = {}) => ({
  weight,
  reps,
  repsL: null,
  logged: true,
  ...extra,
});
