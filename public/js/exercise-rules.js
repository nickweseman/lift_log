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

function category(e) {
  return groups(e)[0];
}

function isChestOrder(e) {
  return /chest press|incline press/i.test(e.name);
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
