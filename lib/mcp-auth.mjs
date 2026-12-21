// Dual authentication for /mcp on Cloudflare Pages:
// 1. Static bearer token: salted PBKDF2-SHA256 hash stored in Pages secret MCP_TOKEN_HASH.
// 2. OAuth 2.1 access token: HS256 JWT signed with Pages secret OAUTH_SIGNING_KEY, strictly
//    bound to iss = PUBLIC_URL and aud = `${PUBLIC_URL}/mcp`, carrying least-privilege scopes.
// Pure Web Crypto API so it runs identically in Cloudflare Workers/Pages and Node 26 tests.

export const SCOPE_READ = 'lifts:read';
export const SCOPE_WRITE = 'lifts:write';
export const ALL_SCOPES = [SCOPE_READ, SCOPE_WRITE];
export const DEFAULT_SCOPES = [SCOPE_READ];

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function normalizePublicUrl(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\/+$/, '');
}

export function resourceUrlFor(publicUrl) {
  return publicUrl ? `${publicUrl}/mcp` : '';
}

export function resourceMetadataUrlFor(publicUrl) {
  return publicUrl ? `${publicUrl}/.well-known/oauth-protected-resource` : '';
}

export function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

export function hexToBytes(hex) {
  if (typeof hex !== 'string' || hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function b64uEncode(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64uDecode(str) {
  if (typeof str !== 'string' || !/^[A-Za-z0-9_-]+$/.test(str)) return null;
  const pad = (4 - (str.length % 4)) % 4;
  try {
    const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(pad));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export function b64uJsonEncode(obj) {
  return b64uEncode(encoder.encode(JSON.stringify(obj)));
}

export function b64uJsonDecode(str) {
  const bytes = b64uDecode(str);
  if (!bytes) return null;
  try {
    return JSON.parse(decoder.decode(bytes));
  } catch {
    return null;
  }
}

export function randomToken(byteLen = 32) {
  const buf = new Uint8Array(byteLen);
  crypto.getRandomValues(buf);
  return b64uEncode(buf);
}

export function timingSafeEqualBytes(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  return timingSafeEqualBytes(encoder.encode(a), encoder.encode(b));
}

export async function sha256Bytes(text) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
}

export async function sha256Hex(text) {
  return bytesToHex(await sha256Bytes(text));
}

export async function sha256B64u(text) {
  return b64uEncode(await sha256Bytes(text));
}

/**
 * Hashes a static secret with PBKDF2-SHA256 (Web Crypto compatible on Cloudflare Workers & Node).
 * Format: pbkdf2$sha256$<iterations>$<salt_hex>$<hash_hex>
 */
export async function hashSecret(plaintext, iterations = 100000) {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const key = await crypto.subtle.importKey('raw', encoder.encode(plaintext), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    key,
    256,
  );
  return `pbkdf2$sha256$${iterations}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(bits))}`;
}

/** Constant-time verification against a hashSecret() string. */
export async function verifySecret(plaintext, storedHash) {
  if (typeof plaintext !== 'string' || !plaintext || typeof storedHash !== 'string') return false;
  const parts = storedHash.trim().split('$');
  if (parts.length !== 5 || parts[0] !== 'pbkdf2' || parts[1] !== 'sha256') return false;
  const iterations = Number(parts[2]);
  if (!Number.isInteger(iterations) || iterations < 1000 || iterations > 1000000) return false;
  const salt = hexToBytes(parts[3]);
  const expected = hexToBytes(parts[4]);
  if (!salt || !expected || expected.length !== 32) return false;
  const key = await crypto.subtle.importKey('raw', encoder.encode(plaintext), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    key,
    256,
  );
  return timingSafeEqualBytes(new Uint8Array(bits), expected);
}

async function importHmacKey(secret) {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

export async function hmacHex(secret, message) {
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return bytesToHex(new Uint8Array(sig));
}

export async function signJwt(payload, secret) {
  const header = { alg: 'HS256', typ: 'at+jwt' };
  const body = `${b64uJsonEncode(header)}.${b64uJsonEncode(payload)}`;
  const key = await importHmacKey(secret);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(body)));
  return `${body}.${b64uEncode(sig)}`;
}

export async function verifyJwt(token, secret, { expectedIss, expectedAud, nowSec } = {}) {
  if (typeof token !== 'string' || typeof secret !== 'string' || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [hStr, pStr, sStr] = parts;
  const header = b64uJsonDecode(hStr);
  const payload = b64uJsonDecode(pStr);
  const sig = b64uDecode(sStr);
  if (!header || !payload || !sig || header.alg !== 'HS256') return null;

  const key = await importHmacKey(secret);
  const expectedSig = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, encoder.encode(`${hStr}.${pStr}`)),
  );
  if (!timingSafeEqualBytes(sig, expectedSig)) return null;

  const now = nowSec ?? Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= now) return null;
  if (typeof payload.nbf === 'number' && payload.nbf > now) return null;
  if (expectedIss && payload.iss !== expectedIss) return null;
  if (expectedAud) {
    const audOk = Array.isArray(payload.aud)
      ? payload.aud.includes(expectedAud)
      : payload.aud === expectedAud;
    if (!audOk) return null;
  }
  return payload;
}

