import { describe, expect, it, vi } from "vitest";

const { remove } = vi.hoisted(() => ({ remove: vi.fn() }));
vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: "a", name: "A" } }) }));
vi.mock("@/db", () => ({ db: { delete: remove } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/group-data", () => ({
  assertGroupMember: async () => ({ role: "MEMBER" }),
  assertGroupOwner: vi.fn(),
  getGroupBalances: async () => [{ debts: [{ fromUserId: "a", toUserId: "b", amount: 10 }] }],
}));
import { leaveGroupAction, removeMemberAction } from "@/actions/groups";

describe("group membership with outstanding balances", () => {
  it("prevents leaving or removing a member with an active debt", async () => {
    expect((await leaveGroupAction("g", {})).error).toMatch(/settle/i);
    expect((await removeMemberAction("g", "b", {})).error).toMatch(/settle/i);
    expect(remove).not.toHaveBeenCalled();
  });
});
