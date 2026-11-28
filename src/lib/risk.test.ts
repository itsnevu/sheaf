import { describe, expect, it } from "vitest";
import { distanceBps, riskOf, notionalOf, marginWarning, isFresh, healthLabel } from "./risk";

describe("risk mirrors RiskScore.sol", () => {
  it("hand-computed BTC long", () => {
    // same numbers as contracts/test/unit/RiskScore.t.sol
    const d = distanceBps(100000000n, 6_000_000_000_000n, 5_128_205_128_205n);
    expect(d).toBe(1452n);
    expect(riskOf(d)).toBe(5160n);
    expect(notionalOf(100000000n, 6_000_000_000_000n)).toBe(60_000_000_000n);
  });
  it("edges", () => {
    expect(distanceBps(0n, 1n, 1n)).toBe(10000n);
    expect(distanceBps(1n, 100n, 100n)).toBe(0n);
    expect(distanceBps(-1n, 100n, 90n)).toBe(0n);
    expect(distanceBps(-1n, 100n, 500n)).toBe(10000n);
    expect(riskOf(3000n)).toBe(0n);
    expect(riskOf(0n)).toBe(10000n);
  });
  it("margin warning", () => {
    expect(marginWarning(0n, 100n, 5000n, 1500).level).toBe("critical");
    expect(marginWarning(100n, 1000n, 5000n, 1500).level).toBe("thin");
    expect(marginWarning(500n, 1000n, 1400n, 1500).level).toBe("critical");
    expect(marginWarning(500n, 1000n, 5000n, 1500).level).toBe("ok");
  });
  it("freshness and labels", () => {
    expect(isFresh(100n, 103)).toBe(true);
    expect(isFresh(100n, 104)).toBe(false);
    expect(healthLabel(0n)).toBe("Calm");
    expect(healthLabel(8000n)).toBe("Critical");
  });
});
