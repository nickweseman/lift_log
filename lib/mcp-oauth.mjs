// OAuth 2.1 Authorization Server for Lift Log MCP on Cloudflare Pages + R2.
// - RFC 9728 Protected Resource Metadata (/.well-known/oauth-protected-resource[|/mcp])
// - RFC 8414 Authorization Server Metadata (/.well-known/oauth-authorization-server)
// - RFC 7591 Dynamic Client Registration (POST /oauth/register), rate-limited & capped
// - Optional static client fallback (OAUTH_STATIC_CLIENT_ID / OAUTH_STATIC_CLIENT_SECRET_HASH)
// - PKCE S256 required on /oauth/authorize (rejects plain/missing PKCE)
// - CSRF-protected consent screen behind Cloudflare Access PIN, write scope opt-in
// - Rotating SHA-256-hashed refresh tokens with family-wide reuse revocation

import {
  ALL_SCOPES,
  DEFAULT_SCOPES,
  SCOPE_READ,
  SCOPE_WRITE,
  hmacHex,
  normalizePublicUrl,
  randomToken,
  resourceUrlFor,
  sha256B64u,
  sha256Hex,
  signJwt,
  timingSafeEqualStr,
  verifySecret,
} from './mcp-auth.mjs';

export const OAUTH_PREFIX = 'mcp-oauth/';
const CLIENT_PREFIX = OAUTH_PREFIX + 'clients/';
const CODE_PREFIX = OAUTH_PREFIX + 'codes/';
const REFRESH_PREFIX = OAUTH_PREFIX + 'refresh/';
const REVOKED_PREFIX = OAUTH_PREFIX + 'revoked-families/';
const DCR_RATE_PREFIX = OAUTH_PREFIX + 'dcr-rate/';

export const ACCESS_TOKEN_TTL_SEC = 3600; // 1 hour
export const AUTH_CODE_TTL_SEC = 300; // 5 minutes
export const REFRESH_TOKEN_TTL_SEC = 30 * 24 * 3600; // 30 days
export const CSRF_TTL_SEC = 900; // 15 minutes
export const DCR_MAX_CLIENTS = 50;
export const DCR_WINDOW_SEC = 600; // 10 minutes
export const DCR_MAX_PER_WINDOW = 10;
export const DCR_MAX_REDIRECT_URIS = 10;

const SAFE_CLIENT_ID = /^[A-Za-z0-9_.-]{1,120}$/;

const jsonRes = (status, body, extra = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra },
  });

const htmlRes = (status, html) =>
  new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      // Deliberately no `form-action 'self'` CSP: Chromium/Edge blocks 302 OAuth callbacks
      // to external redirect URIs (e.g. oauth-redirect.googleusercontent.com) when set.
    },
  });

const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

function publicUrlFrom(request, env) {
  return normalizePublicUrl(env?.PUBLIC_URL || new URL(request.url).origin);
}

function signingKeyFrom(env) {
  const k = typeof env?.OAUTH_SIGNING_KEY === 'string' ? env.OAUTH_SIGNING_KEY.trim() : '';
  return k.length >= 32 ? k : '';
}

function isValidRedirectUri(raw) {
  if (typeof raw !== 'string' || raw.length > 512) return false;
  try {
    const u = new URL(raw);
    if (u.hash) return false;
    if (u.protocol === 'https:') return Boolean(u.hostname);
    if (u.protocol === 'http:') return u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    return false;
  } catch {
    return false;
  }
}

function staticClientFromEnv(env) {
  const id =
    typeof env?.OAUTH_STATIC_CLIENT_ID === 'string' ? env.OAUTH_STATIC_CLIENT_ID.trim() : '';
  const secretHash =
    typeof env?.OAUTH_STATIC_CLIENT_SECRET_HASH === 'string'
      ? env.OAUTH_STATIC_CLIENT_SECRET_HASH.trim()
      : '';
  if (!id || !secretHash) return null;
  const redirectUris =
    typeof env?.OAUTH_STATIC_REDIRECT_URIS === 'string'
      ? env.OAUTH_STATIC_REDIRECT_URIS.split(',')
          .map((s) => s.trim())
          .filter(isValidRedirectUri)
      : [];
  return {
    client_id: id,
    client_name: 'Static OAuth Client',
    client_secret_hash: secretHash,
    redirect_uris: redirectUris,
    token_endpoint_auth_method: 'client_secret_post',
    isStatic: true,
  };
}

