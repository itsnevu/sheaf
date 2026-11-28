// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Base} from "../utils/Base.sol";
import {MockCore} from "../../src/mocks/MockCore.sol";
import {MockUSDC} from "../../src/mocks/MockUSDC.sol";
import {Rule, Rigidity, Act} from "../../src/interfaces/IVexlon.sol";

/// Runs against a fork of Elysium testnet (99801). Deploys the full suite on the fork in
/// mock mode (precompile and CoreWriter are not live) and runs arm -> trim -> flatten.
/// If deployments/elysium-testnet-99801.json exists, it also checks the live addresses.
contract ElysiumTestnetForkTest is Base {
    function setUp() public override {
        vm.createSelectFork("elysium_testnet");
        core = new MockCore(address(this));
        usdc = new MockUSDC();
        _deploySuite();
        core.setMark(BTC, 60_000e8);
        core.setMark(ETH, 3_000e8);
    }

    function test_fork_chainId() public view {
        assertEq(block.chainid, 99801);
    }

    function test_fork_fullFlow() public {
        _onboard(user, BTC, 12_000e6, 1e8, 5e6);
        Rule memory r = _rule(BTC);
        r.actions = Act.ALERT | Act.TRIM | Act.FLATTEN;
        r.delay = 60;
        _setArm(user, BTC, r, Rigidity.LOCKED);
        uint256 mark = 60_000e8;
        bool trimmed;
        for (uint256 i; i < 40 && _szi(user, BTC) != 0; ++i) {
            mark = mark * 985 / 1000;
            core.setMark(BTC, mark);
            _skip(61);
            vm.prank(keeper);
            try slicer.trim(user, BTC) returns (bool ok) {
                trimmed = trimmed || ok;
            } catch {}
            _skip(61);
            vm.prank(keeper);
            try slicer.autoFlatten(user, BTC) {} catch {}
        }
        assertTrue(trimmed);
        assertEq(_szi(user, BTC), 0);
    }

    function test_fork_staleRefusedAndFlattenStillWorks() public {
        _onboard(user, BTC, 10_000e6, 1e8, 5e6);
        _setArm(user, BTC, _rule(BTC), Rigidity.LOCKED);
        core.setStaleBy(30);
        vm.prank(keeper);
        vm.expectRevert();
        slicer.trim(user, BTC);
        vm.prank(user);
        slicer.flatten(BTC, 10000, 0, true);
        assertEq(_szi(user, BTC), 0);
    }

    function test_fork_deployedAddressesHaveCode() public view {
        string memory path = "deployments/elysium-testnet-99801.json";
        try vm.readFile(path) returns (string memory json) {
            string[8] memory keys = [".Slicer", ".OrderSink", ".HealthSource", ".Rules", ".Permission", ".FeeEscrow", ".RiskScore", ".MarketRegistry"];
            for (uint256 i; i < keys.length; ++i) {
                address a = vm.parseJsonAddress(json, keys[i]);
                assertGt(a.code.length, 0, keys[i]);
            }
        } catch {}
    }
}
