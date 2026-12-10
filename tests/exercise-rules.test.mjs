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

test('category is the first group', () => {
  assert.equal(app.run(`category({name:'x', groups:['Back','Other']})`), 'Back');
});

test('every starting exercise lands in at least one known category', () => {
  const cats = app.json('CATS');
  for (const e of app.json('initial')) {
    const g = groupsOf(e);
    assert.ok(g.length > 0 && g.every((c) => cats.includes(c)), e.name);
  }
});

test('chest order applies only to chest and incline presses', () => {
  assert.equal(app.run(`isChestOrder({name:'Chest press · Matrix'})`), true);
  assert.equal(app.run(`isChestOrder({name:'Incline press · Hammer Strength'})`), true);
  assert.equal(app.run(`isChestOrder({name:'Shoulder press'})`), false);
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
