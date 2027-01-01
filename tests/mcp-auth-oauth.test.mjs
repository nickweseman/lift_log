// Comprehensive tests for Lift Log MCP dual auth (static bearer + OAuth 2.1),
// Pages Functions routes, scope enforcement, refresh rotation/reuse revocation, and MCP tools.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  SCOPE_READ,
  SCOPE_WRITE,
  hashSecret,
  sha256B64u,
  signJwt,
  verifySecret,
} from '../lib/mcp-auth.mjs';
import {
  DCR_MAX_PER_WINDOW,
  handleAuthorizationServerMetadata,
  handleAuthorize,
  handleProtectedResourceMetadata,
  handleRegister,
  handleToken,
} from '../lib/mcp-oauth.mjs';
import { handleMcpRequest } from '../lib/mcp-server.mjs';
import { BLOB_KEY } from '../lib/sync-handler.mjs';
import { onRequest as mcpRoute } from '../functions/mcp.js';
import { onRequest as prmRoute } from '../functions/.well-known/oauth-protected-resource.js';
import { onRequest as prmMcpRoute } from '../functions/.well-known/oauth-protected-resource/mcp.js';
import { onRequest as asmRoute } from '../functions/.well-known/oauth-authorization-server.js';
import { onRequest as regRoute } from '../functions/oauth/register.js';
import { onRequest as authzRoute } from '../functions/oauth/authorize.js';
import { onRequest as tokenRoute } from '../functions/oauth/token.js';

const PUBLIC_URL = 'https://example.test';
const SIGNING_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef';
const STATIC_BEARER = 'test-static-bearer-token-1234567890abcdef';

// In-memory R2 bucket matching Cloudflare's R2Bucket API
function fakeR2(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    async get(key) {
      if (!map.has(key)) return null;
      const val = map.get(key);
      return {
        async text() {
          return val;
        },
        async json() {
          return JSON.parse(val);
        },
      };
    },
    async head(key) {
      return map.has(key) ? { etag: 'etag-' + key } : null;
    },
    async put(key, value) {
      map.set(key, String(value));
    },
    async list({ prefix = '' } = {}) {
      const objects = [];
      for (const k of map.keys()) {
        if (k.startsWith(prefix)) objects.push({ key: k, etag: 'etag-' + k });
      }
      return { objects, truncated: false };
    },
    async delete(key) {
      map.delete(key);
    },
  };
}

function sampleWorkoutDb() {
  return {
    exercises: [
      {
        id: 'e0',
        name: 'Chest press',
        machine: 'Hammer Strength',
        groups: ['Chest & Abs'],
        increment: 5,
        trackOrder: true,
        firstRotation: true,
        notes: 'Seat 4',
      },
      {
        id: 'e1',
        name: 'Incline press',
        machine: 'Hammer Strength',
        groups: ['Chest & Abs'],
        increment: 5,
        trackOrder: true,
        firstRotation: true,
        notes: 'Seat 3',
      },
      {
        id: 'e3',
        name: 'Leg press',
        machine: '',
        groups: ['Shoulders & Legs'],
        increment: 5,
        plateLoaded: true,
        notes: '',
      },
    ],
    category: 'Chest & Abs',
    session: {
      date: '2026-12-21T10:00:00Z',
      sets: { e0: [{ weight: 120, reps: 10, repsL: null, logged: true }] },
      notes: {},
      orders: { e0: 'first' },
      sessionNote: 'Warming up',
    },
    history: [
      {
        id: 'h2',
        date: '2026-12-19T12:00:00Z',
        category: 'Chest & Abs',
        sessionNote: 'Great energy',
        orders: { e0: 'first', e1: 'second' },
        notes: { e0: 'Felt strong' },
        sets: {
          e0: [
            { weight: 115, reps: 10, repsL: null, logged: true },
            { weight: 115, reps: 10, repsL: null, logged: true },
            { weight: 115, reps: 10, repsL: null, logged: true },
          ],
          e1: [{ weight: 95, reps: 8, repsL: null, logged: true }],
        },
      },
      {
        id: 'h1',
        date: '2026-12-15T12:00:00Z',
        category: 'Chest & Abs',
        orders: { e1: 'first' },
        notes: {},
        sets: {
          e1: [{ weight: 90, reps: 8, repsL: null, logged: true }],
        },
      },
    ],
    gyms: [
      {
        id: 'gym-1',
        name: 'Home PF',
        notes: 'Quiet at 6am',
        equipment: [{ id: 'eq-1', name: 'Hack squat', notes: '' }],
      },
    ],
  };
}

