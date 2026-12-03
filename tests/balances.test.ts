import { describe, expect, it } from "vitest";
import {
  computeNetBalances,
  computePairwiseDebts,
  simplifyDebts,
  summarizeBalances,
  hasDebtCycle,
} from "@/lib/balances";
import { computeSplits, validatePayers } from "@/lib/split-validator";
import { safeNextPath, validatePassword } from "@/lib/security";
import { suggestSettlements } from "@/lib/debt-simplifier";

describe("computeSplits", () => {
  it("allocates small totals without negative shares", () => {
    const people = ["a", "b", "c", "d"].map((userId) => ({ userId }));
    expect(computeSplits(0.02, "EQUAL", people).map((s) => s.amount)).toEqual([0.01, 0.01, 0, 0]);
    for (const mode of ["PERCENTAGE", "SHARES"] as const) {
      const splits = computeSplits(0.02, mode, people.map((person, i) => ({ ...person, percent: i === 0 ? 0 : [0, 33.33, 33.33, 33.34][i], shares: i === 0 ? 0 : 1 })));
      expect(splits[0].amount).toBe(0);
      expect(splits.every((s) => s.amount >= 0)).toBe(true);
      expect(splits.reduce((sum, s) => sum + Math.round(s.amount * 100), 0)).toBe(2);
    }
  });
  it("rejects negative and non-finite percentage and share values", () => {
    expect(() => computeSplits(100, "PERCENTAGE", [{ userId: "a", percent: -50 }, { userId: "b", percent: 150 }])).toThrow();
    expect(() => computeSplits(100, "SHARES", [{ userId: "a", shares: -1 }, { userId: "b", shares: 2 }])).toThrow();
    expect(() => computeSplits(100, "SHARES", [{ userId: "a", shares: NaN }])).toThrow();
  });
  it("splits equally with remainder on first", () => {
    const splits = computeSplits(100, "EQUAL", [
      { userId: "a" },
      { userId: "b" },
      { userId: "c" },
    ]);
    const sum = splits.reduce((s, x) => s + x.amount, 0);
    expect(sum).toBe(100);
    expect(splits).toHaveLength(3);
  });

  it("validates exact totals", () => {
    expect(() =>
      computeSplits(50, "EXACT", [
        { userId: "a", amount: 20 },
        { userId: "b", amount: 20 },
      ])
    ).toThrow();
  });

  it("rejects exact splits that differ by one cent", () => {
    expect(() => computeSplits(1, "EXACT", [{ userId: "a", amount: 0.99 }])).toThrow();
    expect(() => validatePayers(1, [{ userId: "a", amount: 0.99 }])).toThrow();
  });

  it("splits by percentage with remainder on first", () => {
    const splits = computeSplits(100, "PERCENTAGE", [
      { userId: "a", percent: 33.33 },
      { userId: "b", percent: 33.33 },
      { userId: "c", percent: 33.34 },
    ]);
    expect(splits.reduce((s, x) => s + x.amount, 0)).toBe(100);
  });

  it("splits by shares", () => {
    const splits = computeSplits(90, "SHARES", [
      { userId: "a", shares: 1 },
      { userId: "b", shares: 2 },
    ]);
    expect(splits.find((s) => s.userId === "a")?.amount).toBe(30);
    expect(splits.find((s) => s.userId === "b")?.amount).toBe(60);
  });
});

describe("validatePayers", () => {
  it("requires payer total to match", () => {
    expect(() =>
      validatePayers(100, [
        { userId: "a", amount: 40 },
        { userId: "b", amount: 50 },
      ])
    ).toThrow();
    expect(() =>
      validatePayers(100, [
        { userId: "a", amount: 40 },
        { userId: "b", amount: 60 },
      ])
    ).not.toThrow();
  });
});

