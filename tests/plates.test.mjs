import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadApp } from './helpers/load-app.mjs';

const app = loadApp();

test('plateTotal sums and rounds to 0.1', () => {
  assert.equal(app.run('plateTotal([45, 25, 2.5])'), 72.5);
  assert.equal(app.run('plateTotal([])'), 0);
  assert.equal(app.run("plateTotal(['45', '10'])"), 55);
});

test('fromWeight builds the greedy heaviest-first breakdown', () => {
  assert.deepEqual(app.json('fromWeight(225)'), [45, 45, 45, 45, 45]);
  assert.deepEqual(app.json('fromWeight(47.5)'), [45, 2.5]);
  assert.deepEqual(app.json('fromWeight(85)'), [45, 35, 5]);
  assert.deepEqual(app.json('fromWeight(0)'), []);
  assert.deepEqual(app.json('fromWeight(-10)'), []);
  assert.deepEqual(app.json("fromWeight('abc')"), []);
});

test('fromWeight rounds to the nearest 0.5 lb and caps at 30 plates', () => {
  assert.deepEqual(app.json('fromWeight(2.6)'), [2.5]);
  assert.equal(app.run('fromWeight(100000).length'), 30);
});

test('plateList prefers stored plates, else derives them from weight', () => {
  assert.deepEqual(app.json('plateList({plates:[25,25], weight:999})'), [25, 25]);
  assert.deepEqual(app.json('plateList({weight:90})'), [45, 45]);
  // returns a copy, not the stored array
  assert.equal(
    app.run('(() => { const r = {plates:[5]}; return plateList(r) !== r.plates })()'),
    true,
  );
});

test('labels', () => {
  assert.equal(app.run('plateLabel({plates:[45,10]})'), '45 + 10');
  assert.equal(app.run('plateLabel({weight:0})'), 'No plates');
  assert.equal(app.run("weightLabel({id:'e3'}, {plates:[45]})"), '45 / side');
  assert.equal(app.run("weightLabel({id:'e9'}, {weight:110})"), '110 lb');
});
