// The action ladder with the contracts' default thresholds (Rules.defaultRule plus the
// hedge rung). Distances are bps of mark between price and liquidation price.

export const LADDER = [
  { key: "warn", label: "Warn", bps: 2000, text: "An on-chain alert fires. Nothing is sold. You get time to act yourself." },
  { key: "trim", label: "Trim", bps: 1500, text: "One reduce-only slice of 10% of the position, then a pause. Repeats only while the distance stays inside the threshold plus its tolerance band." },
  { key: "hedge", label: "Hedge", bps: 1000, text: "A partial opposite position on another market, capped at 70% of the main leg. Its own exit is installed in the same step and closes the hedge when risk passes, when you disarm, or at a deadline." },
  { key: "flatten", label: "Flatten", bps: 500, text: "The position closes in linear slices until it is gone. You can also flatten yourself at any time, in any state." },
] as const;

export const HORIZON_PCT = 30; // RiskScore.HORIZON: 30% distance counts as zero risk

/// Demo mapping: health 100 = 30% from liquidation, health 0 = at liquidation.
export function distanceFromHealth(health: number): number {
  return (HORIZON_PCT * Math.max(0, Math.min(100, health))) / 100;
}

export function nextAction(distancePct: number): { label: string; detail: string } {
  const bps = Math.round(distancePct * 100);
  let hit: (typeof LADDER)[number] | null = null;
  for (const rung of LADDER) if (bps <= rung.bps) hit = rung;
  if (!hit) return { label: "Watch", detail: "Outside every threshold. Nothing happens." };
  if (hit.key === "warn") return { label: "Warn", detail: "Alert fires. No order is sent." };
  if (hit.key === "trim") return { label: "Trim 10%", detail: "One reduce-only slice, then a pause." };
  if (hit.key === "hedge") return { label: "Hedge", detail: "Partial opposite leg, auto-unhedge attached." };
  return { label: "Flatten", detail: "Staged close until the position is gone." };
}