describe("simplifyDebts", () => {
  it("detects circular direct debts left by a simplified payment", () => {
    const debts = [
      { fromUserId: "a", toUserId: "b", amount: 20, currency: "INR" },
      { fromUserId: "b", toUserId: "c", amount: 20, currency: "INR" },
      { fromUserId: "c", toUserId: "a", amount: 20, currency: "INR" },
    ];
    expect(hasDebtCycle(debts)).toBe(true);
    expect(hasDebtCycle(debts.slice(0, 2))).toBe(false);
  });
  it("reduces A->B and B->C into A->C", () => {
    const net = computeNetBalances(
      [
        {
          currency: "INR",
          payers: [{ userId: "b", amount: 20 }],
          splits: [
            { userId: "a", amount: 20 },
            { userId: "b", amount: 0 },
          ],
        },
        {
          currency: "INR",
          payers: [{ userId: "c", amount: 20 }],
          splits: [
            { userId: "b", amount: 20 },
            { userId: "c", amount: 0 },
          ],
        },
      ],
      []
    );
    const inr = net.get("INR")!;
    const debts = simplifyDebts(inr, "INR");
    expect(debts.length).toBe(1);
    expect(debts[0].fromUserId).toBe("a");
    expect(debts[0].toUserId).toBe("c");
    expect(debts[0].amount).toBe(20);
  });
});

describe("computePairwiseDebts", () => {
  it("preserves each person's net balance for a multi-payer expense", () => {
    const expenses = [{ currency: "INR", payers: [{ userId: "a", amount: 0.01 }, { userId: "b", amount: 0.02 }], splits: [{ userId: "a", amount: 0.01 }, { userId: "b", amount: 0.01 }, { userId: "c", amount: 0.01 }] }];
    const net = computeNetBalances(expenses, []).get("INR")!;
    const debts = computePairwiseDebts(expenses, []).get("INR") ?? [];
    for (const id of ["a", "b", "c"]) {
      const pairNet = debts.reduce((sum, d) => sum + (d.toUserId === id ? d.amount : 0) - (d.fromUserId === id ? d.amount : 0), 0);
      expect(Math.round(pairNet * 100)).toBe(Math.round((net.get(id) ?? 0) * 100));
    }
  });
  it("preserves net balances for many small payer and split combinations", () => {
    for (let total = 1; total <= 12; total++) {
      for (let firstPayer = 0; firstPayer <= total; firstPayer++) {
        for (let firstShare = 0; firstShare <= total; firstShare++) {
          const expenses = [{ currency: "INR", payers: [{ userId: "a", amount: firstPayer / 100 }, { userId: "b", amount: (total - firstPayer) / 100 }], splits: [{ userId: "a", amount: firstShare / 100 }, { userId: "c", amount: (total - firstShare) / 100 }] }];
          const net = computeNetBalances(expenses, []).get("INR")!;
          const debts = computePairwiseDebts(expenses, []).get("INR") ?? [];
          for (const id of ["a", "b", "c"]) {
            const actual = debts.reduce((sum, d) => sum + (d.toUserId === id ? Math.round(d.amount * 100) : 0) - (d.fromUserId === id ? Math.round(d.amount * 100) : 0), 0);
            expect(actual).toBe(Math.round((net.get(id) ?? 0) * 100));
          }
        }
      }
    }
  });
  it("keeps both sides when a user owes one person and is owed by another", () => {
    const pairwise = computePairwiseDebts(
      [
        {
          currency: "INR",
          payers: [{ userId: "mayank", amount: 100 }],
          splits: [
            { userId: "ritesh", amount: 50 },
            { userId: "mayank", amount: 50 },
          ],
        },
        {
          currency: "INR",
          payers: [{ userId: "ritesh", amount: 80 }],
          splits: [
            { userId: "shreshth", amount: 80 },
            { userId: "ritesh", amount: 0 },
          ],
        },
      ],
      []
    );
    const debts = pairwise.get("INR") ?? [];
    expect(debts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          fromUserId: "ritesh",
          toUserId: "mayank",
          amount: 50,
        }),
        expect.objectContaining({
          fromUserId: "shreshth",
          toUserId: "ritesh",
          amount: 80,
        }),
      ])
    );
  });
});

