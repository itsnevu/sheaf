// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {DeployMainnet, ISafe} from "../../script/DeployMainnet.s.sol";
import {VexlonTimelock} from "../../src/VexlonTimelock.sol";
import {MarketRegistry} from "../../src/MarketRegistry.sol";
import {PositionData} from "../../src/interfaces/IVexlon.sol";
import {PositionPc, MarkPc, PerpInfoPc, MarginPc, CoreWriterRecorder} from "../utils/L1ReadFixture.sol";

/// Fork of Elysium mainnet (99901).
///   - USDC and Safe checks run against the live chain.
///   - The deploy refuses while the precompile and ElysiumCoreWriter are absent.
///   - The full deploy path (real Safe factory, timelock, real backends) is exercised with
///     precompile stand-ins etched at the candidate addresses.
///   - Live reads through HealthSourceReal run only when the native precompile answers;
///     otherwise they are skipped.
contract ElysiumMainnetForkTest is Test {
    DeployMainnet internal script;
    DeployMainnet.Cfg internal cfg;

    function setUp() public {
        vm.createSelectFork(vm.envOr("ELYSIUM_MAINNET_RPC", string("https://rpc.elysium.kinetiq.xyz")));
        script = new DeployMainnet();
        cfg = script.loadConfig();
    }

    function _owners() internal pure returns (address[] memory o) {
        o = new address[](3);
        o[0] = address(0xA11);
        o[1] = address(0xB22);
        o[2] = address(0xC33);
    }

    function test_usdcIsCanonical() public view {
        assertEq(block.chainid, 99901);
        (bool ok, bytes memory s) = cfg.usdc.staticcall(abi.encodeWithSignature("symbol()"));
        assertTrue(ok);
        assertEq(abi.decode(s, (string)), "USDC");
        (, bytes memory d) = cfg.usdc.staticcall(abi.encodeWithSignature("decimals()"));
        assertEq(abi.decode(d, (uint8)), 6);
    }

    function test_deployRefusesWithoutPrecompile() public {
        if (cfg.markPxPc.code.length != 0 && cfg.coreWriter != address(0)) {
            vm.skip(true); // dependencies are live: nothing to refuse
        }
        vm.expectRevert();
        script.deployWith(cfg, _owners());
    }

    function test_deployPathWithStandIns() public {
        vm.etch(cfg.positionPc, address(new PositionPc()).code);
        vm.etch(cfg.markPxPc, address(new MarkPc()).code);
        vm.etch(cfg.perpInfoPc, address(new PerpInfoPc()).code);
        vm.etch(cfg.marginPc, address(new MarginPc()).code);
        PerpInfoPc(cfg.perpInfoPc).set(0, 5, 40);
        MarkPc(cfg.markPxPc).set(0, 600000);
        MarginPc(cfg.marginPc).set(address(1), 1, 0, 0, 1);
        CoreWriterRecorder cw = new CoreWriterRecorder();
        cfg.coreWriter = address(cw);

        DeployMainnet.Out memory o = script.deployWith(cfg, _owners());

        // Safe 2-of-3 owns the timelock, the timelock administers everything
        assertEq(ISafe(o.safe).getThreshold(), 2);
        assertEq(ISafe(o.safe).getOwners().length, 3);
        assertEq(o.timelock.owner(), o.safe);
        assertEq(o.suite.markets.admin(), address(o.timelock));
        assertEq(o.suite.health.admin(), address(o.timelock));
        assertEq(o.suite.sink.admin(), address(o.timelock));
        assertTrue(o.suite.markets.sealed_());
        // no mock on the default path
        assertEq(o.suite.health.backend(), address(o.healthBackend));
        assertEq(o.suite.sink.backend(), address(o.orderBackend));
        assertEq(o.orderBackend.router(), address(o.suite.sink));
        assertEq(o.suite.sink.slicer(), address(o.suite.slicer));

        // parameter change only through the Safe, queued 48h in the timelock
        bytes memory call = abi.encodeCall(MarketRegistry.disable, (uint32(1)));
        vm.expectRevert(MarketRegistry.NotAdmin.selector);
        o.suite.markets.disable(1);
        vm.prank(o.safe);
        o.timelock.queue(address(o.suite.markets), call, bytes32(0));
        vm.prank(o.safe);
        vm.expectRevert();
        o.timelock.execute(address(o.suite.markets), call, bytes32(0));
        vm.warp(block.timestamp + 48 hours);
        vm.prank(o.safe);
        o.timelock.execute(address(o.suite.markets), call, bytes32(0));
        assertFalse(o.suite.markets.isEnabled(1));
    }

    function test_liveReadWhenPrecompileShips() public {
        if (cfg.markPxPc.code.length == 0) vm.skip(true);
        (bool ok, bytes memory out) = cfg.markPxPc.staticcall(abi.encode(uint32(0)));
        assertTrue(ok && out.length > 0);
    }
}
