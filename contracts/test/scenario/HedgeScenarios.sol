// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Base} from "../utils/Base.sol";
import {Slicer} from "../../src/Slicer.sol";
import {Rules} from "../../src/Rules.sol";
import {Rule, Rigidity, Act} from "../../src/interfaces/IVexlon.sol";

/// Hedge and auto-unhedge scenarios. Run locally (HedgeLocalTest) and on a fork of HyperEVM testnet
/// testnet (HedgeForkTest in test/fork).
abstract contract HedgeScenarios is Base {
    /// 1 BTC long at 60k with 10k margin (liq ~51,282). Hedge leg: SOL short.
    function _armHedged(address who, Rigidity rig) internal {
        _onboard(who, BTC, 10_000e6, 1e8, 5e6);
        Rule memory r = _hedgeRule(BTC, SOL);
        _setArm(who, BTC, r, rig);
    }

    function _intoHedgeZone() internal {
        core.setMark(BTC, 56_500e8); // distance ~9.2%, inside hedge threshold 10%
    }

    function test_hedge_opensWithAutoUnhedgeInstalled() public {
        _armHedged(user, Rigidity.LOCKED);
        _intoHedgeZone();
        vm.prank(keeper);
        assertTrue(slicer.hedge(user, BTC));
        Slicer.Track memory t = slicer.trackOf(user, BTC);
        assertLt(core.sziOf(user, SOL), 0, "short SOL against a long BTC");
        assertEq(t.hedgeSzi, int128(core.sziOf(user, SOL)));
        assertEq(t.unhedgeDeadline, _now() + 4 hours);
        assertEq(t.unhedgeRecoverBps, 1000 + 200);
        assertEq(t.hedgeAsset, SOL);
    }

    /// An own position on the hedge market would be cut by the hedge's opposite order.
    function test_hedge_refusedWhenHedgeMarketHasOwnPosition() public {
        _armHedged(user, Rigidity.LOCKED);
        vm.prank(user);
        core.openPosition(SOL, 10e8); // the user's own SOL long
        _intoHedgeZone();
        vm.prank(keeper);
        vm.expectRevert(Slicer.HedgeAssetInUse.selector);
        slicer.hedge(user, BTC);
        assertEq(core.sziOf(user, SOL), 10e8, "own SOL long untouched");
    }

    /// A hedge slice that only partly survived must not make the unhedge close more than the
    /// hedge-side position that is really there.
    function test_unhedge_closesNoMoreThanWhatIsOpen() public {
        _armHedged(user, Rigidity.LOCKED);
        _intoHedgeZone();
        vm.prank(keeper);
        slicer.hedge(user, BTC);
        int256 h = core.sziOf(user, SOL);
        assertLt(h, 0);
        vm.prank(user);
        core.openPosition(SOL, -h / 2); // half the short is gone outside Vexlon
        vm.prank(user);
        slicer.unhedge(user, BTC);
        assertEq(core.sziOf(user, SOL), 0, "closed what was open, did not flip to long");
        assertEq(slicer.trackOf(user, BTC).hedgeSzi, 0, "hedge leg cleared");
    }

    function test_hedge_ratioCappedAtRule() public {
        _onboard(user, BTC, 10_000e6, 1e8, 5e6);
        Rule memory r = _hedgeRule(BTC, SOL);
        r.hedgeRatioBps = 2000;
        _setArm(user, BTC, r, Rigidity.LOCKED);
        _intoHedgeZone();
        uint256 slices;
        for (uint256 i; i < 20; ++i) {
            vm.prank(keeper);
            try slicer.hedge(user, BTC) returns (bool ok) {
                if (ok) slices++;
            } catch {
                break;
            }
            _skip(61);
        }
        assertEq(slices, 2, "20% ratio in 10% steps");
        uint256 mainN = risk.notionalOf(core.sziOf(user, BTC), core.mark(BTC));
        uint256 hedgeN = risk.notionalOf(core.sziOf(user, SOL), core.mark(SOL));
        assertLe(hedgeN, mainN * 2000 / 10000);
        vm.prank(keeper);
        vm.expectRevert(Slicer.HedgeFull.selector);
        slicer.hedge(user, BTC);
    }

    function test_hedge_ratioAbove70Rejected() public {
        _onboard(user, BTC, 10_000e6, 1e8, 5e6);
        Rule memory r = _hedgeRule(BTC, SOL);
        r.hedgeRatioBps = 7001;
        vm.prank(user);
        vm.expectRevert(abi.encodeWithSelector(Rules.InvalidRule.selector, "hedge ratio"));
        rules.setRule(BTC, r, Rigidity.LOCKED);
    }

    function test_hedge_blockedWithoutMargin() public {
        address thin = makeAddr("thin");
        _onboard(thin, BTC, 6_000e6, 1e8, 5e6); // 10x: little free margin
        _setArm(thin, BTC, _hedgeRule(BTC, SOL), Rigidity.LOCKED);
        core.setMark(BTC, 58_400e8);
        vm.prank(keeper);
        vm.expectRevert();
        slicer.hedge(thin, BTC);
        assertEq(core.sziOf(thin, SOL), 0, "no hedge leg without margin");
    }

    function test_unhedge_whenRiskPasses() public {
        _armHedged(user, Rigidity.LOCKED);
        _intoHedgeZone();
        vm.prank(keeper);
        slicer.hedge(user, BTC);
        _skip(61);
        vm.prank(keeper);
        vm.expectRevert(Slicer.UnhedgeNotDue.selector);
        slicer.unhedge(user, BTC);

        core.setMark(BTC, 62_000e8); // distance back above 12%
        assertTrue(slicer.unhedgeDue(user, BTC));
        for (uint256 i; i < 20 && slicer.trackOf(user, BTC).hedgeSzi != 0; ++i) {
            vm.prank(keeper);
            slicer.unhedge(user, BTC);
            _skip(61);
        }
        assertEq(slicer.trackOf(user, BTC).hedgeSzi, 0);
        assertEq(core.sziOf(user, SOL), 0, "hedge leg closed on the core");
        assertEq(slicer.trackOf(user, BTC).unhedgeDeadline, 0);
        assertEq(core.sziOf(user, BTC), 1e8, "main leg untouched");
    }

    function test_unhedge_whenRuleDisarmed() public {
        _armHedged(user, Rigidity.LOOSE);
        _intoHedgeZone();
        vm.prank(keeper);
        slicer.hedge(user, BTC);
        vm.prank(user);
        rules.disarm(BTC);
        assertTrue(slicer.unhedgeDue(user, BTC));
        _skip(61);
        vm.prank(keeper);
        assertTrue(slicer.unhedge(user, BTC));
    }

    function test_unhedge_atDeadlineEvenWithStaleData() public {
        _armHedged(user, Rigidity.LOCKED);
        _intoHedgeZone();
        vm.prank(keeper);
        slicer.hedge(user, BTC);
        _skip(4 hours);
        core.setStaleBy(100);
        for (uint256 i; i < 20 && slicer.trackOf(user, BTC).hedgeSzi != 0; ++i) {
            vm.prank(keeper);
            slicer.unhedge(user, BTC);
            _skip(61);
        }
        assertEq(core.sziOf(user, SOL), 0);
    }

    function test_unhedge_userAnyState() public {
        _armHedged(user, Rigidity.LOCKED);
        _intoHedgeZone();
        vm.prank(keeper);
        slicer.hedge(user, BTC);
        // drain fees, stale data, market disabled, still deep in risk
        uint256 bal = fees.balanceOf(user);
        vm.prank(user);
        fees.withdraw(bal);
        core.setStaleBy(1000);
        markets.disable(SOL);
        vm.prank(user);
        slicer.unhedge(user, BTC);
        assertEq(core.sziOf(user, SOL), 0);
        vm.prank(user);
        vm.expectRevert(Slicer.NoHedge.selector);
        slicer.unhedge(user, BTC);
    }

    function test_hedge_netExposureDrops() public {
        _armHedged(user, Rigidity.LOCKED);
        _intoHedgeZone();
        (, int256 netBefore,,) = risk.portfolio(user);
        vm.prank(keeper);
        slicer.hedge(user, BTC);
        Rule memory solRule = _rule(SOL);
        vm.prank(user);
        rules.setRule(SOL, solRule, Rigidity.LOCKED); // track SOL in the portfolio view
        (, int256 netAfter,,) = risk.portfolio(user);
        assertLt(netAfter, netBefore);
    }

    function test_hedge_fullLadder() public {
        _onboard(user, BTC, 10_000e6, 1e8, 5e6);
        Rule memory r = _hedgeRule(BTC, SOL);
        r.hedgeRatioBps = 2000;
        r.dailySteps = 96;
        r.notionalCap = 12_000e6; // trims run out, so the ladder must escalate
        _setArm(user, BTC, r, Rigidity.LOCKED);
        uint256 mark = 60_000e8;
        uint256 hedges;
        uint256 trims;
        for (uint256 i; i < 60 && core.sziOf(user, BTC) != 0; ++i) {
            mark = mark * 990 / 1000;
            core.setMark(BTC, mark);
            _skip(61);
            vm.startPrank(keeper);
            try slicer.trim(user, BTC) returns (bool ok) { if (ok) trims++; } catch {}
            _skip(61);
            try slicer.hedge(user, BTC) returns (bool ok) { if (ok) hedges++; } catch {}
            _skip(61);
            try slicer.autoFlatten(user, BTC) {} catch {}
            vm.stopPrank();
        }
        assertGt(trims, 0);
        assertGt(hedges, 0);
        assertEq(core.sziOf(user, BTC), 0, "main leg flattened");
        // main leg closed: the hedge is due and the keeper closes it
        assertTrue(slicer.unhedgeDue(user, BTC));
        for (uint256 i; i < 20 && slicer.trackOf(user, BTC).hedgeSzi != 0; ++i) {
            _skip(61);
            vm.prank(keeper);
            slicer.unhedge(user, BTC);
        }
        assertEq(core.sziOf(user, SOL), 0, "no orphan hedge leg");
    }
}

