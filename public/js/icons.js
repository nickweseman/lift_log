// Inline SVG icons (stroke = currentColor, sized by .icon in app.css). Paths only: no <circle>, so the
// chart's own marks stay the only circles on the logger.

const ICONS = {
  dumbbell: 'M6.5 6.5v11M3.5 9v6M17.5 6.5v11M20.5 9v6M6.5 12h11',
  note: 'M6 3.5h8.5L19 8v12.5H6zM14 3.5v5h5M9 13h7M9 16.5h5',
  clock: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 7.5V12l3 2',
  sliders:
    'M4 7h9M17 7h3M4 17h3M11 17h9M15 5a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM9 15a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  back: 'M15 5l-7 7 7 7',
  chevron: 'M9 5l7 7-7 7',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  close: 'M6 6l12 12M18 6L6 18',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  trash: 'M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5',
  sync: 'M19.5 12a7.5 7.5 0 0 1-13.3 4.8M4.5 12a7.5 7.5 0 0 1 13.3-4.8M18.5 3.5v4h-4M5.5 20.5v-4h4',
  download: 'M12 4v11M7.5 11l4.5 4.5 4.5-4.5M4.5 19.5h15',
  upload: 'M12 15.5v-11M7.5 9L12 4.5 16.5 9M4.5 19.5h15',
  trophy:
    'M8 4h8v6a4 4 0 0 1-8 0zM8 5.5H4.5c0 3 1.3 5 3.7 5.3M16 5.5h3.5c0 3-1.3 5-3.7 5.3M12 14v6M8.5 20.5h7',
  trendDown: 'M4 7l6 6 4-4 6 7M20 11v5h-5',
};

function icon(name) {
  return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${ICONS[name]}"/></svg>`;
}

// Card shown where a list has nothing in it yet. text is trusted HTML: esc() any user text first.
function emptyState(name, text) {
  return `<div class="card empty">${icon(name)}<p>${text}</p></div>`;
}