async function findClient(clientId, env, store) {
  if (typeof clientId !== 'string' || !SAFE_CLIENT_ID.test(clientId)) return null;
  const staticClient = staticClientFromEnv(env);
  if (staticClient && timingSafeEqualStr(clientId, staticClient.client_id)) return staticClient;
  return store.get(CLIENT_PREFIX + clientId, { type: 'json' });
}

function redirectAllowed(client, redirectUri) {
  if (!isValidRedirectUri(redirectUri)) return false;
  if (client.isStatic && client.redirect_uris.length === 0) return true;
  return Array.isArray(client.redirect_uris) && client.redirect_uris.includes(redirectUri);
}

function parseRequestedScopes(raw) {
  if (!raw || typeof raw !== 'string') return [...DEFAULT_SCOPES];
  const parts = raw
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const valid = [...new Set(parts.filter((s) => ALL_SCOPES.includes(s)))];
  return valid.length ? valid : [...DEFAULT_SCOPES];
}

function parseBasicAuth(request) {
  const auth = request.headers.get('Authorization') || '';
  const m = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(auth);
  if (!m) return null;
  try {
    const decoded = atob(m[1]);
    const idx = decoded.indexOf(':');
    if (idx < 0) return null;
    return {
      client_id: decodeURIComponent(decoded.slice(0, idx)),
      client_secret: decodeURIComponent(decoded.slice(idx + 1)),
    };
  } catch {
    return null;
  }
}

async function makeCsrfToken(secret, clientId, redirectUri, codeChallenge, tsSec) {
  const mac = await hmacHex(secret, `csrf:${tsSec}:${clientId}:${redirectUri}:${codeChallenge}`);
  return `${tsSec}.${mac}`;
}

async function verifyCsrfToken(token, secret, clientId, redirectUri, codeChallenge, nowSec) {
  if (typeof token !== 'string') return false;
  const dot = token.indexOf('.');
  if (dot <= 0) return false;
  const tsSec = Number(token.slice(0, dot));
  const givenMac = token.slice(dot + 1);
  if (!Number.isInteger(tsSec) || nowSec - tsSec > CSRF_TTL_SEC || tsSec > nowSec + 60)
    return false;
  const expected = await hmacHex(
    secret,
    `csrf:${tsSec}:${clientId}:${redirectUri}:${codeChallenge}`,
  );
  return timingSafeEqualStr(givenMac, expected);
}

