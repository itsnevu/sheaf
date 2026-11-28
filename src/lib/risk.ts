// Mirrors RiskScore.sol so the UI shows exactly what the contracts will compute.

export const HORIZON_BPS = 3000n;
export const MAX_AGE_S = 3;

export function distanceBps(szi: bigint, mark: bigint, liq: bigint): bigint {
  if (szi === 0n || liq === 0n || mark === 0n) return 10000n;
  if (szi > 0n) return liq >= mark ? 0n : ((mark - liq) * 10000n) / mark;
  if (liq <= mark) return 0n;
  const d = ((liq - mark) * 10000n) / mark;
  return d > 10000n ? 10000n : d;
}

export function riskOf(dist: bigint): bigint {
  return dist >= HORIZON_BPS ? 0n : ((HORIZON_BPS - dist) * 10000n) / HORIZON_BPS;
}

export function notionalOf(szi: bigint, px: bigint): bigint {
  return ((szi < 0n ? -szi : szi) * px) / 10n ** 10n;
}

export type MarginWarning = { level: "ok" | "thin" | "critical"; text: string };

/// Conservative: warn when free margin is below a quarter of margin in use, critical when the
/// position is already inside its trim threshold or free margin is gone.
export function marginWarning(freeMargin: bigint, marginUsed: bigint, dist: bigint, trimBps: number): MarginWarning {
  if (freeMargin === 0n || dist <= BigInt(trimBps)) {
    return { level: "critical", text: "Remaining margin is not enough to absorb a further price move. Consider flattening or adding margin." };
  }
  if (freeMargin * 4n < marginUsed) {
    return { level: "thin", text: "Remaining margin is thin: less than 25% of margin in use." };
  }
  return { level: "ok", text: "Remaining margin is sufficient." };
}

export function isFresh(updatedAt: bigint, nowS: number): boolean {
  const age = nowS - Number(updatedAt);
  return age >= 0 && age <= MAX_AGE_S;
}

export function healthLabel(riskBps: bigint): string {
  if (riskBps === 0n) return "Calm";
  if (riskBps < 3000n) return "Watch";
  if (riskBps < 7000n) return "Stressed";
  return "Critical";
}
