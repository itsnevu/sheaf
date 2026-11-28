// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {HedgeScenarios} from "../scenario/HedgeScenarios.sol";
import {MockCore} from "../../src/mocks/MockCore.sol";
import {MockUSDC} from "../../src/mocks/MockUSDC.sol";

/// Every hedge and auto-unhedge scenario, on a fork of Elysium testnet (99801).
contract HedgeForkTest is HedgeScenarios {
    function setUp() public override {
        vm.createSelectFork("elysium_testnet");
        assertEq(block.chainid, 99801);
        core = new MockCore(address(this));
        usdc = new MockUSDC();
        _deploySuite();
        core.setMark(BTC, 60_000e8);
        core.setMark(ETH, 3_000e8);
        core.setMark(SOL, 150e8);
        core.setMark(HYPE, 40e8);
    }
}
