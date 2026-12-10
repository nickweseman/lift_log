// Constants and the starting exercise catalog used on a brand-new device.

const initial = [
  [
    'Shoulder press · Matrix (side handles)',
    'Shoulders',
    '80',
    'Matrix side handles, not neutral.',
    '',
  ],
  [
    'Shoulder press · Hammer Strength',
    'Shoulders',
    '100',
    '8×100, 7, 6, 5 (previous: 8×100, 7, 5)',
    '8×100 · 7×100 · 6×100 · 5×100',
  ],
  [
    'Rear delt · Pec deck',
    'Shoulders',
    '107.5',
    '11×105, 8×107.5, 5×107.5',
    '11×105 · 8×107.5 · 5×107.5',
  ],
  [
    'Leg press · Back on floor',
    'Legs',
    '5 × 45 plates',
    '45+45+45+45+45. Record plate setup; actual load depends on machine.',
    '',
  ],
  ['Hack squat', 'Legs', '45', '12×45, 10×45, 7×45', '12×45 · 10×45 · 7×45'],
  [
    'Cable side deltoids',
    'Shoulders',
    '10',
    'R/L reps: 12R/13L, 13R/14L, 11R/11L, 10R/10L ×10. Previous: 8/9, 9/9, 9/9, 7/7 ×10. Tried 15: 4R/2L. Enter reps like 12R/13L.',
    '12R/13L×10 · 13R/14L×10 · 11R/11L×10 · 10R/10L×10',
  ],
  [
    'Chest press · Hammer Strength',
    'Chest',
    '90',
    '6×90, 6×90, 5×90. When first: 8×90, 6×90, 7×85.',
    '6×90 · 6×90 · 5×90',
  ],
  ['Chest press · Matrix', 'Chest', '135', '9×135 when done second.', '9×135'],
  [
    'Incline press · Hammer Strength',
    'Chest',
    '80',
    '7×80, 6×80. Previous 7×80, 6×80, 5×80 when second. 8×80 when first.',
    '7×80 · 6×80',
  ],
  [
    'Triceps extension',
    'Triceps',
    '110',
    '12×100, 10×105, 8×110, 6×110',
    '12×100 · 10×105 · 8×110 · 6×110',
  ],
  [
    'Triceps extension · Durham/Scott',
    'Triceps',
    '140',
    'Different-looking machine. 13×130, 10×140.',
    '13×130 · 10×140',
  ],
  ['Triceps press', 'Triceps', '95', '', ''],
  ['Back row · Hammer Strength', 'Back', '80', '8×80, 10×75', '8×80 · 10×75'],
  ['Assisted pull-up', 'Back', '30', '9×30 assistance (less assistance = harder).', '9×30'],
  ['Assisted pull-up · Rest days', 'Back', '110', 'Rest days only; assistance = 110.', ''],
  ['Back extension', 'Back', '170', 'Target 6–12 reps. 11×170.', '11×170'],
  ['Bicep curl', 'Biceps', '85', '8×85 at the very end.', '8×85'],
  ['Lat pulldown · Hammer Strength', 'Back', '85', '8×85 at end, but before biceps.', '8×85'],
  ['Ab crunch · Hammer Strength', 'Abs', '55', 'Target 6–12 reps. 11×55, 9×55.', '11×55 · 9×55'],
  ['Ab crunch · Matrix circuit', 'Abs', '', 'Target 6–12 reps.', ''],
].map((v, i) => ({
  id: 'e' + i,
  name: v[0],
  group: v[1],
  weight: v[2],
  notes: v[3],
  previous: v[4],
}));

const CATS = ['Chest & Abs', 'Back', 'Shoulders & Legs', 'Other'];

const KEY = 'pf-liftlog-v2';

const PLATES = [45, 35, 25, 10, 5, 2.5];