function renderConsentPage({ clientName, redirectHost, params, csrf, requestedWrite }) {
  const hidden = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`)
    .join('');
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Approve Lift Log MCP</title>
<style>
  :root{color-scheme:dark;--bg:#101218;--card:#1d2029;--surface:#282c38;--ink:#f8f9fd;
        --muted:#a2a8bb;--line:#393d4b;--accent:#bafb79;--accent-ink:#101218;--danger:#ff8f8f}
  *{box-sizing:border-box}
  body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:20px;background:var(--bg);
       color:var(--ink);font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
  main{width:100%;max-width:26rem;background:var(--card);border:1px solid var(--line);
       border-radius:18px;padding:24px}
  h1{margin:0 0 6px;font-size:20px}
  p{margin:0 0 16px;color:var(--muted);font-size:14px}
  .who{color:var(--ink);font-weight:700}
  .scope{padding:12px;border-radius:12px;background:var(--surface);border:1px solid var(--line);
         margin-bottom:10px;font-size:14px}
  .scope label{display:flex;gap:10px;align-items:flex-start;cursor:pointer}
  .scope input{accent-color:var(--accent);width:18px;height:18px;margin-top:2px;flex-shrink:0}
  .scope small{display:block;color:var(--muted);font-size:12px;margin-top:2px}
  .row{display:flex;gap:10px;margin-top:18px}
  button{flex:1;min-height:46px;border-radius:12px;border:0;font:inherit;font-weight:700;cursor:pointer}
  .approve{background:var(--accent);color:var(--accent-ink)}
  .deny{background:transparent;color:var(--muted);border:1px solid var(--line)}
  .note{font-size:12px;color:var(--muted);margin-top:14px}
</style></head><body><main>
  <h1>Approve Lift Log MCP</h1>
  <p><span class="who">${esc(clientName)}</span> (${esc(redirectHost)}) wants access to your Lift Log data.</p>
  <form method="POST" action="/oauth/authorize">
    ${hidden}
    <input type="hidden" name="csrf" value="${esc(csrf)}">
    <div class="scope">
      <strong>Read workouts &amp; gyms (${SCOPE_READ})</strong>
      <small>Always included: view exercises, PRs, workout history, session notes, and gym equipment.</small>
    </div>
    <div class="scope">
      <label>
        <input type="checkbox" name="grant_write" value="1">
        <span><strong>Update notes &amp; gyms (${SCOPE_WRITE})</strong>
          <small>${requestedWrite ? 'Requested by client. ' : ''}Optional: update session/exercise notes and gym equipment lists. Leave unchecked for read-only access.</small>
        </span>
      </label>
    </div>
    <div class="row">
      <button class="deny" type="submit" name="decision" value="deny">Deny</button>
      <button class="approve" type="submit" name="decision" value="approve">Approve</button>
    </div>
  </form>
  <p class="note">Protected by Cloudflare Access. You can revoke all OAuth grants at any time without affecting phone sync.</p>
</main></body></html>`;
}

function renderErrorPage(title, detail) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Lift Log MCP</title>
<style>body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:20px;background:#101218;
color:#f8f9fd;font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
main{max-width:26rem;background:#1d2029;border:1px solid #393d4b;border-radius:16px;padding:24px}
h1{margin:0 0 8px;font-size:20px}p{margin:0;color:#ff9e9e;font-size:14px}</style>
</head><body><main><h1>${esc(title)}</h1><p>${esc(detail)}</p></main></body></html>`;
}

function redirectError(redirectUri, error, state, description) {
  const u = new URL(redirectUri);
  u.searchParams.set('error', error);
  if (description) u.searchParams.set('error_description', description);
  if (state) u.searchParams.set('state', state);
  return Response.redirect(u.toString(), 302);
}

// 1. RFC 9728 Protected Resource Metadata
export function handleProtectedResourceMetadata(request, env = {}) {
  if (request.method !== 'GET')
    return jsonRes(405, { error: 'Method not allowed' }, { Allow: 'GET' });
  const publicUrl = publicUrlFrom(request, env);
  return jsonRes(200, {
    resource: resourceUrlFor(publicUrl),
    authorization_servers: [publicUrl],
    bearer_methods_supported: ['header'],
    scopes_supported: [...ALL_SCOPES],
  });
}

// 2. RFC 8414 Authorization Server Metadata
export function handleAuthorizationServerMetadata(request, env = {}) {
  if (request.method !== 'GET')
    return jsonRes(405, { error: 'Method not allowed' }, { Allow: 'GET' });
  const publicUrl = publicUrlFrom(request, env);
  return jsonRes(200, {
    issuer: publicUrl,
    authorization_endpoint: `${publicUrl}/oauth/authorize`,
    token_endpoint: `${publicUrl}/oauth/token`,
    registration_endpoint: `${publicUrl}/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: [...ALL_SCOPES],
  });
}

