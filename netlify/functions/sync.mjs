// Netlify Function behind /api/sync (see netlify.toml). Logic lives in ../../lib/sync-handler.mjs.
import { getStore } from '@netlify/blobs';
import { handleSync, STORE_NAME } from '../../lib/sync-handler.mjs';

export default async function handler(request) {
  return handleSync(request, () => getStore({ name: STORE_NAME, consistency: 'strong' }));
}
