import { roundMoney } from "./utils";

export type HistoryExpense = {
  id: string;
  description: string;
  currency: string;
  date: Date | number;
  payers: Array<{ userId: string; amount: number }>;
  splits: Array<{ userId: string; amount: number }>;
};

export type HistorySettlement = {
  id: string;
  fromUserId: string;
  toUserId: string;
  amount: number;
  currency: string;
  date: Date | number;
  note?: string | null;
};

export type PairEntry = {
  kind: "expense" | "transfer";
  id: string;
  label: string;
  currency: string;
  date: number;
  /** Who owes (expense) or who paid (transfer). */
  fromUserId: string;
  toUserId: string;
  amount: number;
};

export type PairHistory = {
  userAId: string;
  userBId: string;
  entries: PairEntry[];
  /** Net per currency. Positive = A owes B, negative = B owes A. */
  netByCurrency: Record<string, number>;
};

function ts(d: Date | number) {
  return typeof d === "number" ? d : d.getTime();
}

/** How much `debtorId` owes `creditorId` for one expense (payer-weighted). */
export function expenseDebt(
  e: Pick<HistoryExpense, "payers" | "splits">,
  debtorId: string,
  creditorId: string
): number {
  const totalPaid = e.payers.reduce((a, p) => a + p.amount, 0);
  if (totalPaid <= 0) return 0;
  const share = e.splits.find((s) => s.userId === debtorId)?.amount ?? 0;
  const paid = e.payers.find((p) => p.userId === creditorId)?.amount ?? 0;
  return (paid / totalPaid) * share;
}

/**
 * Per pair of people, every expense and transfer that moved money between
 * them. Pairs with no activity are omitted.
 */
export function buildPairHistories(
  expenses: HistoryExpense[],
  settlements: HistorySettlement[],
  memberIds: string[]
): PairHistory[] {
  const result: PairHistory[] = [];
  for (let i = 0; i < memberIds.length; i++) {
    for (let j = i + 1; j < memberIds.length; j++) {
      const a = memberIds[i];
      const b = memberIds[j];
      const entries: PairEntry[] = [];
      const net: Record<string, number> = {};
      const bump = (currency: string, delta: number) => {
        net[currency] = roundMoney((net[currency] ?? 0) + delta);
      };
      for (const e of expenses) {
        const aOwesB = roundMoney(expenseDebt(e, a, b));
        const bOwesA = roundMoney(expenseDebt(e, b, a));
        const diff = roundMoney(aOwesB - bOwesA);
        if (Math.abs(diff) < 0.01) continue;
        const aDebtor = diff > 0;
        entries.push({
          kind: "expense",
          id: e.id,
          label: e.description,
          currency: e.currency,
          date: ts(e.date),
          fromUserId: aDebtor ? a : b,
          toUserId: aDebtor ? b : a,
          amount: Math.abs(diff),
        });
        bump(e.currency, diff);
      }
      for (const s of settlements) {
        const forward = s.fromUserId === a && s.toUserId === b;
        const backward = s.fromUserId === b && s.toUserId === a;
        if (!forward && !backward) continue;
        entries.push({
          kind: "transfer",
          id: s.id,
          label: s.note?.trim() || "Payment",
          currency: s.currency,
          date: ts(s.date),
          fromUserId: s.fromUserId,
          toUserId: s.toUserId,
          amount: s.amount,
        });
        // A paying B reduces what A owes B.
        bump(s.currency, forward ? -s.amount : s.amount);
      }
      if (entries.length === 0) continue;
      entries.sort((x, y) => y.date - x.date);
      result.push({ userAId: a, userBId: b, entries, netByCurrency: net });
    }
  }
  return result;
}

/** Notification text from one recipient's point of view. */
export function describeExpenseForUser(input: {
  actorName: string;
  description: string;
  currency: string;
  total: number;
  userId: string;
  payers: Array<{ userId: string; amount: number }>;
  splits: Array<{ userId: string; amount: number }>;
  nameById: Record<string, string>;
  format: (amount: number, currency: string) => string;
}): string {
  const { userId, format, currency } = input;
  const share = input.splits.find((s) => s.userId === userId)?.amount ?? 0;
  const paid = input.payers.find((p) => p.userId === userId)?.amount ?? 0;
  const head = `${input.actorName} added ${input.description} (${format(input.total, currency)})`;
  const splitNote = `split between ${input.splits.length} ${input.splits.length === 1 ? "person" : "people"}`;
  if (share <= 0 && paid <= 0) {
    return `${head}. You are not part of this expense.`;
  }
  const parts: string[] = [];
  if (share > 0) parts.push(`your share is ${format(share, currency)}`);
  if (paid > 0) parts.push(`you paid ${format(paid, currency)}`);
  const net = roundMoney(paid - share);
  if (net > 0.009) parts.push(`you get back ${format(net, currency)}`);
  else if (net < -0.009) parts.push(`you owe ${format(-net, currency)}`);
  else if (share > 0) parts.push("you're even");
  const payerNames = input.payers
    .filter((p) => p.userId !== userId)
    .map((p) => input.nameById[p.userId] ?? "someone");
  const paidBy =
    paid <= 0 && payerNames.length ? `, paid by ${payerNames.join(", ")}` : "";
  return `${head}, ${splitNote}${paidBy}. You're in it: ${parts.join(", ")}.`;
}
