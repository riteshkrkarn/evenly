import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { pathToFileURL } from "url";

const dir = mkdtempSync(path.join(tmpdir(), "evenly-settlement-"));
process.env.DATABASE_URL = pathToFileURL(path.join(dir, "test.db")).href;
delete process.env.TURSO_DATABASE_URL;
vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: "a", name: "A" } }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

let client: typeof import("@/db").client;
let createSettlementAction: typeof import("@/actions/settlements").createSettlementAction;
beforeAll(async () => {
  ({ client } = await import("@/db"));
  const { migrate } = await import("@/db/migrate-fn");
  await migrate();
  for (const sql of [
    "INSERT INTO users (id,email,password_hash,name) VALUES ('a','a@example.com','hash','A'),('b','b@example.com','hash','B')",
    "INSERT INTO groups (id,name) VALUES ('g','Group')",
    "INSERT INTO group_members (id,group_id,user_id) VALUES ('ma','g','a'),('mb','g','b')",
    "INSERT INTO expenses (id,group_id,description,amount,date,created_by_id) VALUES ('e','g','Dinner',20,0,'b')",
    "INSERT INTO expense_payers (id,expense_id,user_id,amount) VALUES ('p','e','b',20)",
    "INSERT INTO expense_splits (id,expense_id,user_id,amount) VALUES ('s','e','a',20)",
  ]) await client.execute(sql);
  ({ createSettlementAction } = await import("@/actions/settlements"));
});
afterAll(() => {
  client?.close();
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows may retain SQLite handles briefly. */ }
});

describe("concurrent settlements", () => {
  it("records at most the outstanding balance", async () => {
    const form = () => {
      const data = new FormData();
      for (const [key, value] of Object.entries({ fromUserId: "a", toUserId: "b", amount: "20", currency: "INR", date: "2026-12-04", stay: "1" })) data.set(key, value);
      return data;
    };
    await Promise.allSettled([createSettlementAction("g", {}, form()), createSettlementAction("g", {}, form())]);
    const result = await client.execute("SELECT COUNT(*) AS count, SUM(amount) AS total FROM settlements");
    expect(Number(result.rows[0].count)).toBe(1);
    expect(Number(result.rows[0].total)).toBe(20);
  });
});
