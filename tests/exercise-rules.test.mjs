import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadApp } from './helpers/load-app.mjs';

const app = loadApp();
const groupsOf = (e) => app.json(`groups(${JSON.stringify(e)})`);

test('explicit groups array wins over name inference', () => {
  assert.deepEqual(groupsOf({ name: 'Bicep curl', groups: ['Other'] }), ['Other']);
});

test('legacy exercises infer groups from name and old single group', () => {
  assert.deepEqual(groupsOf({ name: 'Assisted pull-up · Rest days', group: 'Back' }), [
    'Chest & Abs',
    'Shoulders & Legs',
  ]);
  assert.deepEqual(groupsOf({ name: 'Ab crunch · Matrix circuit', group: 'Abs' }), [
    'Chest & Abs',
    'Back',
    'Shoulders & Legs',
  ]);
  assert.deepEqual(groupsOf({ name: 'Incline press', group: '' }), ['Chest & Abs']);
  assert.deepEqual(groupsOf({ name: 'Triceps press', group: 'Triceps' }), ['Chest & Abs']);
  assert.deepEqual(groupsOf({ name: 'Lat pulldown', group: '' }), ['Back']);
  assert.deepEqual(groupsOf({ name: 'Bicep curl', group: 'Biceps' }), ['Back']);
  assert.deepEqual(groupsOf({ name: 'Hack squat', group: 'Legs' }), ['Shoulders & Legs']);
  assert.deepEqual(groupsOf({ name: 'Rear delt', group: '' }), ['Shoulders & Legs']);
  assert.deepEqual(groupsOf({ name: 'Mystery machine', group: '' }), ['Other']);
});

test('every starting exercise lands in at least one known category', () => {
  const cats = app.json('CATS');
  for (const e of app.json('initial')) {
    const g = groupsOf(e);
    assert.ok(g.length > 0 && g.every((c) => cats.includes(c)), e.name);
  }
});

test('order tracking defaults on for chest and incline presses only', () => {
  assert.equal(app.run(`tracksOrder({name:'Chest press · Matrix'})`), true);
  assert.equal(app.run(`tracksOrder({name:'Incline press · Hammer Strength'})`), true);
  assert.equal(app.run(`tracksOrder({name:'Decline Chest Press Matrix Magnum'})`), true);
  assert.equal(app.run(`tracksOrder({name:'Shoulder press'})`), false);
  assert.equal(app.run(`tracksOrder(undefined)`), false);
});

test('an explicit trackOrder flag overrides the name rule', () => {
  assert.equal(app.run(`tracksOrder({name:'Ab crunch', trackOrder: true})`), true);
  assert.equal(app.run(`tracksOrder({name:'Chest press', trackOrder: false})`), false);
});

test('orderFromNote reads the position the user wrote', () => {
  const cases = {
    '1st ab': 'first',
    '1st ab exercise': 'first',
    'Done first this time.': 'first',
    '2nd': 'second',
    '2nd ab. ': 'second',
    '2nd before lat pulldown.': 'second',
    '2nd chest exercise and after abs.': 'second',
    '3rd after biceps. Before row machine.': 'third',
    '3rd (after triceps press though so really 4th).': 'third',
    'Done 4th instead of 3rd this time.': 'third',
    'Last after biceps.': 'third',
    'Always last.': 'third',
    'Second after decline.': 'second',
    'Third.': 'third',
    // no position word
    'Felt it in the back.': null,
    'Before biceps': null,
    '': null,
    // set numbers and times are not positions
    'Lots of rest before 2nd set.': null,
    'I did 100 on accident for that first set.': null,
    'Skipped the last set.': null,
    'Pause for 1 second at the top.': null,
    'Pause for 1 second. Did it second after chest.': 'second',
  };
  for (const [note, expected] of Object.entries(cases))
    assert.equal(app.run(`orderFromNote(${JSON.stringify(note)})`), expected, note);
  assert.equal(app.run('orderFromNote(undefined)'), null);
});

test('increment is 2.5 only when set to 2.5, otherwise 5', () => {
  assert.equal(app.run(`interval({increment: 2.5})`), 2.5);
  assert.equal(app.run(`interval({increment: '2.5'})`), 2.5);
  assert.equal(app.run(`interval({increment: 10})`), 5);
  assert.equal(app.run(`interval({})`), 5);
});

test('R/L reps: explicit flag, else the legacy cable side-delt default', () => {
  assert.equal(app.run(`repsRL({repsRL:true, name:'x'})`), true);
  assert.equal(app.run(`repsRL({name:'Cable side deltoids'})`), true);
  assert.equal(app.run(`repsRL({repsRL:false, name:'Cable side deltoids'})`), false);
  assert.equal(app.run(`repsRL({name:'Bicep curl'})`), false);
  assert.equal(app.run(`repsRL(undefined)`), false);
});

test('plate loaded: explicit flag, else default on for leg press (e3) and hack squat (e4)', () => {
  assert.equal(app.run(`plateLoaded({id:'e3'})`), true);
  assert.equal(app.run(`plateLoaded({id:'e4'})`), true);
  assert.equal(app.run(`plateLoaded({id:'e4', plateLoaded:false})`), false);
  assert.equal(app.run(`plateLoaded({id:'e9'})`), false);
  assert.equal(app.run(`plateLoaded({id:'x', plateLoaded:true})`), true);
});

test('chartMetric defaults to weight and accepts reps', () => {
  assert.equal(app.run(`chartMetric({})`), 'weight');
  assert.equal(app.run(`chartMetric(undefined)`), 'weight');
  assert.equal(app.run(`chartMetric({chartMetric:'weight'})`), 'weight');
  assert.equal(app.run(`chartMetric({chartMetric:'reps'})`), 'reps');
  assert.equal(app.run(`chartMetric({chartMetric:'other'})`), 'weight');
});

test('sort rank accepts integers 1-10 only', () => {
  assert.equal(app.run(`sortRank({sortOrder: 1})`), 1);
  assert.equal(app.run(`sortRank({sortOrder: '10'})`), 10);
  for (const bad of ['0', '11', '2.5', 'null', "''"]) {
    assert.equal(app.run(`sortRank({sortOrder: ${bad}})`), null, bad);
  }
});

test('ranked exercises sort before unranked, ascending', () => {
  const names = app.json(
    `[{name:'none'},{name:'r3',sortOrder:3},{name:'r1',sortOrder:1}].sort(exerciseSort).map(e=>e.name)`,
  );
  assert.deepEqual(names, ['r1', 'r3', 'none']);
});
