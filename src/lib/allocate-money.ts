/** Allocate whole cents proportionally, with deterministic largest remainders. */
export function allocateMoney(total: number, weights: number[]): number[] {
  const cents = Math.round(total * 100);
  if (!Number.isSafeInteger(cents) || cents <= 0) throw new Error("Amount must be at least 0.01 and within the supported range");
  const max = Math.max(...weights);
  if (!Number.isFinite(max) || max <= 0 || weights.some((weight) => !Number.isFinite(weight) || weight < 0)) {
    throw new Error("Allocation weights must be non-negative and have a positive total");
  }
  const scaled = weights.map((weight) => weight / max);
  const sum = scaled.reduce((a, b) => a + b, 0);
  const allocations = scaled.map((weight, index) => {
    const exact = cents * (weight / sum);
    const whole = Math.floor(exact);
    return { index, whole, remainder: exact - whole };
  });
  const remaining = cents - allocations.reduce((sum, entry) => sum + entry.whole, 0);
  const ranked = [...allocations].sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (let i = 0; i < remaining; i++) ranked[i].whole++;
  return allocations.map((entry) => entry.whole / 100);
}

/** Allocate each participant's share to payers, preserving both margins. */
export function allocateExpenseDebts(expense: {
  payers: Array<{ userId: string; amount: number }>;
  splits: Array<{ userId: string; amount: number }>;
}): Array<{ fromUserId: string; toUserId: string; amount: number }> {
  const payerCents = expense.payers.map((payer) => Math.round(payer.amount * 100));
  const splitCents = expense.splits.map((split) => Math.round(split.amount * 100));
  const paid = payerCents.reduce((a, b) => a + b, 0);
  const owed = splitCents.reduce((a, b) => a + b, 0);
  if (paid !== owed || [...payerCents, ...splitCents].some((value) => !Number.isSafeInteger(value) || value < 0)) {
    // Legacy unbalanced records cannot be represented exactly as pairwise debts.
    const total = expense.payers.reduce((sum, payer) => sum + payer.amount, 0);
    if (total <= 0) return [];
    return expense.splits.flatMap((split) => expense.payers.map((payer) => ({
      fromUserId: split.userId, toUserId: payer.userId,
      amount: Math.round((split.amount * payer.amount / total + Number.EPSILON) * 100) / 100,
    })));
  }
  const remaining = [...payerCents];
  const result: Array<{ fromUserId: string; toUserId: string; amount: number }> = [];
  expense.splits.forEach((split, index) => {
    if (splitCents[index] === 0) return;
    const amounts = allocateMoney(splitCents[index] / 100, remaining);
    amounts.forEach((amount, payerIndex) => {
      remaining[payerIndex] -= Math.round(amount * 100);
      result.push({ fromUserId: split.userId, toUserId: expense.payers[payerIndex].userId, amount });
    });
  });
  return result;
}
