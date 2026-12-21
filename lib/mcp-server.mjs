// Streamable HTTP MCP endpoint handler for Lift Log (JSON-RPC 2.0 over POST /mcp).
// Follows the same transport conventions as Body Tracker:
// - Supported protocol versions: 2025-11-25 (Gemini), 2025-06-18, 2025-03-26, 2024-11-05
// - GET /mcp -> 405 Allow: POST; DELETE /mcp -> 204
// - Dual auth (static bearer OR OAuth 2.1 JWT) with server-side scope enforcement.

import { authenticateMcpRequest, hasScope } from './mcp-auth.mjs';
import { TOOL_BY_NAME, TOOL_DEFS, callTool } from './mcp-tools.mjs';

const DEFAULT_PROTOCOL_VERSION = '2025-06-18';
const SUPPORTED_VERSIONS = new Set(['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']);

const SERVER_INFO = {
  name: 'lift-log-mcp',
  version: '1.0.0',
};

const jsonRes = (status, body, extra = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra },
  });

const rpcResult = (id, result) => ({ jsonrpc: '2.0', id, result });
const rpcError = (id, code, message, data) => ({
  jsonrpc: '2.0',
  id: id ?? null,
  error: data !== undefined ? { code, message, data } : { code, message },
});

export async function handleMcpRequest(request, env, openStore, { now = () => new Date() } = {}) {
  if (request.method === 'GET') {
    return jsonRes(405, { error: 'Method not allowed; use POST for JSON-RPC' }, { Allow: 'POST' });
  }
  if (request.method === 'DELETE') {
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  }
  if (request.method !== 'POST') {
    return jsonRes(405, { error: 'Method not allowed' }, { Allow: 'POST, DELETE' });
  }

  const nowSec = Math.floor(now().getTime() / 1000);
  const authResult = await authenticateMcpRequest(request, env, { nowSec });
  if (!authResult.ok) return authResult.response;
  const { auth } = authResult;

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonRes(400, rpcError(null, -32700, 'Parse error'));
  }

  const isBatch = Array.isArray(body);
  const messages = isBatch ? body : [body];
  if (!messages.length) return jsonRes(400, rpcError(null, -32600, 'Invalid Request'));

  const responses = [];
  for (const msg of messages) {
    if (
      !msg ||
      typeof msg !== 'object' ||
      msg.jsonrpc !== '2.0' ||
      typeof msg.method !== 'string'
    ) {
      responses.push(rpcError(msg?.id ?? null, -32600, 'Invalid Request'));
      continue;
    }
    const isNotification = msg.id === undefined;
    const method = msg.method;
    const params = msg.params && typeof msg.params === 'object' ? msg.params : {};

    if (method === 'notifications/initialized' || method.startsWith('notifications/')) {
      continue;
    }

    if (method === 'initialize') {
      const requested = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
      const protocolVersion = SUPPORTED_VERSIONS.has(requested)
        ? requested
        : DEFAULT_PROTOCOL_VERSION;
      responses.push(
        rpcResult(msg.id, {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
        }),
      );
      continue;
    }

    if (method === 'ping') {
      if (!isNotification) responses.push(rpcResult(msg.id, {}));
      continue;
    }

    if (method === 'tools/list') {
      const visibleTools = TOOL_DEFS.filter((t) => hasScope(auth, t.scope)).map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
      }));
      responses.push(rpcResult(msg.id, { tools: visibleTools }));
      continue;
    }

    if (method === 'tools/call') {
      const toolName = typeof params.name === 'string' ? params.name : '';
      const tool = TOOL_BY_NAME.get(toolName);
      if (!tool) {
        responses.push(rpcError(msg.id, -32602, `Unknown tool: ${toolName}`));
        continue;
      }
      if (!hasScope(auth, tool.scope)) {
        responses.push(
          rpcResult(msg.id, {
            isError: true,
            content: [
              {
                type: 'text',
                text: `Insufficient scope: tool "${tool.name}" requires "${tool.scope}".`,
              },
            ],
          }),
        );
        continue;
      }
      try {
        const store = openStore();
        const data = await callTool(tool.name, params.arguments || {}, store, { now });
        responses.push(
          rpcResult(msg.id, {
            content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
          }),
        );
      } catch (e) {
        responses.push(
          rpcResult(msg.id, {
            isError: true,
            content: [{ type: 'text', text: String(e?.message || e) }],
          }),
        );
      }
      continue;
    }

    if (!isNotification) {
      responses.push(rpcError(msg.id, -32601, `Method not found: ${method}`));
    }
  }

  if (!responses.length) {
    return new Response(null, { status: 202, headers: { 'Cache-Control': 'no-store' } });
  }
  return jsonRes(200, isBatch ? responses : responses[0]);
}