// 3. RFC 7591 Dynamic Client Registration (rate-limited & capped)
export async function handleRegister(request, env, store, { now = () => new Date() } = {}) {
  if (request.method !== 'POST')
    return jsonRes(405, { error: 'Method not allowed' }, { Allow: 'POST' });
  if (!signingKeyFrom(env))
    return jsonRes(503, { error: 'server_error', error_description: 'OAuth not configured' });

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonRes(400, {
      error: 'invalid_client_metadata',
      error_description: 'Invalid JSON body',
    });
  }
  if (!body || typeof body !== 'object') {
    return jsonRes(400, {
      error: 'invalid_client_metadata',
      error_description: 'Expected JSON object',
    });
  }

  const redirectUris = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
  if (
    redirectUris.length === 0 ||
    redirectUris.length > DCR_MAX_REDIRECT_URIS ||
    !redirectUris.every(isValidRedirectUri)
  ) {
    return jsonRes(400, {
      error: 'invalid_redirect_uri',
      error_description: 'Provide 1-10 valid https (or localhost) redirect_uris',
    });
  }

  // Rate limit registrations per window
  const nowSec = Math.floor(now().getTime() / 1000);
  const windowId = Math.floor(nowSec / DCR_WINDOW_SEC);
  const rateKey = `${DCR_RATE_PREFIX}${windowId}`;
  const rate = (await store.get(rateKey, { type: 'json' })) || { count: 0 };
  if (rate.count >= DCR_MAX_PER_WINDOW) {
    return jsonRes(
      429,
      { error: 'too_many_requests', error_description: 'Client registration rate limit exceeded' },
      { 'Retry-After': String(DCR_WINDOW_SEC) },
    );
  }

  // Cap total registered clients
  const { blobs } = await store.list({ prefix: CLIENT_PREFIX });
  if (blobs.length >= DCR_MAX_CLIENTS) {
    return jsonRes(429, {
      error: 'registration_limit_reached',
      error_description: 'Maximum registered OAuth clients reached',
    });
  }

  const clientName =
    typeof body.client_name === 'string' && body.client_name.trim()
      ? body.client_name.trim().slice(0, 80)
      : 'MCP Client';
  const clientId = 'dcr_' + randomToken(18);
  const record = {
    client_id: clientId,
    client_name: clientName,
    redirect_uris: [...new Set(redirectUris)],
    token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    created_at: nowSec,
  };

  await store.set(rateKey, JSON.stringify({ count: rate.count + 1 }));
  await store.set(CLIENT_PREFIX + clientId, JSON.stringify(record));

  return jsonRes(201, {
    client_id: record.client_id,
    client_name: record.client_name,
    redirect_uris: record.redirect_uris,
    token_endpoint_auth_method: record.token_endpoint_auth_method,
    grant_types: record.grant_types,
    response_types: record.response_types,
    client_id_issued_at: record.created_at,
  });
}

