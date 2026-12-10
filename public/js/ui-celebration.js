// Full-screen PR celebration and regression alert overlays.

function dismissPR() {
  const host = $('celebration');
  if (host) host.innerHTML = '';
}

function celebratePR(type, detail, name) {
  const host = $('celebration');
  if (!host) return;
  const icons = ['✦', '★', '✧', '💚', '✦', '★'];
  const sparks = Array.from(
    { length: 34 },
    (_, i) =>
      `<span class="spark" style="--x:${(i * 37) % 100}%;--drift:${((i * 47) % 190) - 95}px;--dur:${1.5 + (i % 9) * 0.16}s">${icons[i % icons.length]}</span>`,
  ).join('');
  const title = type === 'weight' ? 'NEW WEIGHT PR!' : 'NEW REP PR!';
  const headline =
    type === 'weight'
      ? `${detail.weight} lb · ${detail.assisted ? '−' : '+'}${Math.round(Math.abs(detail.weight - detail.previous) * 10) / 10} lb${detail.assisted ? ' assistance' : ''}`
      : `+${detail.gained} rep${detail.gained === 1 ? '' : 's'} at ${detail.weight} lb`;
  const explanation =
    type === 'weight'
      ? 'You leveled up. Keep going!'
      : `${detail.currentReps} vs ${detail.previousReps} reps across ${detail.compared} matching set${detail.compared === 1 ? '' : 's'}. Extra and lower-weight sets excluded.`;
  host.innerHTML = `<div class="prscreen" role="dialog" aria-modal="true" aria-label="${title}">${sparks}<div class="prbox"><div class="trophy">🏆</div><h2>${title}</h2><p><b>${esc(headline)}</b></p><small>${esc(name)}<br>${esc(explanation)}</small><button type="button" class="btn" style="display:block;margin:24px auto 0;min-width:190px" onclick="dismissPR()">Awesome! Continue ✓</button></div></div>`;
  host.querySelector('button')?.focus();
}

function showRegression(detail, name) {
  const host = $('celebration');
  if (!host) return;
  const weight = detail.type === 'weight';
  const title = weight
    ? detail.assisted
      ? 'ASSISTANCE WENT UP'
      : 'WEIGHT WENT DOWN'
    : 'REPS WENT DOWN';
  const headline = weight
    ? `${detail.newWeight} lb vs ${detail.oldWeight} lb last time`
    : `${detail.currentReps} vs ${detail.previousReps} reps at ${detail.weight} lb`;
  const explanation = weight
    ? `${detail.assisted ? 'Up' : 'Down'} ${Math.round(Math.abs(detail.oldWeight - detail.newWeight) * 10) / 10} lb${detail.assisted ? ' of assistance' : ''} over ${detail.compared} matching sets.`
    : `Down ${-detail.gained} rep${detail.gained === -1 ? '' : 's'} across ${detail.compared} matching sets. Extra and lower-weight sets excluded.`;
  host.innerHTML = `<div class="prscreen" role="dialog" aria-modal="true" aria-label="${title}"><div class="prbox warning"><div class="trophy">📉</div><h2>${title}</h2><p><b>${esc(headline)}</b></p><small>${esc(name)}<br>${esc(explanation)}<br><br>Some sessions are harder than others. Keep tracking.</small><button type="button" class="btn" style="display:block;margin:24px auto 0;min-width:190px" onclick="dismissPR()">Got it · Continue ✓</button></div></div>`;
  host.querySelector('button')?.focus();
}
