import { describe, expect, it } from "vitest";
import { buildPairHistories, describeExpenseForUser } from "@/lib/pair-history";

const dinner = {
  id: "e1",
  description: "Dinner",
  currency: "USD",
  date: Date.UTC(2025, 0, 5),
  payers: [{ userId: "a", amount: 90 }],
  splits: [
    { userId: "a", amount: 30 },
    { userId: "b", amount: 30 },
    { userId: "c", amount: 30 },
  ],
};

describe("buildPairHistories", () => {
  it("lists expenses and transfers per pair and nets them", () => {
    const h = buildPairHistories(
      [dinner],
      [
        {
          id: "s1",
          fromUserId: "b",
          toUserId: "a",
          amount: 10,
          currency: "USD",
          date: Date.UTC(2025, 0, 8),
        },
      ],
      ["a", "b", "c"]
    );
    const ab = h.find((p) => p.userAId === "a" && p.userBId === "b")!;
    expect(ab.entries).toHaveLength(2);
    expect(ab.netByCurrency.USD).toBe(-20); // b owes a 20
    const bc = h.find((p) => p.userAId === "b" && p.userBId === "c");
    expect(bc).toBeUndefined();
  });
});

describe("describeExpenseForUser", () => {
  const base = {
    actorName: "Ann",
    description: "Dinner",
    currency: "USD",
    total: 90,
    payers: dinner.payers,
    nameById: { a: "Ann", b: "Bob", c: "Cy", d: "Di" },
    format: (n: number, c: string) => `${c} ${n}`,
  };
  it("states the share for an involved member", () => {
    const t = describeExpenseForUser({ ...base, splits: dinner.splits, userId: "b" });
    expect(t).toContain("your share is USD 30");
    expect(t).toContain("you owe USD 30");
  });
  it("says when the member is not involved", () => {
    const t = describeExpenseForUser({ ...base, splits: dinner.splits, userId: "d" });
    expect(t).toContain("not part of this expense");
  });
});
