// Deploy-shape checks: files the browser, service worker, Cloudflare Pages and Netlify expect really exist.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, PUBLIC, scriptOrder } from './helpers/load-app.mjs';
import { expectedCache, currentCache } from '../scripts/sw-stamp.mjs';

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

test('favicon and touch icons linked in index.html exist and are precached', () => {
  const cached = new Set(precache().map((p) => p.replace(/^\.\//, '')));
  const html = read(PUBLIC, 'index.html');
  const icons = [...html.matchAll(/<link rel="(?:icon|apple-touch-icon)"[^>]*href="([^"]+)"/g)].map(
    (m) => m[1],
  );
  assert.ok(icons.includes('favicon.ico'), 'index.html should link favicon.ico');
  assert.ok(icons.includes('favicon.svg'), 'index.html should link favicon.svg');
  assert.ok(icons.includes('icon.png'), 'index.html should link apple-touch-icon icon.png');
  for (const f of icons) {
    assert.ok(existsSync(path.join(PUBLIC, f)), f);
    assert.ok(cached.has(f), `${f} missing from sw.js PRECACHE`);
  }
});

test('Cloudflare Pages: /api/sync is served by functions/api/sync.js (route = file path)', async () => {
  assert.ok(existsSync(path.join(ROOT, 'functions/api/sync.js')));
  const mod = await import('../functions/api/sync.js');
  assert.equal(typeof mod.onRequest, 'function');
  // Pages treats every export named onRequest* as a handler; nothing else should be exported.
  assert.deepEqual(Object.keys(mod), ['onRequest']);
});

test('the site has no hardcoded origins (it must work on any host: Netlify, Pages, custom domain)', () => {
  const files = ['index.html', 'sw.js', 'manifest.webmanifest', ...scriptOrder()];
  for (const f of files)
    assert.doesNotMatch(read(PUBLIC, f), /https?:\/\/|netlify\.app|pages\.dev/, f);
  const manifest = JSON.parse(read(PUBLIC, 'manifest.webmanifest'));
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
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

test('sw.js CACHE matches the precached files (run `npm run sw:stamp` after changing public/)', () => {
  assert.equal(
    currentCache(),
    expectedCache(),
    'A precached file changed but the service worker cache name did not: run `npm run sw:stamp`.',
  );
});

test('the equipment label after an exercise name is a visible box, not muted text (issue #5)', () => {
  const rule = read(PUBLIC, 'css/app.css').match(/^\.machine \{([\s\S]*?)\}/m)[1];
  assert.match(rule, /border: 1px solid #/);
  assert.match(rule, /background: #/);
  assert.match(rule, /padding: /);
  assert.doesNotMatch(rule, /var\(--muted\)/);
});

test('index.html initial Today title has no emoji (issue #11)', () => {
  const html = read(PUBLIC, 'index.html');
  assert.match(html, /<h1 id="title">Today’s workout<\/h1>/);
  assert.doesNotMatch(html, /🏋/);
});