export function hasScope(auth, requiredScope) {
  if (!auth || !Array.isArray(auth.scopes)) return false;
  return auth.scopes.includes(requiredScope);
}

function unauthorizedResponse(publicUrl, message = 'Authentication required') {
  const metaUrl = resourceMetadataUrlFor(publicUrl);
  const wwwAuth = metaUrl ? `Bearer resource_metadata="${metaUrl}"` : 'Bearer';
  return new Response(JSON.stringify({ error: message }), {
    status: 401,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'WWW-Authenticate': wwwAuth,
    },
  });
}

/**
 * Authenticates an /mcp request using either:
 * - Static bearer token (env.MCP_TOKEN_HASH)
 * - OAuth 2.1 HS256 JWT (env.OAUTH_SIGNING_KEY, aud = `${PUBLIC_URL}/mcp`)
 */
export async function authenticateMcpRequest(request, env = {}, { nowSec } = {}) {
  const publicUrl = normalizePublicUrl(env.PUBLIC_URL || new URL(request.url).origin);
  const resourceUrl = resourceUrlFor(publicUrl);
  const hasTokenHash =
    typeof env.MCP_TOKEN_HASH === 'string' && env.MCP_TOKEN_HASH.trim().length > 0;
  const hasSyncToken = typeof env.SYNC_TOKEN === 'string' && env.SYNC_TOKEN.trim().length >= 16;
  const hasOAuthConfig =
    typeof env.OAUTH_SIGNING_KEY === 'string' && env.OAUTH_SIGNING_KEY.trim().length >= 32;

  if (!hasTokenHash && !hasSyncToken && !hasOAuthConfig) {
    return {
      ok: false,
      response: new Response(
        JSON.stringify({ error: 'MCP auth is not configured on the server' }),
        {
          status: 503,
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        },
      ),
    };
  }

  const match = /^Bearer\s+(.+)$/i.exec(request.headers.get('Authorization') || '');
  const token = match ? match[1].trim() : '';
  if (!token) return { ok: false, response: unauthorizedResponse(publicUrl) };

  // 1. Static bearer token path: MCP_TOKEN_HASH (if set) or existing SYNC_TOKEN (constant-time)
  if (hasTokenHash && (await verifySecret(token, env.MCP_TOKEN_HASH))) {
    return {
      ok: true,
      auth: { kind: 'bearer', scopes: [...ALL_SCOPES], subject: 'static-bearer' },
    };
  }
  if (hasSyncToken) {
    const [a, b] = await Promise.all([sha256Bytes(token), sha256Bytes(env.SYNC_TOKEN.trim())]);
    if (timingSafeEqualBytes(a, b)) {
      return {
        ok: true,
        auth: { kind: 'bearer', scopes: [...ALL_SCOPES], subject: 'static-bearer' },
      };
    }
  }

  // 2. OAuth 2.1 JWT access token path
  if (hasOAuthConfig && token.split('.').length === 3) {
    const payload = await verifyJwt(token, env.OAUTH_SIGNING_KEY.trim(), {
      expectedIss: publicUrl,
      expectedAud: resourceUrl,
      nowSec,
    });
    if (payload && payload.token_use === 'access' && typeof payload.scope === 'string') {
      const scopes = payload.scope
        .split(/\s+/)
        .map((s) => s.trim())
        .filter((s) => ALL_SCOPES.includes(s));
      if (scopes.length) {
        return {
          ok: true,
          auth: {
            kind: 'oauth',
            scopes,
            clientId: payload.client_id || '',
            subject: payload.sub || 'nick',
          },
        };
      }
    }
  }

  return { ok: false, response: unauthorizedResponse(publicUrl, 'Invalid or expired token') };
}
