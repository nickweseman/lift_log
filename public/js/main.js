// Top-level render(), event listeners (pull-to-sync, online, tab focus, other tabs), and startup.
// Loaded last: everything it calls is defined by the files above.

function autoGrow(el) {
  if (!el || !el.style) return;
  el.style.height = 'auto';
  const border = Math.max(0, (el.offsetHeight || 0) - (el.clientHeight || 0));
  if (el.scrollHeight) el.style.height = el.scrollHeight + border + 'px';
}

function autoGrowAll() {
  for (const el of document.querySelectorAll('textarea.field')) autoGrow(el);
}

// Small line above the page title: today's date, or how many sessions are saved.
function eyebrowText() {
  if (page === 'today')
    return new Date().toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    });
  const n = state.history.length;
  return page === 'history' ? `${n} saved session${n === 1 ? '' : 's'}` : 'Lift Log';
}

function render() {
  const labels = {
    today: 'Today’s workout 🏋️',
    notes: 'Notes',
    history: 'Workout history',
    settings: 'Settings',
  };
  $('title').textContent = editingExercise
    ? 'Edit exercise'
    : editingSession
      ? 'Edit session'
      : adding
        ? 'New exercise'
        : selected
          ? 'Log exercise'
          : addingGym
            ? 'New gym'
            : editingGym
              ? 'Edit gym'
              : selectedGym
                ? 'Gym notes'
                : labels[page];
  // Inner screens show their own .heading bar; the page title stays for screen readers only.
  const inner =
    editingExercise ||
    editingSession ||
    adding ||
    selected ||
    (page === 'notes' && (addingGym || editingGym || selectedGym));
  $('top').className = inner ? 'top sub' : 'top';
  $('eyebrow').textContent = eyebrowText();
  $('view').innerHTML = editingExercise
    ? editExerciseForm()
    : editingSession
      ? sessionEditor()
      : adding
        ? addExerciseForm()
        : selected
          ? detail()
          : page === 'today'
            ? home()
            : page === 'notes'
              ? notesView()
              : page === 'history'
                ? historyView()
                : settings();
  $('nav').innerHTML = [
    ['today', 'dumbbell', 'Today'],
    ['notes', 'note', 'Notes'],
    ['history', 'clock', 'History'],
    ['settings', 'sliders', 'Settings'],
  ]
    .map(
      ([key, symbol, label]) =>
        `<button class="nav ${page === key ? 'active' : ''}" onclick="go('${key}')" ${page === key ? 'aria-current="page"' : ''}>${icon(symbol)}${label}</button>`,
    )
    .join('');
  autoGrowAll();
}

document.addEventListener('input', (e) => {
  if (e.target?.tagName === 'TEXTAREA' && e.target.classList?.contains('field')) autoGrow(e.target);
});

document.addEventListener(
  'touchstart',
  (e) => {
    if (window.scrollY <= 5) {
      pullStartY = e.touches[0].clientY;
      pullStartedAt = Date.now();
    }
  },
  { passive: true },
);

document.addEventListener(
  'touchend',
  (e) => {
    if (pullStartY != null) {
      const distance = e.changedTouches[0].clientY - pullStartY;
      if (distance > 85 && window.scrollY <= 5 && Date.now() - pullStartedAt < 2200) {
        manualSync();
      }
      pullStartY = null;
    }
  },
  { passive: true },
);

window.addEventListener('online', () => {
  if (dirty && !needsPull) push();
  else pull(true);
});

window.addEventListener('visibilitychange', () => {
  // Leaving the app: upload now instead of waiting out PUSH_DELAY (the phone may suspend the page).
  if (document.hidden) {
    if (dirty) {
      clearTimeout(syncTimer);
      push();
    }
    return;
  }
  if (navigator.onLine) {
    if (dirty && !needsPull) push();
    else pull(true);
  }
});

window.addEventListener('storage', (e) => {
  if (e.key === KEY && !dirty) {
    try {
      state = JSON.parse(e.newValue);
      render();
    } catch {}
  }
});

render();

if ('serviceWorker' in navigator)
  window.addEventListener('load', () =>
    navigator.serviceWorker.register('./sw.js').catch(() => {}),
  );

pull(true);
