// Pure rules about one exercise: workout groups, chest order, increments, R/L reps, plate mode, sort rank.

function groups(e) {
  if (Array.isArray(e.groups)) return e.groups;
  const n = e.name.toLowerCase(),
    g = (e.group || '').toLowerCase();
  if (n.includes('rest days') && n.includes('pull-up')) return ['Chest & Abs', 'Shoulders & Legs'];
  if (g === 'abs' || n.includes('ab crunch')) return ['Chest & Abs', 'Back', 'Shoulders & Legs'];
  if (g === 'chest' || g === 'triceps' || /chest press|incline press|triceps/.test(n))
    return ['Chest & Abs'];
  if (g === 'back' || g === 'biceps' || /pull-up|pulldown|row|back extension|bicep/.test(n))
    return ['Back'];
  if (['shoulders', 'legs'].includes(g) || /shoulder|delt|leg press|squat/.test(n))
    return ['Shoulders & Legs'];
  return ['Other'];
}

// Order tracking: an exercise's sessions are compared only with sessions done in the same position.
// Positions: 'first', 'second', 'third' (= third or later). Stored data from before V14 may still say
// 'after' (meaning second or later) until migrateState() converts it.
const ORDERS = ['first', 'second', 'third'];
const ORDER_LABELS = { first: 'FIRST', second: 'SECOND', third: 'THIRD / AFTER' };
const DEFAULT_ORDER = 'second'; // an untapped session (the old SECOND / AFTER default)

function orderLabel(order) {
  return ORDER_LABELS[order] || ORDER_LABELS[DEFAULT_ORDER];
}

// Explicit trackOrder flag, else on for chest and incline presses (the original, name-based rule).
function tracksOrder(e) {
  return (
    e?.trackOrder === true ||
    (e?.trackOrder == null && /chest press|incline press/i.test(e?.name || ''))
  );
}

// Position in the workout from a note the user wrote, e.g. "1st ab", "2nd before lat pulldown",
// "Last after biceps". Returns 'first', 'second', 'third' (3rd, 4th, ..., last) or null when the note
// names no position. Skips set numbers ("2nd set", "first set") and times ("1 second").
function orderFromNote(note) {
  const text = String(note || '');
  const re = /\b(1st|first|2nd|second|3rd|third|\d+th|fourth|fifth|sixth|last)\b/gi;
  for (let m; (m = re.exec(text));) {
    if (/^\s+sets?\b/i.test(text.slice(re.lastIndex))) continue;
    if (/^second$/i.test(m[1]) && /\d\s*$/.test(text.slice(0, m.index))) continue;
    if (/^(1st|first)$/i.test(m[1])) return 'first';
    if (/^(2nd|second)$/i.test(m[1])) return 'second';
    return 'third';
  }
  return null;
}

// Machine (equipment line) of an exercise, e.g. 'Hammer Strength' or 'Matrix Ultra'. Before V14 it was
// typed into the name; splitMachine() finds it there for the one-time migration in migrateState().
const KNOWN_MACHINES = [
  'Hammer Strength',
  'Matrix Ultra',
  'Matrix Versa',
  'Matrix Magnum',
  'Matrix Aura',
  'Elevate Core',
  'Captains Chair',
];
const MACHINE_IN_NAME =
  /\b(Hammer Strength|Matrix (?:Ultra|Versa|Magnum|Aura)|Elevate Core|Captain['’]?s Chair)\b/i;

// 'Shoulder press · Hammer Strength' -> {name: 'Shoulder press', machine: 'Hammer Strength'}.
// Names with no known machine, and "Notes on ..." entries, come back unchanged with machine ''.
function splitMachine(name) {
  const text = String(name || '');
  const m = text.match(MACHINE_IN_NAME);
  if (!m || /^\s*notes\b/i.test(text)) return { name: text, machine: '' };
  const machine = KNOWN_MACHINES.find(
    (k) => k.toLowerCase() === m[1].replace(/['’]/, '').toLowerCase(),
  );
  const before = text.slice(0, m.index).replace(/\s*[·-]\s*$/, ''); // drop "Name · " / "Name - "
  const after = text.slice(m.index + m[0].length);
  const cleaned = (before + ' ' + after)
    .replace(/\(\s*\)/g, '') // "Chest press (Hammer Strength)" leaves "()"
    .replace(/,\s*,/g, ',') // "Row, Hammer Strength, wide" leaves ",,"
    .replace(/\s+/g, ' ')
    .replace(/\s+([),.])/g, '$1')
    .replace(/^[\s·-]+|[\s·-]+$/g, '');
  return cleaned ? { name: cleaned, machine } : { name: text, machine: '' };
}

// Name as plain text with its machine, for confirm dialogs, aria labels and pop-ups.
function fullName(e) {
  if (!e) return '';
  return e.machine ? `${e.name} · ${e.machine}` : e.name;
}

// Name as HTML with the machine as a chip right after it. Uses esc() from store.js (at call time).
function exerciseTitle(e, fallback = '') {
  if (!e) return esc(fallback);
  return esc(e.name) + (e.machine ? ` <span class="machine">${esc(e.machine)}</span>` : '');
}

// FIRST rotation: the user starts each workout with a different exercise of the rotation, always the one
// done FIRST least recently (nextFirst() in progress.js). Explicit firstRotation flag, else on for the
// chest/incline/decline presses. Only order-tracked exercises take part.
function inFirstRotation(e) {
  if (!tracksOrder(e)) return false;
  return (
    e?.firstRotation === true ||
    (e?.firstRotation == null && /chest press|incline press/i.test(e?.name || ''))
  );
}

// Assisted machines (e.g. assisted pull-up): the weight helps, so LESS weight is stronger. Explicit
// flag, else on when the name contains "assisted". Flips "best weight" for PRs, regressions, the PR
// badge, defaults and the go-up cue.
function assisted(e) {
  return e?.assisted === true || (e?.assisted == null && /assisted/i.test(e?.name || ''));
}

// The strongest of some weights: heaviest, or lightest when assisted.
function bestOf(e, weights) {
  return assisted(e) ? Math.min(...weights) : Math.max(...weights);
}

// Is weight a stronger than weight b?
function isStronger(e, a, b) {
  return assisted(e) ? a < b : a > b;
}

function interval(e) {
  return Number(e.increment) === 2.5 ? 2.5 : 5;
}

function repsRL(e) {
  return e?.repsRL === true || (e?.repsRL == null && /cable side/i.test(e?.name || ''));
}

function plateLoaded(e) {
  return e?.plateLoaded === true || (e?.plateLoaded == null && ['e3', 'e4'].includes(e?.id));
}

// Progress chart and list badge ("Best") metric: 'weight' (default) or 'reps' (best single set, for rep-based exercises).
function chartMetric(e) {
  return e?.chartMetric === 'reps' ? 'reps' : 'weight';
}

function sortRank(e) {
  const n = Number(e?.sortOrder);
  return Number.isInteger(n) && n >= 1 && n <= 10 ? n : null;
}

function exerciseSort(a, b) {
  return (sortRank(a) ?? Infinity) - (sortRank(b) ?? Infinity);
}