async function makeEnv(bucket) {
  const tokenHash = await hashSecret(STATIC_BEARER, 1000);
  return {
    PUBLIC_URL,
    OAUTH_SIGNING_KEY: SIGNING_KEY,
    MCP_TOKEN_HASH: tokenHash,
    LIFT_LOG_DATA: bucket,
  };
}

function mcpPost(body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return new Request(`${PUBLIC_URL}/mcp`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

test('hashSecret and verifySecret validate PBKDF2-SHA256 hashes', async () => {
  const h = await hashSecret('my-secret-value', 1000);
  assert.match(h, /^pbkdf2\$sha256\$1000\$/);
  assert.equal(await verifySecret('my-secret-value', h), true);
  assert.equal(await verifySecret('wrong-secret', h), false);
  assert.equal(await verifySecret('', h), false);
});

test('Discovery endpoints return canonical PUBLIC_URL metadata', async () => {
  const env = { PUBLIC_URL };
  const r1 = await prmRoute({
    request: new Request(`${PUBLIC_URL}/.well-known/oauth-protected-resource`),
    env,
  });
  assert.equal(r1.status, 200);
  const j1 = await r1.json();
  assert.equal(j1.resource, `${PUBLIC_URL}/mcp`);
  assert.deepEqual(j1.authorization_servers, [PUBLIC_URL]);
  assert.deepEqual(j1.scopes_supported, [SCOPE_READ, SCOPE_WRITE]);

  const r1b = await prmMcpRoute({
    request: new Request(`${PUBLIC_URL}/.well-known/oauth-protected-resource/mcp`),
    env,
  });
  assert.equal(r1b.status, 200);
  assert.deepEqual(await r1b.json(), j1);

  const r2 = await asmRoute({
    request: new Request(`${PUBLIC_URL}/.well-known/oauth-authorization-server`),
    env,
  });
  assert.equal(r2.status, 200);
  const j2 = await r2.json();
  assert.equal(j2.issuer, PUBLIC_URL);
  assert.equal(j2.authorization_endpoint, `${PUBLIC_URL}/oauth/authorize`);
  assert.equal(j2.token_endpoint, `${PUBLIC_URL}/oauth/token`);
  assert.equal(j2.registration_endpoint, `${PUBLIC_URL}/oauth/register`);
  assert.deepEqual(j2.code_challenge_methods_supported, ['S256']);
});

test('/mcp HTTP methods and unauthenticated 401 with resource_metadata', async () => {
  const bucket = fakeR2({ [BLOB_KEY]: JSON.stringify(sampleWorkoutDb()) });
  const env = await makeEnv(bucket);

  const getRes = await mcpRoute({
    request: new Request(`${PUBLIC_URL}/mcp`, { method: 'GET' }),
    env,
  });
  assert.equal(getRes.status, 405);
  assert.equal(getRes.headers.get('Allow'), 'POST');

  const delRes = await mcpRoute({
    request: new Request(`${PUBLIC_URL}/mcp`, { method: 'DELETE' }),
    env,
  });
  assert.equal(delRes.status, 204);

  const noAuth = await mcpRoute({
    request: mcpPost({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    env,
  });
  assert.equal(noAuth.status, 401);
  assert.equal(
    noAuth.headers.get('WWW-Authenticate'),
    `Bearer resource_metadata="${PUBLIC_URL}/.well-known/oauth-protected-resource"`,
  );

  const badAuth = await mcpRoute({
    request: mcpPost({ jsonrpc: '2.0', id: 1, method: 'ping' }, 'wrong-token'),
    env,
  });
  assert.equal(badAuth.status, 401);
});

test('Static bearer token works for initialize, tools/list, read tools, and write tools (with daily backup)', async () => {
  const bucket = fakeR2({ [BLOB_KEY]: JSON.stringify(sampleWorkoutDb()) });
  const env = await makeEnv(bucket);

  // Initialize with Gemini protocol version 2025-11-25
  const initRes = await mcpRoute({
    request: mcpPost(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } },
      STATIC_BEARER,
    ),
    env,
  });
  assert.equal(initRes.status, 200);
  const initJson = await initRes.json();
  assert.equal(initJson.result.protocolVersion, '2025-11-25');

  // tools/list returns all 11 tools for static bearer
  const listRes = await mcpRoute({
    request: mcpPost({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, STATIC_BEARER),
    env,
  });
  const listJson = await listRes.json();
  assert.equal(listJson.result.tools.length, 11);

  const searchRes = await mcpRoute({
    request: mcpPost(
      {
        jsonrpc: '2.0',
        id: 9,
        method: 'tools/call',
        params: { name: 'search_workouts', arguments: { query: 'chest STRONG' } },
      },
      STATIC_BEARER,
    ),
    env,
  });
  const found = JSON.parse((await searchRes.json()).result.content[0].text);
  assert.equal(found.results[0].id, 'h2');
  assert.match(
    found.results[0].text,
    /Chest press.*: 10 × 115 lb, 10 × 115 lb, 10 × 115 lb \(Felt strong\)/,
  );

  // get_summary verifies NEXT FIRST (e1 was older first than e0) and NEXT SECOND (e0 never second)
  const sumRes = await mcpRoute({
    request: mcpPost(
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'get_summary', arguments: {} },
      },
      STATIC_BEARER,
    ),
    env,
  });
  const summary = JSON.parse((await sumRes.json()).result.content[0].text);
  assert.equal(summary.total_sessions, 2);
  assert.equal(summary.rotations['Chest & Abs'].next_first.id, 'e1');
  assert.equal(summary.rotations['Chest & Abs'].next_second.id, 'e0');

  // get_exercise_history detects go-up cue (3x10 at 115 -> 120)
  const histRes = await mcpRoute({
    request: mcpPost(
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'get_exercise_history', arguments: { exercise_id: 'e0' } },
      },
      STATIC_BEARER,
    ),
    env,
  });
  const hist = JSON.parse((await histRes.json()).result.content[0].text);
  assert.equal(hist.exercise.best_weight_lb, 120);
  assert.equal(hist.go_up_cue.suggested_next_weight_lb, 120);

  // Write tool: upsert_gym_equipment (notes optional!) + creates daily backup
  const writeRes = await mcpRoute({
    request: mcpPost(
      {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'upsert_gym_equipment',
          arguments: { gym_id: 'gym-1', name: 'Chest press · Hammer Strength' },
        },
      },
      STATIC_BEARER,
    ),
    env,
  });
  const writeJson = await writeRes.json();
  assert.equal(writeJson.result.isError, undefined);
  const savedDb = JSON.parse(bucket.map.get(BLOB_KEY));
  assert.equal(savedDb.gyms[0].equipment.length, 2);
  assert.equal(savedDb.gyms[0].equipment[1].notes, '');
  // Daily backup was written
  assert.ok([...bucket.map.keys()].some((k) => k.startsWith('backups/')));
});