contract HedgeLocalTest is HedgeScenarios {

    /// A hedge leg that vanished (unfilled IOC, or closed outside Vexlon): a keeper unhedge
    /// sends no order, charges no fee and clears the tracked leg.
    function test_unhedge_noOrderNoFee() public {
        _armHedged(user, Rigidity.LOCKED);
        _intoHedgeZone();
        vm.prank(keeper);
        slicer.hedge(user, BTC);
        int256 h = core.sziOf(user, SOL);
        vm.prank(user);
        core.openPosition(SOL, -h); // the whole short is gone
        _skip(5 hours); // past the deadline
        uint256 feeBefore = fees.balanceOf(user);
        vm.prank(keeper);
        slicer.unhedge(user, BTC);
        assertEq(fees.balanceOf(user), feeBefore, "no order, no fee");
        assertEq(slicer.trackOf(user, BTC).hedgeSzi, 0, "leg cleared");
        assertEq(slicer.hedgeLegsOn(user, SOL), 0);
    }

    /// Slices that never filled do not use up the hedge cap.
    function test_hedge_unfilledSliceDoesNotUseCap() public {
        _armHedged(user, Rigidity.LOCKED);
        _intoHedgeZone();
        vm.prank(keeper);
        slicer.hedge(user, BTC);
        int256 h = core.sziOf(user, SOL);
        vm.prank(user);
        core.openPosition(SOL, -h);
        _skip(300);
        vm.prank(keeper);
        assertTrue(slicer.hedge(user, BTC));
        assertEq(slicer.trackOf(user, BTC).hedgeSzi, int128(core.sziOf(user, SOL)), "tracks what is open");
        assertEq(slicer.hedgeLegsOn(user, SOL), 1);
    }

    /// Automated actions never treat a hedge leg as a main position.
    function test_hedgeMarket_notActedOnAsMain() public {
        _armHedged(user, Rigidity.LOCKED);
        _intoHedgeZone();
        vm.prank(keeper);
        slicer.hedge(user, BTC);
        _setArm(user, SOL, _rule(SOL), Rigidity.LOCKED);
        vm.prank(keeper);
        vm.expectRevert(Slicer.HedgeAssetInUse.selector);
        slicer.trim(user, SOL);
        vm.prank(user);
        slicer.unhedge(user, BTC);
        assertEq(slicer.hedgeLegsOn(user, SOL), 0);
    }
}
