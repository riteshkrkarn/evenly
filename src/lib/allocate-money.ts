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
