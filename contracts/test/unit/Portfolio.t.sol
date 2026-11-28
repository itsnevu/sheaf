// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Base} from "../utils/Base.sol";
import {RiskScore} from "../../src/RiskScore.sol";
import {Rule, Rigidity} from "../../src/interfaces/IVexlon.sol";

/// Portfolio score and weakest-first ranking on 10 sample portfolios, checked against an
/// independent computation from per-position risk (itself checked in RiskScore.t.sol).
contract PortfolioTest is Base {
    struct Leg {
        uint32 asset;
        int256 szi;
    }

    function _portfolio(uint256 k) internal pure returns (uint256 margin, Leg[] memory legs) {
        if (k == 0) { legs = new Leg[](1); legs[0] = Leg(BTC, 1e8); return (10_000e6, legs); }
        if (k == 1) { legs = new Leg[](2); legs[0] = Leg(BTC, 1e8); legs[1] = Leg(ETH, -10e8); return (14_000e6, legs); }
        if (k == 2) { legs = new Leg[](3); legs[0] = Leg(BTC, 1e8); legs[1] = Leg(ETH, -10e8); legs[2] = Leg(SOL, 200e8); return (14_000e6, legs); }
        if (k == 3) { legs = new Leg[](2); legs[0] = Leg(SOL, 300e8); legs[1] = Leg(HYPE, -500e8); return (8_000e6, legs); }
        if (k == 4) { legs = new Leg[](4); legs[0] = Leg(BTC, 2e7); legs[1] = Leg(ETH, 2e8); legs[2] = Leg(SOL, 40e8); legs[3] = Leg(HYPE, 100e8); return (3_000e6, legs); }
        if (k == 5) { legs = new Leg[](2); legs[0] = Leg(BTC, -1e8); legs[1] = Leg(ETH, -10e8); return (20_000e6, legs); }
        if (k == 6) { legs = new Leg[](2); legs[0] = Leg(BTC, 1e8); legs[1] = Leg(ETH, 0); return (9_000e6, legs); } // one closed
        if (k == 7) { legs = new Leg[](3); legs[0] = Leg(ETH, 20e8); legs[1] = Leg(SOL, -100e8); legs[2] = Leg(HYPE, 200e8); return (12_000e6, legs); }
        if (k == 8) { legs = new Leg[](1); legs[0] = Leg(HYPE, 1_000e8); return (100_000e6, legs); } // no liq risk
        legs = new Leg[](3); legs[0] = Leg(BTC, 5e7); legs[1] = Leg(ETH, 5e8); legs[2] = Leg(SOL, 100e8); return (5_000e6, legs);
    }

    function test_tenPortfolios() public {
        for (uint256 k; k < 10; ++k) {
            address who = address(uint160(0x5000 + k));
            (uint256 margin, Leg[] memory legs) = _portfolio(k);
            vm.startPrank(who);
            core.faucetMargin(margin);
            for (uint256 i; i < legs.length; ++i) {
                if (legs[i].szi != 0) core.openPosition(legs[i].asset, legs[i].szi);
                Rule memory r = rules.defaultRule(legs[i].asset);
                rules.setRule(legs[i].asset, r, Rigidity.LOCKED);
            }
            vm.stopPrank();

            // independent expectation
            uint256 w;
            uint256 g;
            int256 net;
            uint256 open;
            for (uint256 i; i < legs.length; ++i) {
                RiskScore.PositionRisk memory p = risk.positionRisk(who, legs[i].asset);
                if (p.szi == 0) continue;
                open++;
                w += p.notional * p.riskBps;
                g += p.notional;
                net += p.szi > 0 ? int256(p.notional) : -int256(p.notional);
            }
            (uint256 score, int256 netExp, uint256 gross, uint256 count) = risk.portfolio(who);
            assertEq(count, open, "open count");
            assertEq(gross, g, "gross");
            assertEq(netExp, net, "net");
            assertEq(score, g == 0 ? 0 : w / g, "score");

            RiskScore.PositionRisk[] memory ranked = risk.ranked(who);
            assertEq(ranked.length, open);
            for (uint256 i; i < ranked.length; ++i) {
                assertTrue(ranked[i].szi != 0, "closed never ranked");
                if (i > 0) {
                    bool ordered = ranked[i - 1].riskBps > ranked[i].riskBps
                        || (ranked[i - 1].riskBps == ranked[i].riskBps && ranked[i - 1].notional >= ranked[i].notional);
                    assertTrue(ordered, "weakest first");
                }
            }
        }
    }

    /// Portfolio trim hits the top-ranked position.
    function test_portfolioTrimTargetsWeakest() public {
        vm.startPrank(user);
        core.faucetMargin(14_000e6);
        core.openPosition(BTC, 1e8);
        core.openPosition(ETH, -10e8);
        core.openPosition(SOL, 200e8);
        vm.stopPrank();
        _onboard(user, BTC, 0, 0, 5e6);
        Rule memory rb = _rule(BTC);
        Rule memory re = _rule(ETH);
        Rule memory rs = _rule(SOL);
        rb.trimBps = 1900;
        re.trimBps = 1900;
        rs.trimBps = 1900;
        _setArm(user, BTC, rb, Rigidity.LOCKED);
        _setArm(user, ETH, re, Rigidity.LOCKED);
        _setArm(user, SOL, rs, Rigidity.LOCKED);
        core.setMark(SOL, 135e8); // SOL becomes the weakest
        RiskScore.PositionRisk[] memory ranked = risk.ranked(user);
        uint32 top = ranked[0].asset;
        int256 before = core.sziOf(user, top);
        vm.prank(keeper);
        (bool ok, uint32 hit) = slicer.portfolioTrim(user);
        assertTrue(ok);
        assertEq(hit, top);
        assertLt(_abs(core.sziOf(user, top)), _abs(before));
    }

    function _abs(int256 x) internal pure returns (uint256) {
        return x >= 0 ? uint256(x) : uint256(-x);
    }
}
