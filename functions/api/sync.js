// Cloudflare Pages Function: serves GET/POST /api/sync (the file path is the route; no redirect needed).
// Needs two settings in the Pages project (Production environment):
// - R2 bucket binding LIFT_LOG_DATA -> bucket pf-workouts-v2 (the data and its daily backups);
// - secret SYNC_TOKEN: every request must send `Authorization: Bearer <SYNC_TOKEN>` (lib/sync-auth.mjs).
// Logic lives in ../../lib/sync-handler.mjs, shared with the old Netlify Function.
import { handleSync } from '../../lib/sync-handler.mjs';
import { r2Store } from '../../lib/r2-store.mjs';
import { checkSyncToken } from '../../lib/sync-auth.mjs';

const BINDING = 'LIFT_LOG_DATA';

export async function onRequest({ request, env = {} }) {
  const denied = await checkSyncToken(request, env.SYNC_TOKEN);
  if (denied) return denied;
  return handleSync(request, () => {
    // A deploy without the binding (e.g. a preview) answers 503: the app keeps its data on the device.
    if (!env[BINDING]) throw Error(`R2 binding ${BINDING} is missing`);
    return r2Store(env[BINDING]);
  });
}
