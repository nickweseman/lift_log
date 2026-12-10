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

// FIRST vs SECOND / AFTER tracking: sessions are compared only with sessions done in the same position.
// Explicit trackOrder flag, else on for chest and incline presses (the original, name-based rule).
function tracksOrder(e) {
  return (
    e?.trackOrder === true ||
    (e?.trackOrder == null && /chest press|incline press/i.test(e?.name || ''))
  );
}

// Position in the workout from a note the user wrote, e.g. "1st ab", "2nd before lat pulldown",
// "Last after biceps". Returns 'first', 'after', or null when the note names no position.
// Skips set numbers ("2nd set", "first set") and times ("1 second").
function orderFromNote(note) {
  const text = String(note || '');
  const re = /\b(1st|first|2nd|second|3rd|third|\d+th|fourth|fifth|sixth|last)\b/gi;
  for (let m; (m = re.exec(text));) {
    if (/^\s+sets?\b/i.test(text.slice(re.lastIndex))) continue;
    if (/^second$/i.test(m[1]) && /\d\s*$/.test(text.slice(0, m.index))) continue;
    return /^(1st|first)$/i.test(m[1]) ? 'first' : 'after';
  }
  return null;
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

function sortRank(e) {
  const n = Number(e?.sortOrder);
  return Number.isInteger(n) && n >= 1 && n <= 10 ? n : null;
}

function exerciseSort(a, b) {
  return (sortRank(a) ?? Infinity) - (sortRank(b) ?? Infinity);
}
