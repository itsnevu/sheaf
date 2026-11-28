// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Base} from "../utils/Base.sol";
import {Handler} from "./Handler.sol";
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
            _onboard(a, BTC, 10_000e6 + i * 2_000e6, int256(1e8) * (i == 1 ? int256(-1) : int256(1)), 1e6);
            vm.prank(a);
            core.openPosition(ETH, i == 2 ? int256(-5e8) : int256(5e8));
            Rule memory r = _rule(BTC);
            r.actions = Act.ALL;
            r.delay = 60;
            _setArm(a, BTC, r, i == 0 ? Rigidity.LOOSE : Rigidity.LOCKED);
            Rule memory r2 = _rule(ETH);
            r2.actions = Act.ALL;
            r2.delay = 60;
            _setArm(a, ETH, r2, Rigidity.LOCKED);
        }
        h = new Handler(core, usdc, rules, slicer, sink, fees, keeper, address(this), actors);
        core.setOperator(address(h));
        targetContract(address(h));
    }

    /// 1. sum(potongan) <= notional aturan
    function invariant_1_cutsWithinRuleNotional() public view {
        assertFalse(h.cutOverCap());
        for (uint256 i; i < actors.length; ++i) {
            for (uint32 a; a < 2; ++a) {
                if (slicer.trackOf(actors[i], a).ruleVersion != rules.stateOf(actors[i], a).version) continue;
                assertLe(slicer.trackOf(actors[i], a).cutNotional, rules.ruleOf(actors[i], a).notionalCap);
            }
        }
    }

    /// 2. langkah hari ini <= batas harian
    function invariant_2_dailySteps() public view {
        assertFalse(h.dailyOver());
    }

    /// 3. saldo fee >= 0, and the escrow is fully backed
    function invariant_3_feeBalance() public view {
        uint256 sum;
        for (uint256 i; i < actors.length; ++i) sum += fees.balanceOf(actors[i]);
        assertEq(sum, fees.totalBalance());
        assertEq(usdc.balanceOf(address(fees)), fees.totalBalance());
    }

    /// 4. flatten callable in any state
    function invariant_4_flattenAlwaysWorks() public view {
        assertFalse(h.flattenReverted());
    }

    /// 5. OrderSink only callable by Slicer
    function invariant_5_onlySlicerReachesSink() public view {
        assertFalse(h.sinkBypassed());
        assertEq(sink.slicer(), address(slicer));
    }

    /// 6. contracts never hold margin
    function invariant_6_noMarginHeld() public view {
        address[8] memory cs = [
            address(slicer), address(sink), address(health), address(rules),
            address(perms), address(risk), address(markets), address(fees)
        ];
        for (uint256 i; i < cs.length; ++i) {
            assertEq(core.collateral(cs[i]), 0);
            for (uint32 a; a < 4; ++a) assertEq(core.sziOf(cs[i], a), 0);
            if (cs[i] != address(fees)) assertEq(usdc.balanceOf(cs[i]), 0);
        }
    }

    /// Stale data never led to an executed automated action.
    function invariant_staleNeverExecuted() public view {
        assertFalse(h.staleExecuted());
    }
}
