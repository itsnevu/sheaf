// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Base} from "../utils/Base.sol";
import {Rules} from "../../src/Rules.sol";
import {Rule, Rigidity, Act} from "../../src/interfaces/IVexlon.sol";

contract RulesTest is Base {
    function test_defaultAlertTrimOnly() public view {
        assertEq(_rule(BTC).actions, Act.ALERT | Act.TRIM);
    }

    function test_firstSetInstantAndHashed() public {
        Rule memory r = _rule(BTC);
        vm.prank(user);
        rules.setRule(BTC, r, Rigidity.LOCKED);
        Rules.State memory s = rules.stateOf(user, BTC);
        assertEq(s.ruleHash, rules.hashRule(user, BTC, r));
        assertEq(uint8(s.rigidity), uint8(Rigidity.LOCKED));
        assertFalse(s.armed);
        assertEq(rules.assetsOf(user).length, 1);
    }

    function _expectInvalid(Rule memory r, string memory why) internal {
        vm.prank(user);
        vm.expectRevert(abi.encodeWithSelector(Rules.InvalidRule.selector, why));
        rules.setRule(BTC, r, Rigidity.LOCKED);
    }

    function test_validation() public {
        Rule memory base = _rule(BTC);
        Rule memory r = _copy(base);
        r.bandBps = 0;
        _expectInvalid(r, "band");
        r = _copy(base);
        r.trimBps = 2500;
        _expectInvalid(r, "threshold order");
        r = _copy(base);
        r.delay = 1;
        _expectInvalid(r, "delay");
        r = _copy(base);
        r.stepBps = 10000;
        _expectInvalid(r, "step");
        r = _copy(base);
        r.notionalCap = 6_000_000e6;
        _expectInvalid(r, "notional cap");
        r = _copy(base);
        r.actions = 32;
        _expectInvalid(r, "actions");
        r = _copy(base);
        r.dailySteps = 0;
        _expectInvalid(r, "daily");
        r = _copy(base);
        r.maxSlippageBps = 0;
        _expectInvalid(r, "slippage");
        markets.disable(BTC);
        _expectInvalid(_copy(base), "market not whitelisted");
    }

    function test_tightenInstantLoosenCooldown() public {
        Rule memory r = _rule(BTC);
        _setArm(user, BTC, r, Rigidity.LOCKED);
        Rule memory tight = _copy(r);
        tight.trimBps = 1800;
        vm.prank(user);
        rules.setRule(BTC, tight, Rigidity.LOCKED);
        assertEq(rules.ruleOf(user, BTC).trimBps, 1800);

        Rule memory loose = _copy(tight);
        loose.trimBps = 1000;
        vm.prank(user);
        rules.setRule(BTC, loose, Rigidity.LOCKED);
        assertEq(rules.ruleOf(user, BTC).trimBps, 1800);
        vm.prank(user);
        vm.expectRevert();
        rules.applyPending(BTC);
        _skip(10 minutes);
        vm.prank(user);
        rules.applyPending(BTC);
        assertEq(rules.ruleOf(user, BTC).trimBps, 1000);
    }

    function test_cancelPending() public {
        Rule memory r = _rule(BTC);
        _setArm(user, BTC, r, Rigidity.LOCKED);
        Rule memory loose = _copy(r);
        loose.trimBps = 1000;
        vm.startPrank(user);
        rules.setRule(BTC, loose, Rigidity.LOCKED);
        rules.cancelPending(BTC);
        _skip(10 minutes);
        vm.expectRevert(Rules.NoPending.selector);
        rules.applyPending(BTC);
        vm.stopPrank();
    }

    function test_disarmLockedWaits() public {
        _setArm(user, BTC, _rule(BTC), Rigidity.LOCKED);
        vm.prank(user);
        rules.disarm(BTC);
        assertTrue(rules.isArmed(user, BTC));
        _skip(10 minutes);
        vm.prank(user);
        rules.applyPending(BTC);
        assertFalse(rules.isArmed(user, BTC));
    }

    function test_looseIsInstant() public {
        _setArm(user, BTC, _rule(BTC), Rigidity.LOOSE);
        Rule memory loose = _rule(BTC);
        loose.trimBps = 300;
        loose.flattenBps = 100;
        vm.startPrank(user);
        rules.setRule(BTC, loose, Rigidity.LOOSE);
        assertEq(rules.ruleOf(user, BTC).trimBps, 300);
        rules.disarm(BTC);
        assertFalse(rules.isArmed(user, BTC));
        vm.stopPrank();
    }

    function test_lockedToLooseIsLoosening() public {
        Rule memory r = _rule(BTC);
        _setArm(user, BTC, r, Rigidity.LOCKED);
        vm.prank(user);
        rules.setRule(BTC, r, Rigidity.LOOSE);
        assertEq(uint8(rules.stateOf(user, BTC).rigidity), uint8(Rigidity.LOCKED));
        assertTrue(rules.stateOf(user, BTC).hasPending);
    }

    function test_isTighterDirections() public view {
        Rule memory o = _rule(BTC);
        o.actions = Act.ALL;
        Rule memory n = _copy(o);
        assertTrue(rules.isTighter(o, n));
        n.delay = o.delay + 1;
        assertFalse(rules.isTighter(o, n));
        n = _copy(o);
        n.actions = Act.TRIM | Act.FLATTEN;
        assertFalse(rules.isTighter(o, n));
        n = _copy(o);
        n.notionalCap = o.notionalCap - 1;
        assertFalse(rules.isTighter(o, n));
        n = _copy(o);
        n.dailySteps = o.dailySteps + 5;
        n.stepBps = o.stepBps + 100;
        n.bandBps = o.bandBps + 10;
        n.flattenBps = o.flattenBps + 10;
        assertTrue(rules.isTighter(o, n));
    }

    function test_assetCap() public {
        for (uint32 i = 10; i < 18; ++i) markets.list(i, "X", 1_000_000e6, 10);
        vm.startPrank(user);
        for (uint32 i = 10; i < 18; ++i) {
            Rule memory ri = rules.defaultRule(i);
            rules.setRule(i, ri, Rigidity.LOCKED);
        }
        Rule memory b = rules.defaultRule(BTC);
        vm.expectRevert(Rules.TooManyAssets.selector);
        rules.setRule(BTC, b, Rigidity.LOCKED);
        vm.stopPrank();
    }
}
