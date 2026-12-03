import { lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { rateLimits } from "@/db/schema";
import { createId } from "@/lib/id";

const WINDOW_MS = 15 * 60 * 1000;

export async function checkRateLimit(
  key: string,
  limit: number
): Promise<{ ok: true } | { ok: false; retryAfterSec: number }> {
  const now = Date.now();
  // Periodically prune inactive keys; active windows must never be removed.
  if (Math.random() < 0.01) {
    await db.delete(rateLimits).where(lt(rateLimits.windowStart, new Date(now - 24 * 60 * 60 * 1000)));
  }
  const expired = sql`${rateLimits.windowStart} <= ${now - WINDOW_MS}`;
  const [row] = await db.insert(rateLimits).values({
    id: createId("rl"), key, count: 1, windowStart: new Date(now),
  }).onConflictDoUpdate({
    target: rateLimits.key,
    set: {
      count: sql`case when ${expired} then 1 else ${rateLimits.count} + 1 end`,
      windowStart: sql`case when ${expired} then ${now} else ${rateLimits.windowStart} end`,
    },
  }).returning();

  if (row.count > limit) {
    const retryAfterSec = Math.ceil(
      (WINDOW_MS - (now - row.windowStart.getTime())) / 1000
    );
    return { ok: false, retryAfterSec };
  }

  return { ok: true };
}

export function safeNextPath(
  raw: FormDataEntryValue | null,
  origin = process.env.APP_URL ?? "http://localhost:3000"
) {
  const next = String(raw ?? "/dashboard").trim();
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\")) {
    return "/dashboard";
  }
  if (/%2f|%5c|@/i.test(next)) {
    return "/dashboard";
  }
  try {
    const base = new URL(origin);
    const resolved = new URL(next, base);
    if (resolved.origin !== base.origin) return "/dashboard";
    return `${resolved.pathname}${resolved.search}${resolved.hash}` || "/dashboard";
  } catch {
    return "/dashboard";
  }
}

export function validatePassword(password: string): string | null {
  if (!password) return "Enter a new password.";
  if (password.length < 10) {
    return "Password must be at least 10 characters.";
  }
  if (password.length > 72) {
    return "Password must be at most 72 characters.";
  }
  if (Buffer.byteLength(password, "utf8") > 72) {
    return "Password must be at most 72 UTF-8 bytes. Some characters use more than one byte.";
  }
  return null;
}
