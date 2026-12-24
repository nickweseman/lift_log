// Progress chart on the logger: each saved session's best weight (default) or best single-set reps
// (when chartMetric is 'reps') over time, one line per order position for order-tracked exercises.
// Inline SVG; tap or drag to read a session.

// Fixed color per position (validated on a #1d2029 card, dark mode; the card is now the slightly darker #1a1d26, all pairs).
const ORDER_COLORS = { first: '#338ced', second: '#e76624', third: '#00a888' };
const SINGLE_COLOR = ORDER_COLORS.first;
const CHART = { w: 340, h: 150, left: 34, right: 10, top: 10, bottom: 22 };

let chartPoints = []; // points of the chart on screen, for chartHover()

// One point per saved session with logged sets. Weight-based: best weight (bestOf) and the most
// reps at that weight. Rep-based: most reps in a single logged set across the session.
function chartSeries(id) {
  const e = ex(id),
    tracked = tracksOrder(e),
    metric = chartMetric(e),
    points = [];
  for (const h of state.history) {
    const done = h.sets?.[id]?.filter((s) => s.logged) || [];
    const t = new Date(h.date).getTime();
    if (!done.length || Number.isNaN(t)) continue;
    const weight = bestOf(
      e,
      done.map((s) => Number(s.weight) || 0),
    );
    const reps =
      metric === 'reps'
        ? Math.max(
            ...done.map((s) =>
              Math.max(Number(s.reps) || 0, s.repsL == null ? 0 : Number(s.repsL) || 0),
            ),
          )
        : Math.max(
            ...done
              .filter((s) => (Number(s.weight) || 0) === weight)
              .map((s) => Number(s.reps) || 0),
          );
    points.push({
      t,
      weight,
      reps,
      sets: done.length,
      metric,
      order: tracked ? h.orders?.[id] || DEFAULT_ORDER : null,
    });
  }
  return points.sort((a, b) => a.t - b.t);
}

// Round tick values covering lo..hi: about 3 gridlines. Whole-number steps when whole is true (reps),
// else 2.5/5/10/25/50... steps (weights).
function chartTicks(lo, hi, whole = false) {
  const span = Math.max(hi - lo, whole ? 2 : 5);
  const pow = 10 ** Math.floor(Math.log10(span / 3));
  const mults = whole ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10];
  const step = Math.max(
    whole ? 1 : 2.5,
    mults.map((m) => m * pow).find((s) => span / s <= 3),
  );
  const start = Math.floor(lo / step) * step,
    end = Math.ceil(hi / step) * step;
  const ticks = [];
  for (let v = start; v <= end + 1e-9; v += step) ticks.push(Math.round(v * 10) / 10);
  if (ticks.length < 2) ticks.push(start + step);
  return ticks;
}

function progressChart(id) {
  const e = ex(id),
    points = chartSeries(id);
  chartPoints = [];
  if (points.length < 2) return '';
  const isReps = chartMetric(e) === 'reps';
  const val = (p) => (isReps ? p.reps : p.weight);
  const ticks = chartTicks(Math.min(...points.map(val)), Math.max(...points.map(val)), isReps);
  const { w, h, left, right, top, bottom } = CHART;
  const t0 = points[0].t,
    t1 = points.at(-1).t,
    y0 = ticks[0],
    y1 = ticks.at(-1);
  const x = (t) =>
    left + (t1 === t0 ? (w - left - right) / 2 : ((t - t0) / (t1 - t0)) * (w - left - right));
  const y = (v) => top + (1 - (v - y0) / (y1 - y0)) * (h - top - bottom);
  chartPoints = points.map((p) => ({ ...p, x: x(p.t), y: y(val(p)) }));

  const orders =
    e && tracksOrder(e) ? ORDERS.filter((o) => points.some((p) => p.order === o)) : [null];
  const color = (o) => (o ? ORDER_COLORS[o] : SINGLE_COLOR);
  const grid = ticks
    .map(
      (v) =>
        `<line x1="${left}" x2="${w - right}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${left - 6}" y="${y(v) + 3.5}" text-anchor="end">${v}</text>`,
    )
    .join('');
  const fmtDay = (t) =>
    new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const axis = `<text x="${left}" y="${h - 6}">${esc(fmtDay(t0))}</text><text x="${w - right}" y="${h - 6}" text-anchor="end">${esc(fmtDay(t1))}</text>`;
  const lines = orders
    .map((o) => {
      const pts = chartPoints.filter((p) => p.order === o);
      const path = pts
        .map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
        .join('');
      const dots = pts
        .map(
          (p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4" fill="${color(o)}"/>`,
        )
        .join('');
      return `<path d="${path}" stroke="${color(o)}"/>${dots}`;
    })
    .join('');
  const legend =
    orders.length > 1
      ? `<div class="chartlegend">${orders.map((o) => `<span><i style="background:${color(o)}"></i>${orderLabel(o)}</span>`).join('')}</div>`
      : '';
  const what = isReps
    ? 'Best set per session'
    : assisted(e)
      ? 'Assistance per session · lower is stronger'
      : 'Best weight per session';
  const unit = isReps ? 'reps' : plateLoaded(e) ? 'lb per side' : 'lb';
  return `<div class="section">Progress <span class="tiny">· ${what} (${unit})</span></div><div class="card chartcard">${legend}<div class="chartwrap"><svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(what)}, ${points.length} sessions" onpointermove="chartHover(event)" onpointerdown="chartHover(event)" onpointerleave="chartHover(null)">${grid}${axis}${lines}<line class="cursor" x1="0" x2="0" y1="${top}" y2="${h - bottom}" visibility="hidden"/></svg><div class="charttip" id="chartTip" hidden></div></div></div>`;
}

// The chart point nearest to an x position in chart units.
function nearestChartPoint(chartX) {
  let best = null;
  for (const p of chartPoints)
    if (!best || Math.abs(p.x - chartX) < Math.abs(best.x - chartX)) best = p;
  return best;
}

function chartTipText(p) {
  const day = new Date(p.t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const order = p.order ? ' · ' + orderLabel(p.order) : '';
  if (p.metric === 'reps')
    return `${p.reps} ${p.reps === 1 ? 'rep' : 'reps'} · ${p.sets} ${p.sets === 1 ? 'set' : 'sets'} · ${day}${order}`;
  return `${p.weight} lb × ${p.reps} · ${day}${order}`;
}

// Tap/drag readout: a hairline at the nearest session and a tooltip with its date, value and reps.
function chartHover(event) {
  const tip = $('chartTip'),
    svg = event?.currentTarget,
    cursor = document.querySelector('svg.chart .cursor');
  if (!tip || !cursor) return;
  if (!event || !svg?.getBoundingClientRect) {
    tip.hidden = true;
    cursor.setAttribute('visibility', 'hidden');
    return;
  }
  const box = svg.getBoundingClientRect();
  const p = nearestChartPoint(((event.clientX - box.left) / box.width) * CHART.w);
  if (!p) return;
  cursor.setAttribute('x1', p.x);
  cursor.setAttribute('x2', p.x);
  cursor.setAttribute('visibility', 'visible');
  tip.textContent = chartTipText(p);
  tip.style.left = `${Math.min(Math.max((p.x / CHART.w) * 100, 18), 82)}%`;
  tip.hidden = false;
}
