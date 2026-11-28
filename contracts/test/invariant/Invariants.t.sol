// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Base} from "../utils/Base.sol";
import {console2} from "forge-std/console2.sol";
import {Handler} from "./Handler.sol";
import {Slicer} from "../../src/Slicer.sol";
import {RiskScore} from "../../src/RiskScore.sol";
import {Rule, Rigidity, Act} from "../../src/interfaces/IVexlon.sol";

/// Runs = 2000 (foundry.toml [invariant]). If one fails, fix the design, never the test.
contract InvariantsTest is Base {
    Handler internal h;
    address[] internal actors;

    function setUp() public override {
        super.setUp();
        actors.push(makeAddr("a1"));
        actors.push(makeAddr("a2"));
        actors.push(makeAddr("a3"));
        for (uint256 i; i < actors.length; ++i) {
            address a = actors[i];
            _onboard(a, BTC, 14_000e6 + i * 2_000e6, int256(1e8) * (i == 1 ? int256(-1) : int256(1)), 1e6);
            vm.prank(a);
            core.openPosition(ETH, i == 2 ? int256(-2e8) : int256(2e8));
            // hedge window: free margin exists above ~7.5% distance on the simulated core,
            // so the hedge threshold sits at 15% with trim at 18% and alert at 20%
            Rule memory r = _hedgeRule(BTC, SOL);
            r.hedgeRatioBps = 7000;
            r.trimBps = 1800;
            r.hedgeBps = 1500;
            _setArm(a, BTC, r, i == 0 ? Rigidity.LOOSE : Rigidity.LOCKED);
            Rule memory r2 = _hedgeRule(ETH, SOL);
            r2.trimBps = 1800;
            r2.hedgeBps = 1500;
            _setArm(a, ETH, r2, Rigidity.LOCKED);
        }
        h = new Handler(core, usdc, rules, slicer, sink, fees, risk, keeper, actors);
        core.setOperator(address(h));
        targetContract(address(h));
    }

    /// 1. sum(cuts) <= rule notional
    function invariant_01_cutsWithinRuleNotional() public view {
        assertFalse(h.cutOverCap());
        for (uint256 i; i < actors.length; ++i) {
            for (uint32 a; a < 2; ++a) {
                Slicer.Track memory t = slicer.trackOf(actors[i], a);
                if (t.ruleVersion != rules.versionOf(actors[i], a)) continue;
                assertLe(t.cutNotional, rules.ruleOf(actors[i], a).notionalCap);
            }
        }
    }

    /// 2. steps today <= daily limit
    function invariant_02_dailySteps() public view {
        assertFalse(h.dailyOver());
    }

    /// 3. fee balance >= 0 and the escrow is fully backed
    function invariant_03_feeBalance() public view {
        uint256 sum;
        for (uint256 i; i < actors.length; ++i) sum += fees.balanceOf(actors[i]);
        assertEq(sum, fees.totalBalance());
        assertEq(usdc.balanceOf(address(fees)), fees.totalBalance());
    }

    /// 4. flatten callable in any state
    function invariant_04_flattenAlwaysWorks() public view {
        assertFalse(h.flattenReverted());
    }

    /// 5. OrderSink only callable by Slicer
    function invariant_05_onlySlicerReachesSink() public view {
        assertFalse(h.sinkBypassed());
        assertEq(sink.slicer(), address(slicer));
    }

    /// 6. contracts never hold margin
    function invariant_06_noMarginHeld() public view {
        address[8] memory cs = [
            address(slicer), address(sink), address(health), address(rules),
            address(perms), address(risk), address(markets), address(fees)
        ];
        for (uint256 i; i < cs.length; ++i) {
            assertEq(core.collateral(cs[i]), 0);
            assertEq(core.sziOf(cs[i], BTC), 0);
            assertEq(core.sziOf(cs[i], ETH), 0);
            assertEq(core.sziOf(cs[i], SOL), 0);
            if (cs[i] != address(fees)) assertEq(usdc.balanceOf(cs[i]), 0);
        }
    }

    /// 7. every active hedge has an auto-unhedge installed
    function invariant_07_hedgeHasAutoUnhedge() public view {
        for (uint256 i; i < actors.length; ++i) {
            for (uint32 a; a < 2; ++a) {
                Slicer.Track memory t = slicer.trackOf(actors[i], a);
                if (t.hedgeSzi == 0) continue;
                assertGt(t.unhedgeDeadline, 0);
                assertGt(t.unhedgeRecoverBps, 0);
                assertGt(t.hedgeAsset, 0);
            }
        }
    }

    /// 8. hedge ratio <= 70%
    function invariant_08_hedgeRatio() public view {
        assertFalse(h.hedgeOverRatio());
        for (uint256 i; i < actors.length; ++i) {
            for (uint32 a; a < 2; ++a) {
                assertLe(slicer.trackOf(actors[i], a).hedgeRatioBps, 7000);
                assertLe(rules.ruleOf(actors[i], a).hedgeRatioBps, 7000);
            }
        }
    }

    /// 9. auto-unhedge callable in any state unless already unhedged
    function invariant_09_unhedgeAlwaysCallable() public view {
        assertFalse(h.unhedgeReverted());
    }

    /// 10. the portfolio ranking never points at a closed position
    function invariant_10_rankingSkipsClosed() public view {
        for (uint256 i; i < actors.length; ++i) {
            RiskScore.PositionRisk[] memory ps = risk.ranked(actors[i]);
            for (uint256 j; j < ps.length; ++j) {
                assertTrue(ps[j].szi != 0);
                if (j > 0) assertGe(ps[j - 1].riskBps, ps[j].riskBps);
            }
        }
    }

    /// Reachability: the handler really executes trims, hedges and unhedges, so the hedge
    /// invariants are exercised and not passing vacuously.
    function test_handlerReachesEveryAction() public {
        uint256 seed = 42;
        for (uint256 i; i < 3000; ++i) {
            seed = uint256(keccak256(abi.encode(seed, i)));
            uint256 k = seed % 10;
            if (k == 0) h.movePrice(seed >> 8, -int256((seed >> 16) % 300));
            else if (k == 1) h.movePrice(seed >> 8, int256((seed >> 16) % 300));
            else if (k == 2) h.passTime(61 + (seed >> 8) % 600);
            else if (k <= 5) h.keeperAct(seed >> 8, seed >> 16, seed >> 24);
            else if (k == 6) h.keeperUnhedge(seed >> 8, seed >> 16);
            else if (k == 7) h.userUnhedge(seed >> 8, seed >> 16);
            else if (k == 8) h.userFees(seed >> 8, 1e6, true);
            else h.crashInto(seed >> 8, seed >> 16);
        }
        console2.log("trims / hedges / unhedges", h.okTrims(), h.okHedges(), h.okUnhedges());
        assertGt(h.okTrims(), 0, "trims reached");
        assertGt(h.okHedges(), 10, "hedges reached");
        assertGt(h.okUnhedges(), 5, "user unhedges reached");
        assertFalse(h.unhedgeReverted());
        assertFalse(h.hedgeOverRatio());
    }

    /// Stale data never led to an executed automated action.
    function invariant_11_staleNeverExecuted() public view {
        assertFalse(h.staleExecuted());
    }
}
