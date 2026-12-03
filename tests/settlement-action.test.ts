import { describe, expect, it, vi } from "vitest";

const { insertValues } = vi.hoisted(() => ({ insertValues: vi.fn() }));
vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: "a", name: "A" } }) }));
vi.mock("@/db", () => ({ db: { transaction: async (fn: (tx: unknown) => unknown) => fn({
  insert: () => ({ values: insertValues }),
  select: () => ({ from: () => ({ where: () => ({ all: async () => ["a", "b", "c"].map((userId) => ({ userId })) }) }) }),
}) } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/group-data", () => ({
  assertGroupMember: vi.fn(),
  createActivity: vi.fn(),
  createNotification: vi.fn(),
  getGroupMembers: async () => ["a", "b", "c"].map((userId) => ({ userId })),
  getGroupBalancesInTransaction: async () => [{
    currency: "INR",
    debts: [{ fromUserId: "a", toUserId: "c", amount: 20 }],
    pairwiseDebts: [{ fromUserId: "a", toUserId: "b", amount: 20 }],
  }],
}));
import { createSettlementAction } from "@/actions/settlements";

describe("simplified settlement", () => {
  it("accepts the displayed simplified payment", async () => {
    const form = new FormData();
    for (const [key, value] of Object.entries({ fromUserId: "a", toUserId: "c", amount: "20", currency: "INR", date: "2026-12-04", stay: "1" })) form.set(key, value);
    expect(await createSettlementAction("group", {}, form)).toEqual({ success: "Payment recorded." });
    expect(insertValues).toHaveBeenCalledWith(expect.objectContaining({ fromUserId: "a", toUserId: "c", amount: 20 }));
  });
});
