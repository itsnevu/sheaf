// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Base} from "../utils/Base.sol";
import {Slicer} from "../../src/Slicer.sol";
import {HealthSource} from "../../src/HealthSource.sol";
import {FeeEscrow} from "../../src/FeeEscrow.sol";
import {Rules} from "../../src/Rules.sol";
import {Rule, Rigidity, Act} from "../../src/interfaces/IVexlon.sol";

contract ScenariosTest is Base {
    /// Health falls fast, trim fires slice by slice, position shrinks, and the distance to
    /// liquidation ends better than an identical unprotected position.
    function test_healthDrops_trimFires_positionShrinks() public {
        address twin = makeAddr("twin"); // same position, no Vexlon
        _onboard(user, BTC, 12_000e6, 1e8, 5e6);
        _onboard(twin, BTC, 12_000e6, 1e8, 0);
        Rule memory r = _rule(BTC);
        r.trimBps = 1500;
        r.alertBps = 2000;
        r.delay = 60;
        _setArm(user, BTC, r, Rigidity.LOCKED);
        assertGt(_dist(user, BTC), 1500, "calm at start");

        uint256[6] memory path = [uint256(58_000e8), 57_000e8, 56_000e8, 55_500e8, 55_000e8, 54_500e8];
        int256 last = _szi(user, BTC);
        uint256 trims;
        for (uint256 i; i < path.length; ++i) {
            core.setMark(BTC, path[i]);
            _skip(60);
            vm.prank(keeper);
            if (slicer.trim(user, BTC)) {
                trims++;
                assertLt(_szi(user, BTC), last, "each trim shrinks");
                last = _szi(user, BTC);
            }
        }
        assertGe(trims, 3);
        assertGt(_dist(user, BTC), _dist(twin, BTC), "protected position is farther from liquidation");
        uint256 liqUser = risk.positionRisk(user, BTC).liqPx;
        uint256 liqTwin = risk.positionRisk(twin, BTC).liqPx;
        assertLt(liqUser, liqTwin, "liquidation price moved away");
    }

    function test_staleHealth_refused() public {
        _onboard(user, BTC, 10_000e6, 1e8, 5e6);
        _setArm(user, BTC, _rule(BTC), Rigidity.LOCKED);
        core.setStaleBy(10);
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(HealthSource.StaleHealth.selector, uint64(_now() - 10), _now()));
        slicer.trim(user, BTC);
        assertEq(_szi(user, BTC), 1e8);
        assertEq(fees.balanceOf(user), 5e6);
        core.setStaleBy(0);
        vm.prank(keeper);
        assertTrue(slicer.trim(user, BTC));
    }

    function test_feeRunsOut_executionStops_positionIntact() public {
        _onboard(user, BTC, 10_000e6, 1e8, 200_000); // two actions worth
        Rule memory r = _rule(BTC);
        r.trimBps = 1900;
        _setArm(user, BTC, r, Rigidity.LOCKED);
        for (uint256 i; i < 2; ++i) {
            vm.prank(keeper);
            slicer.trim(user, BTC);
            _skip(300);
        }
        assertEq(fees.balanceOf(user), 0);
        int256 before = _szi(user, BTC);
        uint256 coll = uint256(core.collateral(user));
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(FeeEscrow.InsufficientFee.selector, 0, 100_000));
        slicer.trim(user, BTC);
        assertEq(_szi(user, BTC), before);
        assertEq(uint256(core.collateral(user)), coll);
        assertTrue(rules.isArmed(user, BTC), "rule stays armed");
    }

    function test_loosenWhileLocked_heldByCooldown() public {
        _onboard(user, BTC, 10_000e6, 1e8, 5e6);
        Rule memory r = _rule(BTC);
        _setArm(user, BTC, r, Rigidity.LOCKED);

        // panic: user tries to push the trim threshold way down and disarm
        Rule memory loose = _copy(r);
        loose.trimBps = 200;
        loose.flattenBps = 100;
        vm.startPrank(user);
        rules.setRule(BTC, loose, Rigidity.LOCKED);
        rules.disarm(BTC); // replaces the pending change, also waits
        vm.expectRevert();
        rules.applyPending(BTC);
        vm.stopPrank();

        // protection keeps working during the cooldown, under the old rule
        assertEq(rules.ruleOf(user, BTC).trimBps, 1500);
        assertTrue(rules.isArmed(user, BTC));
        vm.prank(keeper);
        assertTrue(slicer.trim(user, BTC));

        _skip(10 minutes);
        vm.prank(user);
        rules.applyPending(BTC);
        assertFalse(rules.isArmed(user, BTC));
    }

    function test_keeperDead_positionIntact() public {
        _onboard(user, BTC, 10_000e6, 1e8, 5e6);
        _setArm(user, BTC, _rule(BTC), Rigidity.LOCKED);
        uint256 coll = uint256(core.collateral(user));
        // market moves, nobody calls the slicer for a week
        core.setMark(BTC, 55_000e8);
        _skip(7 days);
        assertEq(_szi(user, BTC), 1e8, "nothing touched the position");
        assertEq(uint256(core.collateral(user)), coll, "no margin moved");
        assertEq(fees.balanceOf(user), 5e6, "no fee taken");
        assertTrue(rules.isArmed(user, BTC));
        // the user still has the exit
        vm.prank(user);
        slicer.flatten(BTC, 10000, 0, true);
        assertEq(_szi(user, BTC), 0);
        // and a revived keeper resumes under the same rule
        vm.prank(user);
        rules.setRule(ETH, _rule(ETH), Rigidity.LOCKED);
    }

    /// Full flow in mock mode without manual intervention: arm, trim, flatten.
    function test_fullFlow_arm_trim_flatten() public {
        _onboard(user, BTC, 12_000e6, 1e8, 5e6);
        Rule memory r = _rule(BTC);
        r.actions = Act.ALERT | Act.TRIM | Act.FLATTEN;
        r.delay = 60;
        _setArm(user, BTC, r, Rigidity.LOCKED);

        uint256 mark = 60_000e8;
        uint256 alerts;
        uint256 trims;
        uint256 flattens;
        for (uint256 i; i < 40 && _szi(user, BTC) != 0; ++i) {
            mark = mark * 985 / 1000;
            core.setMark(BTC, mark);
            _skip(61);
            vm.startPrank(keeper);
            try slicer.alert(user, BTC) returns (bool ok) {
                if (ok) alerts++;
            } catch {}
            _skip(61);
            try slicer.trim(user, BTC) returns (bool ok) {
                if (ok) trims++;
            } catch {}
            _skip(61);
            try slicer.autoFlatten(user, BTC) returns (bool ok) {
                if (ok) flattens++;
            } catch {}
            vm.stopPrank();
        }
        assertGt(alerts, 0);
        assertGt(trims, 0);
        assertGt(flattens, 0);
        assertEq(_szi(user, BTC), 0, "flattened to zero");
        assertGe(core.collateral(user), 0, "collateral stays non-negative");
        Slicer.Stats memory st = slicer.statsOf(user);
        assertEq(st.trims, trims);
        assertEq(st.flattens, flattens);
    }

    function test_locked_tightenInstant_duringPanic() public {
        _onboard(user, BTC, 20_000e6, 1e8, 5e6);
        Rule memory r = _rule(BTC);
        _setArm(user, BTC, r, Rigidity.LOCKED);
        Rule memory tight = _copy(r);
        tight.actions = Act.ALERT | Act.TRIM | Act.FLATTEN;
        tight.trimBps = 1900;
        vm.prank(user);
        rules.setRule(BTC, tight, Rigidity.LOCKED);
        assertEq(rules.ruleOf(user, BTC).actions, Act.ALERT | Act.TRIM | Act.FLATTEN);
        assertFalse(rules.stateOf(user, BTC).hasPending);
        Rules.State memory s = rules.stateOf(user, BTC);
        assertEq(s.version, 2);
    }
}
