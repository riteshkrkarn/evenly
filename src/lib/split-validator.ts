import { roundMoney } from "./utils";
import { allocateMoney } from "./allocate-money";

export type SplitMode = "EQUAL" | "EXACT" | "PERCENTAGE" | "SHARES";

export type SplitInput = {
  userId: string;
  amount?: number;
  percent?: number;
  shares?: number;
};

export type PayerInput = {
  userId: string;
  amount: number;
};

export type ComputedSplit = {
  userId: string;
  amount: number;
  percent?: number;
  shares?: number;
};

export function computeSplits(
  total: number,
  mode: SplitMode,
  participants: SplitInput[]
): ComputedSplit[] {
  if (participants.length === 0) {
    throw new Error("At least one participant is required");
  }
  if (!Number.isFinite(total) || total <= 0) {
    throw new Error("Amount must be greater than zero");
  }

  if (mode === "EQUAL") {
    const amounts = allocateMoney(total, participants.map(() => 1));
    return participants.map((p, index) => ({
      userId: p.userId,
      amount: amounts[index],
    }));
  }

  if (mode === "EXACT") {
    const splits = participants.map((p) => {
      if (p.amount == null || !Number.isFinite(p.amount) || p.amount < 0) {
        throw new Error("Exact split requires non-negative amounts");
      }
      return { userId: p.userId, amount: roundMoney(p.amount) };
    });
    const sum = roundMoney(splits.reduce((a, s) => a + s.amount, 0));
    if (Math.round(sum * 100) !== Math.round(total * 100)) {
      throw new Error(
        `The shares add up to ${sum}, but the expense total is ${total}. They need to match.`
      );
    }
    return splits;
  }

  if (mode === "PERCENTAGE") {
    if (participants.some((p) => p.percent == null || !Number.isFinite(p.percent) || p.percent < 0 || p.percent > 100)) {
      throw new Error("Each percentage must be between 0 and 100");
    }
    const percentSum = participants.reduce((a, p) => a + (p.percent ?? 0), 0);
    if (Math.abs(percentSum - 100) > 0.01) {
      throw new Error(
        `Percentages add up to ${roundMoney(percentSum)}%. They need to total 100%.`
      );
    }
    const amounts = allocateMoney(total, participants.map((p) => p.percent ?? 0));
    return participants.map((p, index) => ({
      userId: p.userId,
      amount: amounts[index],
      percent: p.percent,
    }));
  }

  // SHARES
  if (participants.some((p) => p.shares == null || !Number.isFinite(p.shares) || p.shares < 0)) {
    throw new Error("Shares must be non-negative numbers");
  }
  const shareTotal = participants.reduce((a, p) => a + (p.shares ?? 0), 0);
  if (shareTotal <= 0) {
    throw new Error("Shares must be greater than zero");
  }
  const amounts = allocateMoney(total, participants.map((p) => p.shares ?? 0));
  return participants.map((p, index) => ({
    userId: p.userId,
    amount: amounts[index],
    shares: p.shares,
  }));
}

export function validatePayers(total: number, payers: PayerInput[]) {
  if (payers.length === 0) throw new Error("At least one payer is required");
  const sum = roundMoney(payers.reduce((a, p) => a + p.amount, 0));
  if (Math.round(sum * 100) !== Math.round(total * 100)) {
    throw new Error(
      `Amounts paid add up to ${sum}, but the expense total is ${total}. They need to match.`
    );
  }
}
