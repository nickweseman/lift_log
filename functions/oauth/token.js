// OAuth 2.1 Token endpoint at /oauth/token (authorization_code + rotating refresh_token).
import { handleToken } from '../../lib/mcp-oauth.mjs';
import { r2Store } from '../../lib/r2-store.mjs';

const BINDING = 'LIFT_LOG_DATA';

export async function onRequest({ request, env = {} }) {
  if (!env[BINDING]) {
    return new Response(
      JSON.stringify({ error: 'server_error', error_description: 'Storage unavailable' }),
      {
        status: 503,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      },
    );
  }
  return handleToken(request, env, r2Store(env[BINDING]));
}
