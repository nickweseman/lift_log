// Adapter: gives a Cloudflare R2 bucket the small store interface lib/sync-handler.mjs uses
// (the subset of Netlify Blobs it was written against), so the handler runs unchanged on Cloudflare.
// R2 reads are strongly consistent: a GET right after a POST returns the new document, as the
// Netlify store did with consistency: 'strong'.

/**
 * @param {{get: Function, head: Function, put: Function, list: Function, delete: Function}} bucket
 *   an R2Bucket binding (env.LIFT_LOG_DATA in the Pages Function).
 */
export function r2Store(bucket) {
  return {
    /** Stored value as text, or parsed JSON with {type: 'json'}; null when the key does not exist. */
    async get(key, { type } = {}) {
      const object = await bucket.get(key);
      if (!object) return null;
      return type === 'json' ? object.json() : object.text();
    },
    /**
     * Stores a string. With {onlyIfNew: true} an existing key is left alone. The check and the write
     * are two calls: two saves in the same instant could both write, which only matters for the daily
     * backup (both would copy the same day's document).
     */
    async set(key, value, { onlyIfNew = false } = {}) {
      if (onlyIfNew && (await bucket.head(key))) return { modified: false };
      await bucket.put(key, value, { httpMetadata: { contentType: 'application/json' } });
      return { modified: true };
    },
    /** Something truthy when the key exists, else null. */
    async getMetadata(key) {
      const object = await bucket.head(key);
      return object ? { etag: object.etag } : null;
    },
    /** All keys with the prefix (R2 returns at most 1000 per page, so pages are followed). */
    async list({ prefix = '' } = {}) {
      const blobs = [];
      let cursor;
      do {
        const page = await bucket.list({ prefix, cursor });
        for (const o of page.objects) blobs.push({ key: o.key, etag: o.etag });
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
      return { blobs, directories: [] };
    },
    async delete(key) {
      await bucket.delete(key);
    },
  };
}
