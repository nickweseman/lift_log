// RFC 9728 OAuth 2.0 Protected Resource Metadata at /.well-known/oauth-protected-resource.
import { handleProtectedResourceMetadata } from '../../lib/mcp-oauth.mjs';

export async function onRequest({ request, env = {} }) {
  return handleProtectedResourceMetadata(request, env);
}
