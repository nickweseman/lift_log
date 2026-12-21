// OAuth 2.1 Authorization & Consent endpoint at /oauth/authorize (gated behind Cloudflare Access PIN).
import { handleAuthorize } from '../../lib/mcp-oauth.mjs';
import { r2Store } from '../../lib/r2-store.mjs';

const BINDING = 'LIFT_LOG_DATA';

export async function onRequest({ request, env = {} }) {
  if (!env[BINDING]) {
    return new Response('Storage unavailable', { status: 503 });
  }
  return handleAuthorize(request, env, r2Store(env[BINDING]));
}
