// Plate-loaded exercises: per-side plate lists and their summed weight.

function plateTotal(plates) {
  return Math.round(plates.reduce((sum, p) => sum + Number(p), 0) * 10) / 10;
}

function fromWeight(weight) {
  let left = Math.max(0, Math.round((Number(weight) || 0) * 2) / 2),
    arr = [];
  for (const plate of PLATES) {
    while (left >= plate - 0.0001 && arr.length < 30) {
      arr.push(plate);
      left = Math.round((left - plate) * 10) / 10;
    }
  }
  return arr;
}

function plateList(row) {
  return Array.isArray(row.plates) ? row.plates.slice() : fromWeight(row.weight);
}

function plateLabel(row) {
  const plates = plateList(row);
  return plates.length ? plates.join(' + ') : 'No plates';
}

function weightLabel(e, row) {
  return plateLoaded(e) ? plateLabel(row) + ' / side' : String(row.weight) + ' lb';
}
