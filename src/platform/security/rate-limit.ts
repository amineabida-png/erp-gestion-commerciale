import { appDb } from "@/platform/db/client";

/**
 * Fixed-window counter stored in PostgreSQL (shared by every app instance).
 * Returns false when the key exceeded `max` hits within `windowSec`.
 */
export async function hitRateLimit(key: string, windowSec: number, max: number): Promise<boolean> {
  const now = Date.now();
  const windowStart = now - windowSec * 1000;
  const rows = await appDb.$queryRaw<{ count: number }[]>`
    INSERT INTO rate_limit (id, key, count, last_request)
    VALUES (gen_random_uuid(), ${`app:${key}`}, 1, ${now})
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN rate_limit.last_request < ${windowStart} THEN 1 ELSE rate_limit.count + 1 END,
      last_request = CASE WHEN rate_limit.last_request < ${windowStart} THEN ${now} ELSE rate_limit.last_request END
    RETURNING count`;
  return rows[0].count <= max;
}
