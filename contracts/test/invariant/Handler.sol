// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {MockCore} from "../../src/mocks/MockCore.sol";
import {MockUSDC} from "../../src/mocks/MockUSDC.sol";
import {Rules} from "../../src/Rules.sol";
import {Slicer} from "../../src/Slicer.sol";
import {OrderSink} from "../../src/OrderSink.sol";
import {FeeEscrow} from "../../src/FeeEscrow.sol";
import {RiskScore} from "../../src/RiskScore.sol";
import {Rule, Rigidity, Act, Order} from "../../src/interfaces/IVexlon.sol";

contract Handler is Test {
    MockCore public core;
    MockUSDC public usdc;
    Rules public rules;
    Slicer public slicer;
    OrderSink public sink;
    FeeEscrow public fees;
    RiskScore public risk;
    address public keeper;

    address[] public actors;
    uint32[3] public assets = [uint32(0), uint32(1), uint32(5)];

    // ghost violation flags, all must stay false
    bool public cutOverCap;
    bool public dailyOver;
    bool public staleExecuted;
    bool public flattenReverted;
    bool public sinkBypassed;
    bool public hedgeOverRatio;
    bool public unhedgeReverted;

    uint256 public okTrims;
    uint256 public okHedges;
    uint256 public okUnhedges;

    constructor(
        MockCore core_,
        MockUSDC usdc_,
        Rules rules_,
        Slicer slicer_,
        OrderSink sink_,
        FeeEscrow fees_,
        RiskScore risk_,
        address keeper_,
        address[] memory actors_
    ) {
        core = core_;
        usdc = usdc_;
        rules = rules_;
        slicer = slicer_;
        sink = sink_;
        fees = fees_;
        risk = risk_;
        keeper = keeper_;
        actors = actors_;
    }

    function actorCount() external view returns (uint256) {
        return actors.length;
    }

    function _actor(uint256 s) internal view returns (address) {
        return actors[s % actors.length];
    }

    function _asset(uint256 s) internal view returns (uint32) {
        return assets[s % 2]; // main legs: BTC, ETH. SOL is the hedge market
    }

    // -------------------------------------------------------------- environment

    function movePrice(uint256 assetSeed, int256 moveBps) external {
        uint32 a = assets[assetSeed % 3];
        moveBps = bound(moveBps, -600, 600);
        uint256 m = core.mark(a);
        uint256 next = uint256(int256(m) * (10000 + moveBps) / 10000);
        if (next < 1e8) next = 1e8;
        core.setMark(a, next);
    }

    /// Crash scenario: walk the main leg's price against the position, 1% at a time, until
    /// its distance to liquidation is inside the actor's hedge threshold.
    function crashInto(uint256 actorSeed, uint256 assetSeed) external {
        address u = _actor(actorSeed);
        uint32 a = _asset(assetSeed);
        int256 szi = core.sziOf(u, a);
        if (szi == 0) return;
        uint16 target = rules.ruleOf(u, a).hedgeBps;
        for (uint256 i; i < 60; ++i) {
            RiskScore.PositionRisk memory p = risk.positionRisk(u, a);
            if (p.distanceBps <= target) return;
            uint256 m = core.mark(a);
            core.setMark(a, szi > 0 ? m * 99 / 100 : m * 101 / 100);
        }
    }

    function passTime(uint256 secs) external {
        vm.warp(vm.getBlockTimestamp() + bound(secs, 1, 3600));
    }

    function setStale(uint256 s) external {
        core.setStaleBy(uint64(bound(s, 0, 8)));
    }

    // -------------------------------------------------------------- keeper

    function keeperAct(uint256 actorSeed, uint256 assetSeed, uint256 kind) external {
        address u = _actor(actorSeed);
        uint32 a = _asset(assetSeed);
        uint8 action = [Act.ALERT, Act.TRIM, Act.HEDGE, Act.FLATTEN][kind % 4];
        bool stale = core.staleBy() > 3;
        bool ok;
        vm.startPrank(keeper);
        if (action == Act.ALERT) {
            try slicer.alert(u, a) returns (bool r) { ok = r; } catch {}
        } else if (action == Act.TRIM) {
            try slicer.trim(u, a) returns (bool r) { ok = r; } catch {}
        } else if (action == Act.HEDGE) {
            try slicer.hedge(u, a) returns (bool r) { ok = r; } catch {}
        } else {
            try slicer.autoFlatten(u, a) returns (bool r) { ok = r; } catch {}
        }
        vm.stopPrank();
        if (!ok) return;
        if (stale) staleExecuted = true;
        Rule memory r = rules.ruleOf(u, a);
        Slicer.Track memory t = slicer.trackOf(u, a);
        if (t.ruleVersion == rules.versionOf(u, a) && t.cutNotional > r.notionalCap) cutOverCap = true;
        if (t.stepsToday > r.dailySteps) dailyOver = true;
        if (action == Act.TRIM) okTrims++;
        if (action == Act.HEDGE) {
            okHedges++;
            // hedge notional at the moment of hedging never exceeds 70% of the main leg
            uint256 mainN = risk.notionalOf(core.sziOf(u, a), core.mark(a));
            uint256 hedgeN = risk.notionalOf(int256(t.hedgeSzi), core.mark(t.hedgeAsset));
            if (t.hedgeRatioBps > 7000 || hedgeN > mainN * 7000 / 10000 + 1e6) hedgeOverRatio = true;
        }
    }

    function portfolioTrim(uint256 actorSeed) external {
        vm.prank(keeper);
        try slicer.portfolioTrim(_actor(actorSeed)) {} catch {}
    }

    function keeperUnhedge(uint256 actorSeed, uint256 assetSeed) external {
        vm.prank(keeper);
        try slicer.unhedge(_actor(actorSeed), _asset(assetSeed)) {} catch {}
    }

    // -------------------------------------------------------------- user

    function userFlatten(uint256 actorSeed, uint256 assetSeed, uint16 step) external {
        address u = _actor(actorSeed);
        step = uint16(bound(step, 1, 10000));
        vm.prank(u);
        try slicer.flatten(_asset(assetSeed), step, 0, true) {} catch {
            flattenReverted = true;
        }
    }

    /// Invariant 9: the user's unhedge works in any state while a hedge exists.
    function userUnhedge(uint256 actorSeed, uint256 assetSeed) external {
        address u = _actor(actorSeed);
        uint32 a = _asset(assetSeed);
        if (slicer.trackOf(u, a).hedgeSzi == 0) return;
        vm.prank(u);
        try slicer.unhedge(u, a) {
            okUnhedges++;
        } catch {
            unhedgeReverted = true;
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
        r.trimBps = uint16(bound(seed, 1600, 1950));
        r.hedgeBps = uint16(bound(seed >> 16, 900, 1550));
        r.flattenBps = uint16(bound(seed >> 24, 100, 500));
        r.dailySteps = uint16(bound(seed >> 32, 1, 20));
        r.notionalCap = uint64(bound(seed >> 48, 1_000e6, 100_000e6));
        r.delay = uint32(bound(seed >> 96, 10, 900));
        r.hedgeRatioBps = uint16(bound(seed >> 112, 1000, 7000));
        r.actions = uint8(bound(seed >> 128, 1, 15));
        if (r.actions & Act.HEDGE == 0) {
            r.hedgeAsset = 0;
            r.hedgeRatioBps = 0;
            r.unhedgeAfter = 0;
        } else {
            r.hedgeAsset = 5;
            r.unhedgeAfter = 2 hours;
        }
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
            sinkBypassed = true;
        } catch {}
    }
}
