import type { Context, Next } from "hono";
import type { Env } from "../types";

/**
 * Lightweight D1-backed sliding/fixed window rate limiter per client IP + route group.
 */
export function rateLimit(options: {
  prefix: string;
  maxRequests: number;
  windowSeconds: number;
}) {
  return async (
    c: Context<{ Bindings: Env }>,
    next: Next
  ): Promise<Response | void> => {
    const ip =
      c.req.header("CF-Connecting-IP") ??
      c.req.header("X-Forwarded-For")?.split(",")[0]?.trim() ??
      "local";

    const nowSec = Math.floor(Date.now() / 1000);
    const windowBucket = Math.floor(nowSec / options.windowSeconds);
    const key = `${options.prefix}:${ip}:${windowBucket}`;

    try {
      const row = await c.env.DB.prepare(
        `INSERT INTO rate_limits (key, count, window_start)
         VALUES (?, 1, ?)
         ON CONFLICT(key) DO UPDATE SET count = count + 1
         RETURNING count`
      )
        .bind(key, windowBucket * options.windowSeconds)
        .first<{ count: number }>();

      if (row && row.count > options.maxRequests) {
        return c.json(
          { error: "Too many requests. Please slow down and try again." },
          429
        );
      }
    } catch (err) {
      // Fail open on rate-limit storage error so orders aren't blocked
      console.warn("[RateLimit] D1 check skipped:", err);
    }

    await next();
  };
}
