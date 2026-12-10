// Deploy-shape checks: files the browser, service worker and Netlify expect really exist.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, PUBLIC, scriptOrder } from './helpers/load-app.mjs';

const read = (...p) => readFileSync(path.join(...p), 'utf8');
const precache = () => {
  const list = read(PUBLIC, 'sw.js').match(/const PRECACHE = \[([\s\S]*?)\]/)[1];
  return [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]);
};

test('index.html loads scripts that exist, ending with main.js', () => {
  const scripts = scriptOrder();
  assert.ok(scripts.length > 5);
  for (const s of scripts) assert.ok(existsSync(path.join(PUBLIC, s)), s);
  assert.equal(scripts.at(-1), 'js/main.js');
});

test('every precached file exists (one 404 breaks the service worker install)', () => {
  for (const p of precache()) {
    if (p === './') continue;
    assert.ok(existsSync(path.join(PUBLIC, p)), p);
  }
});

test('every script and stylesheet the page loads is precached for offline use', () => {
  const cached = new Set(precache().map((p) => p.replace(/^\.\//, '')));
  const html = read(PUBLIC, 'index.html');
  const css = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);
  for (const f of [...scriptOrder(), ...css, 'index.html', 'manifest.webmanifest']) {
    assert.ok(cached.has(f), `${f} missing from sw.js PRECACHE`);
  }
});

test('manifest icons exist', () => {
  const manifest = JSON.parse(read(PUBLIC, 'manifest.webmanifest'));
  for (const icon of manifest.icons) assert.ok(existsSync(path.join(PUBLIC, icon.src)), icon.src);
});

test('netlify.toml publishes public/ and routes /api/sync to the function', () => {
  const toml = read(ROOT, 'netlify.toml');
  assert.match(toml, /publish = "public"/);
  assert.match(toml, /functions = "netlify\/functions"/);
  assert.match(toml, /from = "\/api\/sync"\s+to = "\/\.netlify\/functions\/sync"\s+status = 200/);
  assert.ok(existsSync(path.join(ROOT, 'netlify/functions/sync.mjs')));
});

test('netlify.toml is well-formed: every line is blank, a comment, a [table], or key = value', () => {
  const lines = read(ROOT, 'netlify.toml').split(/\r?\n/);
  const ok =
    /^\s*(#.*)?$|^\s*\[\[?[\w.]+\]\]?\s*$|^\s*[\w.-]+\s*=\s*("[^"]*"|\d+|true|false)\s*(#.*)?$/;
  lines.forEach((line, i) => assert.match(line, ok, `netlify.toml line ${i + 1}: ${line}`));
  for (const table of ['[build]', '[functions]', '[[redirects]]']) {
    assert.ok(
      lines.some((l) => l.trim() === table),
      `missing ${table}`,
    );
  }
});
