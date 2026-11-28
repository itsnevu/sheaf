// Pre-arm hedge preview. Mirrors Slicer._hedge: hedge notional = main notional * ratio,
// margin needed = hedge notional / max leverage of the hedge market (+1 micro-USDC rounding).

export type HedgePreview = {
  hedgeNotional: bigint;
  netAfter: bigint; // signed USDC 1e6: main leg minus the hedge leg
  marginNeeded: bigint;
  freeMargin: bigint;
  marginOk: boolean;
  fundingPerDay: bigint | null; // USDC 1e6, positive = the hedge leg pays
};

export function hedgePreview(p: {
  szi: bigint;
  notional: bigint;
  freeMargin: bigint;
  ratioBps: number;
  hedgeMaxLeverage: number;
  fundingHourly?: number;
}): HedgePreview {
  const hedgeNotional = (p.notional * BigInt(p.ratioBps)) / 10000n;
  const signedMain = p.szi >= 0n ? p.notional : -p.notional;
  const netAfter = p.szi >= 0n ? signedMain - hedgeNotional : signedMain + hedgeNotional;
  const lev = BigInt(Math.max(1, p.hedgeMaxLeverage));
  const marginNeeded = p.hedgeMaxLeverage > 0 ? hedgeNotional / lev + 1n : hedgeNotional;
  // The hedge leg is short when the main leg is long. Longs pay positive funding, so a short
  // hedge pays when funding is negative.
  let fundingPerDay: bigint | null = null;
  if (p.fundingHourly !== undefined && Number.isFinite(p.fundingHourly)) {
    const hedgeIsLong = p.szi < 0n;
    const perDay = Number(hedgeNotional) * p.fundingHourly * 24;
    fundingPerDay = BigInt(Math.round(hedgeIsLong ? perDay : -perDay));
  }
  return { hedgeNotional, netAfter, marginNeeded, freeMargin: p.freeMargin, marginOk: p.freeMargin >= marginNeeded, fundingPerDay };
}
