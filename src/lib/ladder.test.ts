import { describe, expect, it } from "vitest";
import { distanceFromHealth, nextAction, LADDER } from "./ladder";

describe("ladder", () => {
  it("maps health to distance", () => {
    expect(distanceFromHealth(100)).toBe(30);
    expect(distanceFromHealth(50)).toBe(15);
    expect(distanceFromHealth(5)).toBe(1.5);
  });
  it("picks the deepest rung crossed", () => {
    expect(nextAction(25).label).toBe("Watch");
    expect(nextAction(20).label).toBe("Warn");
    expect(nextAction(14.9).label).toBe("Trim 10%");
    expect(nextAction(9).label).toBe("Hedge");
    expect(nextAction(1.5).label).toBe("Flatten");
  });
  it("thresholds match the contract defaults and ladder order", () => {
    expect(LADDER.map((r) => r.bps)).toEqual([2000, 1500, 1000, 500]);
  });
});