// 4. OAuth 2.1 Authorization Endpoint (behind Cloudflare Access PIN)
export async function handleAuthorize(request, env, store, { now = () => new Date() } = {}) {
  if (!['GET', 'POST'].includes(request.method))
    return jsonRes(405, { error: 'Method not allowed' }, { Allow: 'GET, POST' });
  const secret = signingKeyFrom(env);
  if (!secret)
    return htmlRes(503, renderErrorPage('OAuth not configured', 'OAUTH_SIGNING_KEY is missing.'));

  const publicUrl = publicUrlFrom(request, env);
  const expectedResource = resourceUrlFor(publicUrl);
  const nowSec = Math.floor(now().getTime() / 1000);

  let raw;
  if (request.method === 'GET') {
    const u = new URL(request.url);
    raw = Object.fromEntries(u.searchParams.entries());
  } else {
    const text = await request.text();
    raw = Object.fromEntries(new URLSearchParams(text).entries());
  }

  const clientId = raw.client_id || '';
  const redirectUri = raw.redirect_uri || '';
  const responseType = raw.response_type || '';
  const codeChallenge = raw.code_challenge || '';
  const codeChallengeMethod = raw.code_challenge_method || '';
  const state = raw.state || '';
  const scope = raw.scope || '';
  const resource = raw.resource || expectedResource;

  const client = await findClient(clientId, env, store);
  if (!client)
    return htmlRes(400, renderErrorPage('Unknown client', 'The client_id is not registered.'));
  if (!redirectAllowed(client, redirectUri)) {
    return htmlRes(
      400,
      renderErrorPage('Invalid redirect_uri', 'The redirect_uri is not allowed for this client.'),
    );
  }
  if (responseType !== 'code') {
    return redirectError(
      redirectUri,
      'unsupported_response_type',
      state,
      'Only response_type=code is supported',
    );
  }
  if (!codeChallenge || codeChallengeMethod !== 'S256') {
    return redirectError(
      redirectUri,
      'invalid_request',
      state,
      'PKCE with code_challenge_method=S256 is required',
    );
  }
  const normRes = resource.replace(/\/+$/, '');
  if (normRes !== expectedResource && normRes !== publicUrl) {
    return redirectError(
      redirectUri,
      'invalid_target',
      state,
      'Requested resource does not match this MCP server',
    );
  }

  const requestedScopes = parseRequestedScopes(scope);

  if (request.method === 'GET') {
    const csrf = await makeCsrfToken(secret, clientId, redirectUri, codeChallenge, nowSec);
    return htmlRes(
      200,
      renderConsentPage({
        clientName: client.client_name || clientId,
        redirectHost: new URL(redirectUri).host,
        params: {
          client_id: clientId,
          redirect_uri: redirectUri,
          response_type: responseType,
          code_challenge: codeChallenge,
          code_challenge_method: codeChallengeMethod,
          state,
          scope,
          resource: expectedResource,
        },
        csrf,
        requestedWrite: requestedScopes.includes(SCOPE_WRITE),
      }),
    );
  }

  // POST: verify CSRF and process user decision
  const csrfOk = await verifyCsrfToken(
    raw.csrf,
    secret,
    clientId,
    redirectUri,
    codeChallenge,
    nowSec,
  );
  if (!csrfOk) {
    return htmlRes(
      403,
      renderErrorPage(
        'Invalid or expired consent form',
        'Please restart the connection from your AI client.',
      ),
    );
  }
  if (raw.decision !== 'approve') {
    return redirectError(redirectUri, 'access_denied', state, 'User denied access');
  }

  // Least-privilege: lifts:write is ONLY granted if explicitly checked by the user on the consent form.
  const grantedScopes = [SCOPE_READ];
  if (raw.grant_write === '1') grantedScopes.push(SCOPE_WRITE);

  const code = randomToken(32);
  const codeHash = await sha256Hex(code);
  await store.set(
    CODE_PREFIX + codeHash,
    JSON.stringify({
      client_id: client.client_id,
      redirect_uri: redirectUri,
      code_challenge: codeChallenge,
      scopes: grantedScopes,
      resource: expectedResource,
      expires_at: nowSec + AUTH_CODE_TTL_SEC,
    }),
  );

  const dest = new URL(redirectUri);
  dest.searchParams.set('code', code);
  if (state) dest.searchParams.set('state', state);
  return Response.redirect(dest.toString(), 302);
}

