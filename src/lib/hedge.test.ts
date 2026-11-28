import { describe, expect, it } from "vitest";
import { hedgePreview } from "./hedge";

describe("hedge preview", () => {
  const base = { szi: 100000000n, notional: 60_000_000_000n, freeMargin: 2_000_000_000n, ratioBps: 5000, hedgeMaxLeverage: 20 };

  it("net exposure, margin and block", () => {
    const p = hedgePreview(base);
    expect(p.hedgeNotional).toBe(30_000_000_000n);
    expect(p.netAfter).toBe(30_000_000_000n);
    expect(p.marginNeeded).toBe(1_500_000_001n);
    expect(p.marginOk).toBe(true);
    expect(hedgePreview({ ...base, freeMargin: 1_000_000_000n }).marginOk).toBe(false);
  });

  it("funding sign: a short hedge pays when funding is negative", () => {
    expect(hedgePreview({ ...base, fundingHourly: 0.0001 }).fundingPerDay).toBe(-72_000_000n);
    expect(hedgePreview({ ...base, fundingHourly: -0.0001 }).fundingPerDay).toBe(72_000_000n);
    expect(hedgePreview(base).fundingPerDay).toBeNull();
  });

  it("short main leg hedges long", () => {
    const p = hedgePreview({ ...base, szi: -100000000n, fundingHourly: 0.0001 });
    expect(p.netAfter).toBe(-30_000_000_000n);
    expect(p.fundingPerDay).toBe(72_000_000n);
  });
});
