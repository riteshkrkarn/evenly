import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { pathToFileURL } from "url";

const state = vi.hoisted(() => ({ text: "" }));
const dir = mkdtempSync(path.join(tmpdir(), "evenly-reset-"));
process.env.DATABASE_URL = pathToFileURL(path.join(dir, "test.db")).href;
delete process.env.TURSO_DATABASE_URL;
vi.mock("@/auth", () => ({ signIn: vi.fn(), signOut: vi.fn() }));
vi.mock("next-auth", () => ({ AuthError: class AuthError extends Error {} }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/request-key", () => ({ clientKey: async () => "test" }));
vi.mock("@/lib/email", () => ({ appOrigin: () => "https://example.test", isEmailConfigured: () => true, maskEmail: () => "masked", sendEmail: async ({ text }: { text: string }) => { state.text = text; return { ok: true }; } }));
let client: typeof import("@/db").client;
let actions: typeof import("@/actions/auth");
beforeAll(async () => {
  ({ client } = await import("@/db"));
  await (await import("@/db/migrate-fn")).migrate();
  await client.execute("INSERT INTO users (id,email,password_hash,name) VALUES ('a','a@example.com','old','A')");
  actions = await import("@/actions/auth");
});
afterAll(() => { client?.close(); try { rmSync(dir, { recursive: true, force: true }); } catch { /* SQLite may retain Windows handles briefly. */ } });
describe("password reset tokens", () => {
  it("stores only a hash and allows the token to be redeemed once", async () => {
    const request = new FormData(); request.set("email", "a@example.com");
    expect((await actions.requestPasswordResetAction({}, request)).success).toBeTruthy();
    const token = state.text.match(/token=(rst_[a-f0-9]+)/)?.[1];
    expect(token).toBeTruthy();
    const rows = await client.execute("SELECT token FROM password_reset_tokens");
    expect(rows.rows[0].token).not.toBe(token);
    const form = new FormData(); form.set("token", token!); form.set("password", "a-new-password");
    expect((await actions.resetPasswordAction({}, form)).success).toBeTruthy();
    expect((await actions.resetPasswordAction({}, form)).error).toMatch(/invalid|expired/i);
  });
});
