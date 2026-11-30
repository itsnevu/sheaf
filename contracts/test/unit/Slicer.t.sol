// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Base} from "../utils/Base.sol";
import {Slicer} from "../../src/Slicer.sol";
import {HealthSource} from "../../src/HealthSource.sol";
import {FeeEscrow} from "../../src/FeeEscrow.sol";
import {Rule, Rigidity, Act} from "../../src/interfaces/IVexlon.sol";

contract BrokenHealth {
    function position(address, uint32) external pure {
        revert("down");
    }
}

contract SlicerTest is Base {
    function setUp() public override {
        super.setUp();
        // 1 BTC long, 10k margin: distance 1452 bps, inside default trim 1500
        _onboard(user, BTC, 10_000e6, 1e8, 5e6);
        _setArm(user, BTC, _rule(BTC), Rigidity.LOCKED);
    }

    function test_trimOneSlice() public {
        vm.prank(keeper);
        assertTrue(slicer.trim(user, BTC));
        assertEq(_szi(user, BTC), 9e7);
        assertEq(slicer.trackOf(user, BTC).cutNotional, 6_000e6);
        assertEq(usdc.balanceOf(keeper), 100_000);
        assertEq(slicer.statsOf(user).trims, 1);
    }

    function test_notTriggered() public {
        core.setMark(BTC, 70_000e8);
        vm.prank(keeper);
        assertFalse(slicer.trim(user, BTC));
        assertEq(_szi(user, BTC), 1e8);
        assertEq(fees.balanceOf(user), 5e6);
    }

    function test_hysteresisBand() public {
        vm.prank(keeper);
        slicer.trim(user, BTC); // latches trim
        _skip(300);
        // distance now sits between threshold and threshold + band: still triggered
        uint256 d = _dist(user, BTC);
        assertGt(d, 1500);
        assertLt(d, 1700);
        vm.prank(keeper);
        assertTrue(slicer.trim(user, BTC));
    }

    function test_pacing() public {
        vm.prank(keeper);
        slicer.trim(user, BTC);
        vm.prank(keeper);
        vm.expectRevert();
        slicer.trim(user, BTC);
        _skip(300);
        vm.prank(keeper);
        slicer.trim(user, BTC);
        assertEq(_szi(user, BTC), 81e6);
    }

    function test_dailyLimit() public {
        address u2 = makeAddr("u2");
        _onboard(u2, BTC, 10_000e6, 1e8, 5e6);
        Rule memory r = _rule(BTC);
        r.dailySteps = 2;
        r.trimBps = 1900;
        _setArm(u2, BTC, r, Rigidity.LOCKED);
        vm.prank(keeper);
        slicer.trim(u2, BTC);
        _skip(300);
        vm.prank(keeper);
        slicer.trim(u2, BTC);
        _skip(300);
        vm.prank(keeper);
        vm.expectRevert(Slicer.DailyLimit.selector);
        slicer.trim(u2, BTC);
        _skip(1 days);
        core.setMark(BTC, 57_000e8);
        vm.prank(keeper);
        assertTrue(slicer.trim(u2, BTC));
    }

    function test_capStopsTrim() public {
        address u2 = makeAddr("u2");
        _onboard(u2, BTC, 10_000e6, 1e8, 5e6);
        Rule memory r = _rule(BTC);
        r.notionalCap = 8_000e6;
        _setArm(u2, BTC, r, Rigidity.LOCKED);
        vm.prank(keeper);
        slicer.trim(u2, BTC);
        _skip(300);
        core.setMark(BTC, 58_000e8);
        vm.prank(keeper);
        slicer.trim(u2, BTC);
        assertLe(slicer.trackOf(u2, BTC).cutNotional, 8_000e6);
        assertGe(slicer.trackOf(u2, BTC).cutNotional, 8_000e6 - 1e3);
        _skip(300);
        vm.prank(keeper);
        vm.expectRevert(Slicer.CapReached.selector);
        slicer.trim(u2, BTC);
    }

    function test_permissionArmingActions() public {
        vm.prank(stranger);
        vm.expectRevert(Slicer.NotPermitted.selector);
        slicer.trim(user, BTC);
        vm.prank(keeper);
        vm.expectRevert(Slicer.ActionOff.selector);
        slicer.autoFlatten(user, BTC); // flatten rung off by default

        address u2 = makeAddr("u2");
        _onboard(u2, BTC, 10_000e6, 1e8, 5e6);
        Rule memory r = _rule(BTC);
        vm.prank(u2);
        rules.setRule(BTC, r, Rigidity.LOCKED);
        vm.prank(keeper);
        vm.expectRevert(Slicer.NotArmed.selector);
        slicer.trim(u2, BTC);

        markets.disable(BTC);
        vm.prank(keeper);
        vm.expectRevert(Slicer.MarketDisabled.selector);
        slicer.trim(user, BTC);
    }

    function test_staleRefused() public {
        core.setStaleBy(4);
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(HealthSource.StaleHealth.selector, uint64(_now() - 4), _now()));
        slicer.trim(user, BTC);
        assertEq(_szi(user, BTC), 1e8);
    }

    function test_selfTriggerFree() public {
        vm.prank(user);
        slicer.trim(user, BTC);
        assertEq(fees.balanceOf(user), 5e6);
    }

    function test_alertOnly() public {
        vm.prank(keeper);
        assertTrue(slicer.alert(user, BTC));
        assertEq(_szi(user, BTC), 1e8);
        assertEq(slicer.statsOf(user).alerts, 1);
    }

    function test_autoFlatten() public {
        address u2 = makeAddr("u2");
        _onboard(u2, BTC, 10_000e6, 1e8, 5e6);
        Rule memory r = _rule(BTC);
        r.actions = Act.ALERT | Act.TRIM | Act.FLATTEN;
        _setArm(u2, BTC, r, Rigidity.LOCKED);
        core.setMark(BTC, 53_000e8);
        vm.prank(keeper);
        slicer.autoFlatten(u2, BTC);
        assertEq(_szi(u2, BTC), 75e6, "flatten slices at least 25%");
        _skip(300);
        vm.prank(keeper);
        slicer.autoFlatten(u2, BTC);
        assertLt(_szi(u2, BTC), 75e6);
    }

    function test_userFlattenAnyState() public {
        address u2 = makeAddr("u2");
        _onboard(u2, BTC, 10_000e6, 1e8, 0); // zero fee balance
        _setArm(u2, BTC, _rule(BTC), Rigidity.LOCKED);
        core.setStaleBy(1000);
        markets.disable(BTC);
        vm.prank(u2);
        slicer.flatten(BTC, 5000, 0, true);
        assertEq(_szi(u2, BTC), 5e7);
        vm.prank(u2);
        slicer.flatten(BTC, 10000, 0, true);
        assertEq(_szi(u2, BTC), 0);
        assertTrue(rules.isArmed(u2, BTC), "flatten never disarms");
        vm.prank(u2);
        slicer.flatten(BTC, 10000, 0, true); // nothing left: no-op, no revert
    }

    function test_userFlattenHealthDown() public {
        BrokenHealth b = new BrokenHealth();
        health.queueBackend(address(b));
        _skip(48 hours);
        health.applyBackend();
        vm.prank(user);
        slicer.flatten(BTC, 10000, 0, true);
        assertEq(_szi(user, BTC), 0);
    }

    function test_feeExhausted() public {
        address u2 = makeAddr("u2");
        _onboard(u2, BTC, 10_000e6, 1e8, 100_000);
        _setArm(u2, BTC, _rule(BTC), Rigidity.LOCKED);
        vm.prank(keeper);
        slicer.trim(u2, BTC);
        _skip(300);
        int256 before = _szi(u2, BTC);
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(FeeEscrow.InsufficientFee.selector, 0, 100_000));
        slicer.trim(u2, BTC);
        assertEq(_szi(u2, BTC), before);
    }

    function test_badFlattenStep() public {
        vm.prank(user);
        vm.expectRevert(Slicer.BadStep.selector);
        slicer.flatten(BTC, 0, 0, true);
        vm.prank(user);
        vm.expectRevert(Slicer.BadStep.selector);
        slicer.flatten(BTC, 10001, 0, true);
    }

    function test_shortPositionTrim() public {
        address u2 = makeAddr("u2");
        _onboard(u2, ETH, 3_000e6, -10e8, 5e6);
        _setArm(u2, ETH, _rule(ETH), Rigidity.LOCKED);
        core.setMark(ETH, 3_250e8);
        vm.prank(keeper);
        assertTrue(slicer.trim(u2, ETH));
        assertEq(_szi(u2, ETH), -9e8);
    }

    /// Alerts pace on their own clock: an alert never delays a trim.
    function test_alertDoesNotBlockTrim() public {
        vm.prank(keeper);
        assertTrue(slicer.alert(user, BTC));
        vm.prank(keeper);
        assertTrue(slicer.trim(user, BTC));
        vm.prank(keeper);
        vm.expectRevert();
        slicer.alert(user, BTC); // alerts still wait their own delay
        assertEq(slicer.trackOf(user, BTC).stepsToday, 1, "alert not counted in the daily limit");
    }
}
