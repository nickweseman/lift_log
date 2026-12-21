// Cloudflare Pages Function: Streamable HTTP MCP endpoint at /mcp.
import { handleMcpRequest } from '../lib/mcp-server.mjs';
import { r2Store } from '../lib/r2-store.mjs';

const BINDING = 'LIFT_LOG_DATA';

export async function onRequest({ request, env = {} }) {
  return handleMcpRequest(request, env, () => {
    if (!env[BINDING]) throw Error(`R2 binding ${BINDING} is missing`);
    return r2Store(env[BINDING]);
  });
}