describe("summarizeBalances simplify flag", () => {
  it("uses simplified debts when simplify is true and pairwise when false", () => {
    const expenses = [
      {
        currency: "INR",
        payers: [{ userId: "b", amount: 20 }],
        splits: [
          { userId: "a", amount: 20 },
          { userId: "b", amount: 0 },
        ],
      },
      {
        currency: "INR",
        payers: [{ userId: "c", amount: 20 }],
        splits: [
          { userId: "b", amount: 20 },
          { userId: "c", amount: 0 },
        ],
      },
    ];
    const net = computeNetBalances(expenses, []);
    const pairwise = computePairwiseDebts(expenses, []);
    const simplified = summarizeBalances(net, true, pairwise);
    const direct = summarizeBalances(net, false, pairwise);

    expect(simplified[0].debts).toHaveLength(1);
    expect(simplified[0].debts[0]).toMatchObject({
      fromUserId: "a",
      toUserId: "c",
      amount: 20,
    });
    expect(direct[0].debts.length).toBeGreaterThan(1);
    expect(direct[0].debts).toEqual(pairwise.get("INR"));
  });

  it("keeps currencies separate and does not mix amounts", () => {
    const net = computeNetBalances(
      [
        {
          currency: "INR",
          payers: [{ userId: "a", amount: 100 }],
          splits: [
            { userId: "a", amount: 50 },
            { userId: "b", amount: 50 },
          ],
        },
        {
          currency: "USD",
          payers: [{ userId: "a", amount: 10 }],
          splits: [
            { userId: "a", amount: 5 },
            { userId: "b", amount: 5 },
          ],
        },
      ],
      []
    );
    const summaries = summarizeBalances(net, false, computePairwiseDebts(
      [
        {
          currency: "INR",
          payers: [{ userId: "a", amount: 100 }],
          splits: [
            { userId: "a", amount: 50 },
            { userId: "b", amount: 50 },
          ],
        },
        {
          currency: "USD",
          payers: [{ userId: "a", amount: 10 }],
          splits: [
            { userId: "a", amount: 5 },
            { userId: "b", amount: 5 },
          ],
        },
      ],
      []
    ));
    expect(summaries.map((s) => s.currency).sort()).toEqual(["INR", "USD"]);
    expect(summaries.find((s) => s.currency === "INR")?.netByUser.a).toBe(50);
    expect(summaries.find((s) => s.currency === "USD")?.netByUser.a).toBe(5);
  });
});

describe("settlement amount caps (logic)", () => {
  it("pairwise debt amount is the max payable", () => {
    const pairwise = computePairwiseDebts(
      [
        {
          currency: "INR",
          payers: [{ userId: "a", amount: 100 }],
          splits: [
            { userId: "a", amount: 40 },
            { userId: "b", amount: 60 },
          ],
        },
      ],
      []
    );
    const debt = (pairwise.get("INR") ?? []).find(
      (d) => d.fromUserId === "b" && d.toUserId === "a"
    );
    expect(debt?.amount).toBe(60);
    expect(70 > (debt?.amount ?? 0)).toBe(true);
  });
});

describe("safeNextPath", () => {
  it("rejects protocol-relative and encoded open redirects", () => {
    expect(safeNextPath("//evil.com")).toBe("/dashboard");
    expect(safeNextPath("/%2f%2fevil.com")).toBe("/dashboard");
    expect(safeNextPath("https://evil.com")).toBe("/dashboard");
    expect(safeNextPath("/groups/abc")).toBe("/groups/abc");
  });
});

describe("validatePassword", () => {
  it("enforces 10–72 character passwords", () => {
    expect(validatePassword("short")).toMatch(/at least 10/);
    expect(validatePassword("a".repeat(73))).toMatch(/at most 72/);
    expect(validatePassword("é".repeat(37))).toMatch(/72 UTF-8 bytes/);
    expect(validatePassword("longenough1")).toBeNull();
  });
});

describe("suggestSettlements", () => {
  it("wraps simplifyDebts for settlement suggestions", () => {
    const suggestions = suggestSettlements({ a: -20, b: 20 }, "INR");
    expect(suggestions).toEqual([
      expect.objectContaining({
        fromUserId: "a",
        toUserId: "b",
        amount: 20,
        currency: "INR",
      }),
    ]);
  });
});
