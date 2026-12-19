// Shared-secret check for /api/sync on Cloudflare Pages (the user asked for it, 2026-12-19).
// The secret is the Pages secret SYNC_TOKEN. Clients send it as `Authorization: Bearer <code>` on every
// GET and POST: the app (entered once per device in Settings, kept in localStorage) and the user's daily
// export automation. Fails closed: with no SYNC_TOKEN configured, nothing is read or written.

export const MIN_TOKEN_LENGTH = 16;

const json = (status, body, extra = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra },
  });

async function digest(text) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

/** Compares SHA-256 digests byte by byte without stopping early, so timing says nothing about the code. */
async function sameSecret(a, b) {
  const [x, y] = await Promise.all([digest(a), digest(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

/**
 * @param {Request} request
 * @param {string | undefined} expected the configured SYNC_TOKEN
 * @returns {Promise<Response | null>} a 401/503 response to send, or null when the request may go on.
 */
export async function checkSyncToken(request, expected) {
  if (typeof expected !== 'string' || expected.trim().length < MIN_TOKEN_LENGTH)
    return json(503, { error: 'Sync code is not configured on the server' });
  const match = /^Bearer\s+(.+)$/i.exec(request.headers.get('Authorization') || '');
  const given = match ? match[1].trim() : '';
  if (!given || !(await sameSecret(given, expected.trim())))
    return json(401, { error: 'Sync code required' }, { 'WWW-Authenticate': 'Bearer' });
  return null;
}
