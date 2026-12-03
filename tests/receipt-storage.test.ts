import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { pathToFileURL } from "url";

const dir = mkdtempSync(path.join(tmpdir(), "evenly-receipt-"));
process.env.DATABASE_URL = pathToFileURL(path.join(dir, "test.db")).href;
delete process.env.TURSO_DATABASE_URL;
vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: "a", name: "A" } }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
let client: typeof import("@/db").client;
let attach: typeof import("@/actions/advanced").attachReceiptAction;
let download: typeof import("@/app/(app)/groups/[id]/expenses/[expenseId]/receipt/route").GET;
beforeAll(async () => {
  ({ client } = await import("@/db"));
  await (await import("@/db/migrate-fn")).migrate();
  for (const sql of [
    "INSERT INTO users (id,email,password_hash,name) VALUES ('a','a@example.com','hash','A')",
    "INSERT INTO groups (id,name) VALUES ('g','Group')",
    "INSERT INTO group_members (id,group_id,user_id) VALUES ('ma','g','a')",
    "INSERT INTO expenses (id,group_id,description,amount,date,created_by_id) VALUES ('e','g','Dinner',20,0,'a')",
  ]) await client.execute(sql);
  ({ attachReceiptAction: attach } = await import("@/actions/advanced"));
  ({ GET: download } = await import("@/app/(app)/groups/[id]/expenses/[expenseId]/receipt/route"));
});
afterAll(() => { client?.close(); try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows may retain SQLite handles briefly. */ } });

describe("durable receipt storage", () => {
  it("round-trips a multi-chunk receipt through the database", async () => {
    const bytes = new Uint8Array(140_000).fill(42);
    bytes.set([0x89, 0x50, 0x4e, 0x47]);
    const form = new FormData();
    form.set("receipt", new File([bytes], "receipt.png", { type: "image/png" }));
    expect(await attach("e", form)).toEqual({ success: "Receipt saved." });
    const result = await download(new Request("http://localhost"), { params: Promise.resolve({ id: "g", expenseId: "e" }) });
    expect(result.status).toBe(200);
    expect(new Uint8Array(await result.arrayBuffer())).toEqual(bytes);
    const update = new FormData();
    update.set("merchant", "Updated merchant");
    expect(await attach("e", update)).toEqual({ success: "Receipt saved." });
    const retained = await download(new Request("http://localhost"), { params: Promise.resolve({ id: "g", expenseId: "e" }) });
    expect(new Uint8Array(await retained.arrayBuffer())).toEqual(bytes);
  });
});
