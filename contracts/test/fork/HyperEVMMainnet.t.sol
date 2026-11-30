// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {DeployMainnet, ISafe} from "../../script/DeployMainnet.s.sol";
import {MarketRegistry} from "../../src/MarketRegistry.sol";
import {PositionData, Order} from "../../src/interfaces/IVexlon.sol";
import {OrderSinkReal} from "../../src/real/OrderSinkReal.sol";
import {PositionPc, MarkPc, PerpInfoPc, MarginPc} from "../utils/L1ReadFixture.sol";
import {VexlonVault} from "../../src/real/VexlonVault.sol";

/// Fork of HyperEVM mainnet (999). USDC, Safe and CoreWriter are the live contracts.
/// The HyperCore read precompiles are native to Hyperliquid nodes and a local fork cannot
/// execute them, so stand-ins are etched at their addresses here. `script/probe.sh` checks the
/// real precompiles over RPC.
contract HyperEVMMainnetForkTest is Test {
    DeployMainnet internal script;
    DeployMainnet.Cfg internal cfg;

    event OrderPlaced(uint32 indexed asset, bool isBuy, uint64 limitPx, uint64 sz, bool reduceOnly, uint128 cloid);

    function setUp() public {
        vm.createSelectFork(vm.envOr("HYPEREVM_MAINNET_RPC", string("https://rpc.hyperliquid.xyz/evm")));
        script = new DeployMainnet();
        cfg = script.loadConfig();
        vm.etch(cfg.positionPc, address(new PositionPc()).code);
        vm.etch(cfg.markPxPc, address(new MarkPc()).code);
        vm.etch(cfg.perpInfoPc, address(new PerpInfoPc()).code);
        vm.etch(cfg.marginPc, address(new MarginPc()).code);
        PerpInfoPc(cfg.perpInfoPc).set(0, 5, 40);
        MarkPc(cfg.markPxPc).set(0, 600270); // BTC 60,027.0, as read live on 2026-11-30
        MarginPc(cfg.marginPc).set(address(1), 1, 0, 0, 1);
        MarginPc(cfg.marginPc).set(address(0xBEEF), 1, 0, 0, 1);
    }

    function _owners() internal pure returns (address[] memory o) {
        o = new address[](3);
        o[0] = address(0xA11);
        o[1] = address(0xB22);
        o[2] = address(0xC33);
    }

    function test_usdcIsCanonical() public view {
        assertEq(block.chainid, 999);
        (bool ok, bytes memory s) = cfg.usdc.staticcall(abi.encodeWithSignature("symbol()"));
        assertTrue(ok);
        assertEq(abi.decode(s, (string)), "USDC");
        (, bytes memory d) = cfg.usdc.staticcall(abi.encodeWithSignature("decimals()"));
        assertEq(abi.decode(d, (uint8)), 6);
    }

    function test_preflightPasses() public view {
        script.preflight(cfg);
    }

    function test_deployRefusesWhenADependencyIsMissing() public {
        cfg.coreWriter = address(0x1234); // no code there
        vm.expectRevert(abi.encodeWithSelector(DeployMainnet.NotLive.selector, "CoreWriter", address(0x1234)));
        script.deployWith(cfg, _owners());
    }

    function test_readThroughHealthSource() public {
        DeployMainnet.Out memory o = script.deployWith(cfg, _owners());
        PositionData memory p = o.suite.health.readFresh(address(0xBEEF), 0); // BTC
        assertEq(p.markPx, 60_027e8, "mark converted to 1e8");
        assertEq(p.szi, 0);
        assertEq(p.updatedAt, block.timestamp);
    }

    function test_deployPathAndVaultOrders() public {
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
        assertEq(address(o.orderBackend.factory()), address(o.vaults));
        assertEq(o.suite.sink.slicer(), address(o.suite.slicer));

        // a vault receives an IOC order through the real CoreWriter, rounded to BTC's lot
        address alice = makeAddr("alice");
        vm.prank(alice);
        address v = o.vaults.create();
        assertEq(v, o.vaults.predict(alice));
        PositionPc(cfg.positionPc).set(v, 0, 100000, 60_000e6, 0, 10, false); // 1 BTC long to reduce
        vm.prank(address(o.suite.sink));
        vm.expectEmit(true, false, false, false, v);
        emit OrderPlaced(0, false, 0, 0, true, 0);
        o.orderBackend.submit(Order(v, 0, false, 1, 12_345_678, true));

        // a wallet that is not a vault never receives orders
        vm.prank(address(o.suite.sink));
        vm.expectRevert(abi.encodeWithSelector(OrderSinkReal.NotVault.selector, alice));
        o.orderBackend.submit(Order(alice, 0, false, 1, 12_345_678, true));

        // only the current backend may place orders on a vault
        vm.expectRevert(VexlonVault.NotOrderBackend.selector);
        VexlonVault(payable(v)).placeOrder(0, true, 1, 1, false, 1);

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
}
