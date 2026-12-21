// RFC 8414 OAuth 2.0 Authorization Server Metadata at /.well-known/oauth-authorization-server.
import { handleAuthorizationServerMetadata } from '../../lib/mcp-oauth.mjs';

export async function onRequest({ request, env = {} }) {
  return handleAuthorizationServerMetadata(request, env);
}
