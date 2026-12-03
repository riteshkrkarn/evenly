import { createHash } from "crypto";
import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ config: null as null | { callbacks: { jwt: (params: { token: { id: string; passwordVersion: string } }) => Promise<unknown> } }, passwordHash: "old-hash" }));
vi.mock("next-auth", () => ({ default: (config: typeof state.config) => { state.config = config; return {}; } }));
vi.mock("next-auth/providers/credentials", () => ({ default: (config: unknown) => config }));
vi.mock("@/db", () => ({ db: { select: () => ({ from: () => ({ where: () => ({ get: async () => ({ passwordHash: state.passwordHash }) }) }) }) } }));
import "@/auth";

describe("password reset session revocation", () => {
  it("rejects an existing session once its password hash changes", async () => {
    const version = createHash("sha256").update("old-hash").digest("hex");
    const token = { id: "user", passwordVersion: version };
    expect(await state.config!.callbacks.jwt({ token })).toEqual(token);
    state.passwordHash = "new-hash";
    expect(await state.config!.callbacks.jwt({ token })).toBeNull();
  });
});