test('Full OAuth 2.1 flow: DCR -> PKCE S256 authorize -> token -> scope enforcement -> refresh rotation & reuse revocation', async () => {
  const bucket = fakeR2({ [BLOB_KEY]: JSON.stringify(sampleWorkoutDb()) });
  const env = await makeEnv(bucket);
  const redirectUri = 'https://oauth-redirect.googleusercontent.com/r/test-app';

  // 1. DCR registration
  const regRes = await regRoute({
    request: new Request(`${PUBLIC_URL}/oauth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_name: 'Gemini Test', redirect_uris: [redirectUri] }),
    }),
    env,
  });
  assert.equal(regRes.status, 201);
  const client = await regRes.json();
  assert.match(client.client_id, /^dcr_/);

  // 2. PKCE plain is rejected
  const plainRes = await authzRoute({
    request: new Request(
      `${PUBLIC_URL}/oauth/authorize?response_type=code&client_id=${encodeURIComponent(client.client_id)}&redirect_uri=${encodeURIComponent(redirectUri)}&code_challenge=abc&code_challenge_method=plain&state=s1`,
    ),
    env,
  });
  assert.equal(plainRes.status, 302);
  assert.match(plainRes.headers.get('Location'), /error=invalid_request/);

  // 3. GET /oauth/authorize (valid S256) returns consent HTML with CSRF and unchecked write box
  const verifier = 'verifier-0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const challenge = await sha256B64u(verifier);
  const authzUrl =
    `${PUBLIC_URL}/oauth/authorize?response_type=code&client_id=${encodeURIComponent(client.client_id)}` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}&code_challenge=${encodeURIComponent(challenge)}` +
    `&code_challenge_method=S256&scope=${encodeURIComponent('lifts:read lifts:write')}&state=st42`;
  const getAuthz = await authzRoute({ request: new Request(authzUrl), env });
  assert.equal(getAuthz.status, 200);
  const html = await getAuthz.text();
  assert.match(html, /Approve Lift Log MCP/);
  assert.doesNotMatch(getAuthz.headers.get('Content-Security-Policy') || '', /form-action/);
  const csrfMatch = /name="csrf" value="([^"]+)"/.exec(html);
  assert.ok(csrfMatch);

  // 4. POST approve WITHOUT checking grant_write -> read-only token
  const postBody = new URLSearchParams({
    client_id: client.client_id,
    redirect_uri: redirectUri,
    response_type: 'code',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: 'st42',
    scope: 'lifts:read lifts:write',
    resource: `${PUBLIC_URL}/mcp`,
    csrf: csrfMatch[1],
    decision: 'approve',
  });
  const postAuthz = await authzRoute({
    request: new Request(`${PUBLIC_URL}/oauth/authorize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: postBody.toString(),
    }),
    env,
  });
  assert.equal(postAuthz.status, 302);
  const cb = new URL(postAuthz.headers.get('Location'));
  assert.equal(cb.searchParams.get('state'), 'st42');
  const code = cb.searchParams.get('code');
  assert.ok(code);

  // 5. Exchange code for tokens
  const tokRes = await tokenRoute({
    request: new Request(`${PUBLIC_URL}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: client.client_id,
        redirect_uri: redirectUri,
        code,
        code_verifier: verifier,
      }).toString(),
    }),
    env,
  });
  assert.equal(tokRes.status, 200);
  const tok = await tokRes.json();
  assert.equal(tok.scope, SCOPE_READ);
  assert.ok(tok.access_token);
  assert.ok(tok.refresh_token);
  // Plaintext refresh token is NEVER stored in R2
  for (const [k, v] of bucket.map.entries()) {
    assert.ok(!k.includes(tok.refresh_token));
    assert.ok(!v.includes(tok.refresh_token));
  }

  // 6. Scope enforcement: read-only token can read, CANNOT write
  const readList = await mcpRoute({
    request: mcpPost({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, tok.access_token),
    env,
  });
  const readTools = (await readList.json()).result.tools;
  assert.equal(readTools.length, 7);
  assert.ok(!readTools.some((t) => t.name === 'update_session_note'));

  const deniedWrite = await mcpRoute({
    request: mcpPost(
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'update_session_note', arguments: { session_id: 'h2', note: 'hacked' } },
      },
      tok.access_token,
    ),
    env,
  });
  const deniedJson = await deniedWrite.json();
  assert.equal(deniedJson.result.isError, true);
  assert.match(deniedJson.result.content[0].text, /Insufficient scope/);

  // 7. Refresh token rotation
  const rotRes = await tokenRoute({
    request: new Request(`${PUBLIC_URL}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: client.client_id,
        refresh_token: tok.refresh_token,
      }).toString(),
    }),
    env,
  });
  assert.equal(rotRes.status, 200);
  const tok2 = await rotRes.json();
  assert.notEqual(tok2.refresh_token, tok.refresh_token);

  // 8. Replaying old refresh token revokes the entire family (including tok2!)
  const replayRes = await tokenRoute({
    request: new Request(`${PUBLIC_URL}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: client.client_id,
        refresh_token: tok.refresh_token,
      }).toString(),
    }),
    env,
  });
  assert.equal(replayRes.status, 400);

  const afterRevoke = await tokenRoute({
    request: new Request(`${PUBLIC_URL}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: client.client_id,
        refresh_token: tok2.refresh_token,
      }).toString(),
    }),
    env,
  });
  assert.equal(afterRevoke.status, 400);
});

test('Expired, wrong-audience, and rotated-key JWTs are rejected', async () => {
  const bucket = fakeR2({ [BLOB_KEY]: JSON.stringify(sampleWorkoutDb()) });
  const env = await makeEnv(bucket);
  const nowSec = Math.floor(Date.now() / 1000);

  const expired = await signJwt(
    {
      iss: PUBLIC_URL,
      aud: `${PUBLIC_URL}/mcp`,
      sub: 'nick',
      scope: SCOPE_READ,
      token_use: 'access',
      iat: nowSec - 7200,
      exp: nowSec - 60,
    },
    SIGNING_KEY,
  );
  assert.equal(
    (await mcpRoute({ request: mcpPost({ jsonrpc: '2.0', id: 1, method: 'ping' }, expired), env }))
      .status,
    401,
  );

  const wrongAud = await signJwt(
    {
      iss: PUBLIC_URL,
      aud: 'https://other.example.test/mcp',
      sub: 'nick',
      scope: SCOPE_READ,
      token_use: 'access',
      iat: nowSec,
      exp: nowSec + 3600,
    },
    SIGNING_KEY,
  );
  assert.equal(
    (await mcpRoute({ request: mcpPost({ jsonrpc: '2.0', id: 1, method: 'ping' }, wrongAud), env }))
      .status,
    401,
  );

  const wrongKey = await signJwt(
    {
      iss: PUBLIC_URL,
      aud: `${PUBLIC_URL}/mcp`,
      sub: 'nick',
      scope: SCOPE_READ,
      token_use: 'access',
      iat: nowSec,
      exp: nowSec + 3600,
    },
    'different-signing-key-0123456789abcdef0123456789abcdef',
  );
  assert.equal(
    (await mcpRoute({ request: mcpPost({ jsonrpc: '2.0', id: 1, method: 'ping' }, wrongKey), env }))
      .status,
    401,
  );
});

test('DCR rate limiting blocks excessive registrations in a single window', async () => {
  const bucket = fakeR2();
  const env = await makeEnv(bucket);
  const fixedNow = () => new Date('2026-12-21T12:00:00Z');
  for (let i = 0; i < DCR_MAX_PER_WINDOW; i++) {
    const res = await handleRegister(
      new Request(`${PUBLIC_URL}/oauth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ redirect_uris: [`https://client-${i}.example.test/cb`] }),
      }),
      env,
      {
        get: async (k, o) => {
          const obj = await bucket.get(k);
          return obj ? (o?.type === 'json' ? obj.json() : obj.text()) : null;
        },
        set: async (k, v) => bucket.put(k, v),
        list: async (o) => ({ blobs: (await bucket.list(o)).objects }),
      },
      { now: fixedNow },
    );
    assert.equal(res.status, 201);
  }
  const blocked = await handleRegister(
    new Request(`${PUBLIC_URL}/oauth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ redirect_uris: ['https://overflow.example.test/cb'] }),
    }),
    env,
    {
      get: async (k, o) => {
        const obj = await bucket.get(k);
        return obj ? (o?.type === 'json' ? obj.json() : obj.text()) : null;
      },
      set: async (k, v) => bucket.put(k, v),
      list: async (o) => ({ blobs: (await bucket.list(o)).objects }),
    },
    { now: fixedNow },
  );
  assert.equal(blocked.status, 429);
});

test('Static OAuth client fallback works alongside DCR', async () => {
  const bucket = fakeR2({ [BLOB_KEY]: JSON.stringify(sampleWorkoutDb()) });
  const env = {
    ...(await makeEnv(bucket)),
    OAUTH_STATIC_CLIENT_ID: 'static-client-1',
    OAUTH_STATIC_CLIENT_SECRET_HASH: await hashSecret('static-secret-xyz', 1000),
    OAUTH_STATIC_REDIRECT_URIS: 'https://static.example.test/callback',
  };
  const verifier = 'static-verifier-0123456789abcdefghijklmnopqrstuvwxyzABCDEFG';
  const challenge = await sha256B64u(verifier);
  const redirectUri = 'https://static.example.test/callback';

  const getRes = await authzRoute({
    request: new Request(
      `${PUBLIC_URL}/oauth/authorize?response_type=code&client_id=static-client-1&redirect_uri=${encodeURIComponent(redirectUri)}&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256`,
    ),
    env,
  });
  assert.equal(getRes.status, 200);
  const csrf = /name="csrf" value="([^"]+)"/.exec(await getRes.text())[1];

  const postRes = await authzRoute({
    request: new Request(`${PUBLIC_URL}/oauth/authorize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: 'static-client-1',
        redirect_uri: redirectUri,
        response_type: 'code',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        resource: `${PUBLIC_URL}/mcp`,
        csrf,
        decision: 'approve',
        grant_write: '1',
      }).toString(),
    }),
    env,
  });
  assert.equal(postRes.status, 302);
  const code = new URL(postRes.headers.get('Location')).searchParams.get('code');

  // Wrong static secret -> 401
  const badSecret = await tokenRoute({
    request: new Request(`${PUBLIC_URL}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: 'static-client-1',
        client_secret: 'wrong',
        redirect_uri: redirectUri,
        code,
        code_verifier: verifier,
      }).toString(),
    }),
    env,
  });
  assert.equal(badSecret.status, 401);

  // Correct static secret -> 200 with lifts:read lifts:write
  const goodTok = await tokenRoute({
    request: new Request(`${PUBLIC_URL}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: 'static-client-1',
        client_secret: 'static-secret-xyz',
        redirect_uri: redirectUri,
        code,
        code_verifier: verifier,
      }).toString(),
    }),
    env,
  });
  assert.equal(goodTok.status, 200);
  const tj = await goodTok.json();
  assert.equal(tj.scope, `${SCOPE_READ} ${SCOPE_WRITE}`);
});

test('Existing SYNC_TOKEN works as static bearer token on /mcp without MCP_TOKEN_HASH', async () => {
  const bucket = fakeR2({ [BLOB_KEY]: JSON.stringify(sampleWorkoutDb()) });
  const env = {
    PUBLIC_URL,
    OAUTH_SIGNING_KEY: SIGNING_KEY,
    SYNC_TOKEN: 'existing-lift-log-sync-token-123456',
    LIFT_LOG_DATA: bucket,
  };

  const okRes = await mcpRoute({
    request: mcpPost(
      { jsonrpc: '2.0', id: 1, method: 'ping' },
      'existing-lift-log-sync-token-123456',
    ),
    env,
  });
  assert.equal(okRes.status, 200);

  const badRes = await mcpRoute({
    request: mcpPost({ jsonrpc: '2.0', id: 2, method: 'ping' }, 'wrong-sync-token'),
    env,
  });
  assert.equal(badRes.status, 401);
});