// 5. OAuth 2.1 Token Endpoint (authorization_code + rotating refresh_token)
export async function handleToken(request, env, store, { now = () => new Date() } = {}) {
  if (request.method !== 'POST')
    return jsonRes(405, { error: 'Method not allowed' }, { Allow: 'POST' });
  const secret = signingKeyFrom(env);
  if (!secret)
    return jsonRes(503, { error: 'server_error', error_description: 'OAuth not configured' });

  const publicUrl = publicUrlFrom(request, env);
  const expectedResource = resourceUrlFor(publicUrl);
  const nowSec = Math.floor(now().getTime() / 1000);

  let params;
  const ct = (request.headers.get('Content-Type') || '').toLowerCase();
  if (ct.includes('application/json')) {
    try {
      params = await request.json();
    } catch {
      return jsonRes(400, { error: 'invalid_request' });
    }
  } else {
    const text = await request.text();
    params = Object.fromEntries(new URLSearchParams(text).entries());
  }

  const basic = parseBasicAuth(request);
  const clientId = basic?.client_id || params.client_id || '';
  const clientSecret = basic?.client_secret || params.client_secret || '';
  const grantType = params.grant_type || '';

  const client = await findClient(clientId, env, store);
  if (!client) return jsonRes(401, { error: 'invalid_client' });
  if (client.client_secret_hash) {
    if (!clientSecret || !(await verifySecret(clientSecret, client.client_secret_hash))) {
      return jsonRes(401, { error: 'invalid_client' });
    }
  }

  async function issueTokenPair({ scopes, familyId }) {
    const scopeStr = scopes.join(' ');
    const accessToken = await signJwt(
      {
        iss: publicUrl,
        aud: expectedResource,
        sub: 'nick',
        client_id: client.client_id,
        scope: scopeStr,
        token_use: 'access',
        iat: nowSec,
        exp: nowSec + ACCESS_TOKEN_TTL_SEC,
        jti: randomToken(12),
      },
      secret,
    );
    const refreshToken = randomToken(36);
    const refreshHash = await sha256Hex(refreshToken);
    await store.set(
      REFRESH_PREFIX + refreshHash,
      JSON.stringify({
        family_id: familyId,
        client_id: client.client_id,
        scopes,
        resource: expectedResource,
        issued_at: nowSec,
        expires_at: nowSec + REFRESH_TOKEN_TTL_SEC,
        used: false,
      }),
    );
    return jsonRes(200, {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: ACCESS_TOKEN_TTL_SEC,
      refresh_token: refreshToken,
      scope: scopeStr,
    });
  }

  if (grantType === 'authorization_code') {
    const code = params.code || '';
    const redirectUri = params.redirect_uri || '';
    const codeVerifier = params.code_verifier || '';
    if (!code || !redirectUri || !codeVerifier) {
      return jsonRes(400, {
        error: 'invalid_request',
        error_description: 'Missing code, redirect_uri, or code_verifier',
      });
    }
    const codeHash = await sha256Hex(code);
    const key = CODE_PREFIX + codeHash;
    const stored = await store.get(key, { type: 'json' });
    if (!stored) return jsonRes(400, { error: 'invalid_grant' });
    // Single-use: delete immediately before validation completes.
    await store.delete(key);

    if (
      stored.expires_at <= nowSec ||
      stored.client_id !== client.client_id ||
      stored.redirect_uri !== redirectUri
    ) {
      return jsonRes(400, { error: 'invalid_grant' });
    }
    const computedChallenge = await sha256B64u(codeVerifier);
    if (!timingSafeEqualStr(computedChallenge, stored.code_challenge)) {
      return jsonRes(400, {
        error: 'invalid_grant',
        error_description: 'PKCE verification failed',
      });
    }
    return issueTokenPair({ scopes: stored.scopes, familyId: 'fam_' + randomToken(16) });
  }

  if (grantType === 'refresh_token') {
    const refreshToken = params.refresh_token || '';
    if (!refreshToken) return jsonRes(400, { error: 'invalid_request' });
    const refreshHash = await sha256Hex(refreshToken);
    const key = REFRESH_PREFIX + refreshHash;
    const stored = await store.get(key, { type: 'json' });
    if (!stored || stored.client_id !== client.client_id) {
      return jsonRes(400, { error: 'invalid_grant' });
    }
    const revoked = await store.get(REVOKED_PREFIX + stored.family_id, { type: 'json' });
    if (revoked)
      return jsonRes(400, { error: 'invalid_grant', error_description: 'Token family revoked' });
    if (stored.used) {
      // Reuse of a rotated refresh token -> revoke the entire token family!
      await store.set(
        REVOKED_PREFIX + stored.family_id,
        JSON.stringify({ revoked_at: nowSec, reason: 'refresh_token_reuse' }),
      );
      return jsonRes(400, {
        error: 'invalid_grant',
        error_description: 'Refresh token reuse detected',
      });
    }
    if (stored.expires_at <= nowSec) return jsonRes(400, { error: 'invalid_grant' });

    // Mark current token used before issuing the rotated replacement.
    await store.set(key, JSON.stringify({ ...stored, used: true }));
    return issueTokenPair({ scopes: stored.scopes, familyId: stored.family_id });
  }

  return jsonRes(400, { error: 'unsupported_grant_type' });
}
