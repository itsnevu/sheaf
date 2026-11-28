// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Base} from "../utils/Base.sol";
import {RiskScore} from "../../src/RiskScore.sol";

/// Risk of a single position, checked against an independent closed form on 10 samples and
/// against hand-computed values.
contract RiskScoreTest is Base {
    struct Sample {
        uint32 asset;
        uint256 margin;
        int256 szi;
    }

    function _samples() internal pure returns (Sample[10] memory s) {
        s[0] = Sample(BTC, 10_000e6, 1e8);
        s[1] = Sample(BTC, 30_000e6, -1e8);
        s[2] = Sample(ETH, 3_000e6, 10e8);
        s[3] = Sample(ETH, 50_000e6, -5e8);
        s[4] = Sample(SOL, 1_000e6, 100e8);
        s[5] = Sample(SOL, 2_000e6, -50e8);
        s[6] = Sample(HYPE, 500e6, 100e8);
        s[7] = Sample(HYPE, 10_000e6, -100e8);
        s[8] = Sample(BTC, 2_000e6, 5e7);
        s[9] = Sample(ETH, 100_000e6, 1e8); // no liquidation price
    }

    function _expectedLiq(uint256 margin, int256 szi, uint256 mark) internal pure returns (uint256) {
        uint256 a = szi >= 0 ? uint256(szi) : uint256(-szi);
        int256 sm = int256(a * mark / 1e10);
        if (szi > 0) {
            int256 num = sm - int256(margin);
            if (num <= 0) return 0;
            return uint256(num) * 1e14 / (a * 9750);
        }
        return uint256(int256(margin) + sm) * 1e14 / (a * 10250);
    }

    function test_tenSamples() public {
        Sample[10] memory s = _samples();
        for (uint256 i; i < 10; ++i) {
            address who = address(uint160(0x1000 + i));
            _onboard(who, s[i].asset, s[i].margin, s[i].szi, 0);
            uint256 mark = core.mark(s[i].asset);
            uint256 liq = _expectedLiq(s[i].margin, s[i].szi, mark);
            uint256 dist;
            if (liq == 0) dist = 10000;
            else if (s[i].szi > 0) dist = liq >= mark ? 0 : (mark - liq) * 10000 / mark;
            else dist = liq <= mark ? 0 : ((liq - mark) * 10000 / mark > 10000 ? 10000 : (liq - mark) * 10000 / mark);
            uint256 rk = dist >= 3000 ? 0 : (3000 - dist) * 10000 / 3000;
            RiskScore.PositionRisk memory p = risk.positionRisk(who, s[i].asset);
            assertEq(p.liqPx, liq, "liq");
            assertEq(p.distanceBps, dist, "distance");
            assertEq(p.riskBps, rk, "risk");
        }
    }

    function test_handComputedBtcLong() public {
        // 1 BTC long at 60,000 with 10,000 margin, mmr 2.5%:
        // liq = 50,000 / 0.975 = 51,282.05 ; distance 1452 bps ; risk 5160 ; free margin 4,000
        _onboard(user, BTC, 10_000e6, 1e8, 0);
        RiskScore.PositionRisk memory p = risk.positionRisk(user, BTC);
        assertEq(p.liqPx, 5_128_205_128_205);
        assertEq(p.distanceBps, 1452);
        assertEq(p.riskBps, 5160);
        assertEq(p.notional, 60_000e6);
        assertEq(p.freeMargin, 4_000e6);
    }

    function test_edges() public view {
        assertEq(risk.distanceBps(0, 1, 1), 10000);
        assertEq(risk.distanceBps(1, 100, 0), 10000);
        assertEq(risk.distanceBps(1, 100, 100), 0);
        assertEq(risk.distanceBps(-1, 100, 90), 0);
        assertEq(risk.distanceBps(-1, 100, 500), 10000);
        assertEq(risk.riskOf(0), 10000);
        assertEq(risk.riskOf(3000), 0);
    }
}
