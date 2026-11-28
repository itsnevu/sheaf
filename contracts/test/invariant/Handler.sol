// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {MockCore} from "../../src/mocks/MockCore.sol";
import {MockUSDC} from "../../src/mocks/MockUSDC.sol";
import {Rules} from "../../src/Rules.sol";
import {Slicer} from "../../src/Slicer.sol";
import {OrderSink} from "../../src/OrderSink.sol";
import {FeeEscrow} from "../../src/FeeEscrow.sol";
import {Rule, Rigidity, Act, Order} from "../../src/interfaces/IVexlon.sol";

contract Handler is Test {
    MockCore public core;
    MockUSDC public usdc;
    Rules public rules;
    Slicer public slicer;
    OrderSink public sink;
    FeeEscrow public fees;
    address public keeper;
    address public coreOperator;

    address[] public actors;
    uint32[2] public assets = [uint32(0), uint32(1)];

    // ghost violation flags, all must stay false
    bool public cutOverCap;
    bool public dailyOver;
    bool public staleExecuted;
    bool public flattenReverted;
    bool public sinkBypassed;

    uint256 public okTrims;
    uint256 public okFlattens;
    uint256 public userFlattens;

    constructor(
        MockCore core_,
        MockUSDC usdc_,
        Rules rules_,
        Slicer slicer_,
        OrderSink sink_,
        FeeEscrow fees_,
        address keeper_,
        address operator_,
        address[] memory actors_
    ) {
        core = core_;
        usdc = usdc_;
        rules = rules_;
        slicer = slicer_;
        sink = sink_;
        fees = fees_;
        keeper = keeper_;
        coreOperator = operator_;
        actors = actors_;
    }

    function _actor(uint256 s) internal view returns (address) {
        return actors[s % actors.length];
    }

    function _asset(uint256 s) internal view returns (uint32) {
        return assets[s % 2];
    }

    // -------------------------------------------------------------- environment

    function movePrice(uint256 assetSeed, int256 moveBps) external {
        uint32 a = _asset(assetSeed);
        moveBps = bound(moveBps, -600, 600);
        uint256 m = core.mark(a);
        uint256 next = uint256(int256(m) * (10000 + moveBps) / 10000);
        if (next < 1e8) next = 1e8;
        vm.prank(coreOperator);
        core.setMark(a, next);
    }

    function passTime(uint256 secs) external {
        vm.warp(vm.getBlockTimestamp() + bound(secs, 1, 1200));
    }

    function setStale(uint256 s) external {
        vm.prank(coreOperator);
        core.setStaleBy(uint64(bound(s, 0, 8)));
    }

    // -------------------------------------------------------------- keeper

    function keeperAct(uint256 actorSeed, uint256 assetSeed, uint256 kind) external {
        address u = _actor(actorSeed);
        uint32 a = _asset(assetSeed);
        uint8 action = [Act.ALERT, Act.TRIM, Act.FLATTEN][kind % 3];
        bool stale = core.staleBy() > 3;
        vm.prank(keeper);
        bool ok;
        if (action == Act.ALERT) {
            try slicer.alert(u, a) returns (bool r) {
                ok = r;
            } catch {}
        } else if (action == Act.TRIM) {
            try slicer.trim(u, a) returns (bool r) {
                ok = r;
            } catch {}
        } else {
            try slicer.autoFlatten(u, a) returns (bool r) {
                ok = r;
            } catch {}
        }
        if (!ok) return;
        if (stale) staleExecuted = true;
        Rule memory r = rules.ruleOf(u, a);
        Slicer.Track memory t = slicer.trackOf(u, a);
        if (t.cutNotional > r.notionalCap) cutOverCap = true;
        if (t.stepsToday > r.dailySteps) dailyOver = true;
        if (action == Act.TRIM) okTrims++;
        if (action == Act.FLATTEN) okFlattens++;
    }

    // -------------------------------------------------------------- user

    function userFlatten(uint256 actorSeed, uint256 assetSeed, uint16 step) external {
        address u = _actor(actorSeed);
        step = uint16(bound(step, 1, 10000));
        vm.prank(u);
        try slicer.flatten(_asset(assetSeed), step, 0, true) {
            userFlattens++;
        } catch {
            flattenReverted = true;
        }
    }

    function userReopen(uint256 actorSeed, uint256 assetSeed, int256 delta) external {
        address u = _actor(actorSeed);
        delta = bound(delta, -2e8, 2e8);
        if (delta == 0) return;
        vm.prank(u);
        core.openPosition(_asset(assetSeed), delta);
    }

    function userChangeRule(uint256 actorSeed, uint256 assetSeed, uint256 seed) external {
        address u = _actor(actorSeed);
        uint32 a = _asset(assetSeed);
        Rule memory r = rules.ruleOf(u, a);
        r.trimBps = uint16(bound(seed, 600, 1900));
        r.flattenBps = uint16(bound(seed >> 16, 100, 500));
        r.dailySteps = uint16(bound(seed >> 32, 1, 20));
        r.notionalCap = uint64(bound(seed >> 48, 1_000e6, 100_000e6));
        r.delay = uint32(bound(seed >> 96, 60, 900));
        r.actions = uint8(bound(seed >> 128, 1, 7));
        Rigidity rig = (seed >> 140) % 5 == 0 ? Rigidity.LOOSE : Rigidity.LOCKED;
        vm.prank(u);
        try rules.setRule(a, r, rig) {} catch {}
    }

    function userApplyPending(uint256 actorSeed, uint256 assetSeed) external {
        vm.prank(_actor(actorSeed));
        try rules.applyPending(_asset(assetSeed)) {} catch {}
    }

    function userDisarmArm(uint256 actorSeed, uint256 assetSeed, bool arm) external {
        vm.prank(_actor(actorSeed));
        if (arm) {
            try rules.arm(_asset(assetSeed)) {} catch {}
        } else {
            try rules.disarm(_asset(assetSeed)) {} catch {}
        }
    }

    function userFees(uint256 actorSeed, uint256 amount, bool deposit) external {
        address u = _actor(actorSeed);
        amount = bound(amount, 1, 2e6);
        vm.startPrank(u);
        if (deposit) {
            usdc.mint(u, amount);
            usdc.approve(address(fees), amount);
            fees.deposit(amount);
        } else {
            try fees.withdraw(amount) {} catch {}
        }
        vm.stopPrank();
    }

    // -------------------------------------------------------------- attacker

    function bypassSink(uint256 actorSeed, uint256 who) external {
        address caller = who % 2 == 0 ? keeper : _actor(actorSeed);
        vm.prank(caller);
        try sink.submit(Order(_actor(actorSeed), 0, false, 1, 1e7, true)) {
            sinkBypassed = true;
        } catch {}
        vm.prank(caller);
        try core.submit(Order(_actor(actorSeed), 0, false, 1, 1e7, true)) {
            sinkBypassed = true; // direct to backend without being an approved agent
        } catch {}
    }
}
