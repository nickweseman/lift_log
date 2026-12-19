// Service-worker cache stamp: the CACHE name in public/sw.js is 'pf-lift-log-' + a hash of every precached
// file, so any change to a precached file needs a new cache name (old caches are deleted on activate).
// tests/site.test.mjs fails when the stamp is out of date. After changing any file in public/:
//   npm run sw:stamp
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const SW = path.join(PUBLIC, 'sw.js');
const CACHE_LINE = /const CACHE = '([^']*)';/;

export function precacheList(sw = readFileSync(SW, 'utf8')) {
  const list = sw.match(/const PRECACHE = \[([\s\S]*?)\]/)[1];
  return [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

/** The cache name the current public/ files call for. Line endings are normalised (CRLF = LF). */
export function expectedCache() {
  const hash = createHash('sha256');
  for (const p of precacheList()) {
    const file = p === './' ? 'index.html' : p.replace(/^\.\//, '');
    hash.update(file + '\0');
    hash.update(readFileSync(path.join(PUBLIC, file)).toString('latin1').replace(/\r\n/g, '\n'));
    hash.update('\0');
  }
  return 'pf-lift-log-' + hash.digest('hex').slice(0, 12);
}

export function currentCache() {
  return readFileSync(SW, 'utf8').match(CACHE_LINE)[1];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const sw = readFileSync(SW, 'utf8'),
    next = expectedCache();
  if (currentCache() === next) console.log(`sw.js CACHE is up to date: ${next}`);
  else {
    writeFileSync(SW, sw.replace(CACHE_LINE, `const CACHE = '${next}';`));
    console.log(`sw.js CACHE: ${currentCache()}`);
  }
}
