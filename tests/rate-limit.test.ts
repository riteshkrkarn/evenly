import { beforeAll, describe, expect, it, vi } from "vitest";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";

const client = createClient({ url: "file::memory:" });
vi.doMock("@/db", () => ({ db: drizzle(client) }));
let checkRateLimit: typeof import("@/lib/security").checkRateLimit;

beforeAll(async () => {
  ({ checkRateLimit } = await import("@/lib/security"));
  await client.execute(`CREATE TABLE rate_limits (
    id TEXT PRIMARY KEY, key TEXT NOT NULL UNIQUE,
    count INTEGER NOT NULL, window_start INTEGER NOT NULL
  )`);
});

describe("rate limits", () => {
  it("allows only the configured number of concurrent attempts", async () => {
    const results = await Promise.all(
      Array.from({ length: 30 }, () => checkRateLimit("concurrent", 20))
    );
    expect(results.filter((result) => result.ok)).toHaveLength(20);
    expect(results.filter((result) => !result.ok)).toHaveLength(10);
  });

  it("starts a new window after expiration", async () => {
    await client.execute({
      sql: "INSERT INTO rate_limits VALUES (?, ?, ?, ?)",
      args: ["old", "expired", 20, Date.now() - 16 * 60 * 1000],
    });
    expect(await checkRateLimit("expired", 20)).toEqual({ ok: true });
  });

  it("prunes old keys without removing a current rate limit", async () => {
    await client.execute({ sql: "INSERT INTO rate_limits VALUES (?, ?, ?, ?)", args: ["stale", "stale", 20, Date.now() - 25 * 60 * 60 * 1000] });
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    try { await checkRateLimit("active", 20); } finally { random.mockRestore(); }
    expect((await client.execute("SELECT key FROM rate_limits WHERE key = 'stale'")).rows).toHaveLength(0);
    expect((await client.execute("SELECT key FROM rate_limits WHERE key = 'active'")).rows).toHaveLength(1);
  });
});
