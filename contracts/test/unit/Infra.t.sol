// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Base} from "../utils/Base.sol";
import {Timelocked} from "../../src/lib/Timelocked.sol";
import {HealthSource, PrecompileHealthBackend} from "../../src/HealthSource.sol";
import {OrderSink, CoreWriterOrderBackend} from "../../src/OrderSink.sol";
import {MarketRegistry} from "../../src/MarketRegistry.sol";
import {FeeEscrow} from "../../src/FeeEscrow.sol";
import {Permission} from "../../src/Permission.sol";
import {MockCore} from "../../src/mocks/MockCore.sol";
import {Order, Act, PositionData} from "../../src/interfaces/IVexlon.sol";

contract HealthSourceTest is Base {
    function test_freshRead() public {
        _onboard(user, BTC, 10_000e6, 1e8, 0);
        PositionData memory p = health.readFresh(user, BTC);
        assertEq(p.szi, 1e8);
        assertEq(p.markPx, 60_000e8);
        assertGt(p.liqPx, 0);
    }

    function test_staleRefused() public {
        core.setStaleBy(4);
        vm.expectRevert();
        health.readFresh(user, BTC);
        core.setStaleBy(3);
        health.readFresh(user, BTC); // exactly 3s is still fresh
    }

    function test_noMarkRefused() public {
        vm.expectRevert();
        health.readFresh(user, 77);
    }

    function test_flagNeeds48hAndAddressStays() public {
        PrecompileHealthBackend real = new PrecompileHealthBackend();
        address before = address(health);
        health.queueFlag(true, address(real));
        vm.expectRevert();
        health.applyFlag();
        _skip(48 hours - 1);
        vm.expectRevert();
        health.applyFlag();
        _skip(1);
        health.applyFlag();
        assertTrue(health.useReal());
        assertEq(address(health.backend()), address(real));
        assertEq(address(health), before);
        vm.expectRevert(PrecompileHealthBackend.NotLive.selector);
        health.position(user, BTC);
    }

    function test_adminOnlyAndTransfer() public {
        vm.prank(stranger);
        vm.expectRevert(Timelocked.NotAdmin.selector);
        health.queueFlag(false, address(0));
        health.queueFlag(false, address(0));
        health.cancelFlag();
        vm.expectRevert(Timelocked.NothingQueued.selector);
        health.applyFlag();
        vm.expectRevert(Timelocked.ZeroAddress.selector);
        health.queueFlag(true, address(0));
        health.proposeAdmin(stranger);
        vm.prank(stranger);
        health.acceptAdmin();
        assertEq(health.admin(), stranger);
    }
}

contract OrderSinkTest is Base {
    function test_onlySlicer() public {
        vm.expectRevert(OrderSink.NotSlicer.selector);
        sink.submit(Order(user, BTC, false, 1, 1, true));
        vm.prank(keeper);
        vm.expectRevert(OrderSink.NotSlicer.selector);
        sink.submit(Order(user, BTC, false, 1, 1, true));
    }

    function test_bindOnce() public {
        vm.expectRevert(OrderSink.SlicerAlreadyBound.selector);
        sink.bindSlicer(address(this));
    }

    function test_slicerSubmits() public {
        _onboard(user, BTC, 10_000e6, 1e8, 0);
        vm.prank(address(slicer));
        sink.submit(Order(user, BTC, false, 1, 5e7, true));
        assertEq(_szi(user, BTC), 5e7);
    }

    function test_emptyOrder() public {
        vm.prank(address(slicer));
        vm.expectRevert(OrderSink.EmptyOrder.selector);
        sink.submit(Order(user, BTC, false, 1, 0, true));
    }

    function test_coreRequiresAgentApproval() public {
        vm.startPrank(user);
        core.faucetMargin(10_000e6);
        core.openPosition(BTC, 1e8);
        vm.stopPrank();
        vm.prank(address(slicer));
        vm.expectRevert(MockCore.AgentNotApproved.selector);
        sink.submit(Order(user, BTC, false, 1, 1e7, true));
    }

    function test_realBackendStub() public {
        CoreWriterOrderBackend real = new CoreWriterOrderBackend(address(sink));
        vm.expectRevert(CoreWriterOrderBackend.NotRouter.selector);
        real.submit(Order(user, BTC, false, 1, 1, true));
        sink.queueFlag(true, address(real));
        _skip(48 hours);
        sink.applyFlag();
        vm.prank(address(slicer));
        vm.expectRevert(CoreWriterOrderBackend.NotLive.selector);
        sink.submit(Order(user, BTC, false, 1, 1, true));
    }
}

contract MarketRegistryTest is Base {
    function test_listed() public view {
        assertTrue(markets.isEnabled(BTC));
        assertEq(markets.market(BTC).maxLeverage, 40);
        assertEq(markets.count(), 4);
    }

    function test_onlyStricter() public {
        vm.expectRevert(MarketRegistry.NotStricter.selector);
        markets.tighten(BTC, 6_000_000e6, 40);
        markets.tighten(BTC, 1_000_000e6, 20);
        assertEq(markets.market(BTC).maxNotional, 1_000_000e6);
    }

    function test_access() public {
        markets.disable(SOL);
        assertFalse(markets.isEnabled(SOL));
        vm.prank(stranger);
        vm.expectRevert(MarketRegistry.NotAdmin.selector);
        markets.list(9, "X", 1, 1);
        vm.expectRevert(MarketRegistry.AlreadyListed.selector);
        markets.list(BTC, "BTC", 1, 1);
        vm.expectRevert(MarketRegistry.BadParams.selector);
        markets.list(9, "X", 1, 51);
    }
}

contract PermissionTest is Base {
    function test_grantScopeRevoke() public {
        vm.prank(user);
        perms.grant(keeper, Act.TRIM | Act.ALERT, 0);
        assertTrue(perms.isAllowed(user, keeper, Act.TRIM));
        assertFalse(perms.isAllowed(user, keeper, Act.FLATTEN));
        assertTrue(perms.isAllowed(user, user, Act.FLATTEN));
        vm.prank(user);
        perms.revoke(keeper);
        assertFalse(perms.isAllowed(user, keeper, Act.TRIM));
        assertEq(perms.agentsOf(user).length, 0);
    }

    function test_expiry() public {
        vm.prank(user);
        perms.grant(keeper, Act.TRIM, uint64(_now() + 100));
        _skip(101);
        assertFalse(perms.isAllowed(user, keeper, Act.TRIM));
    }

    function test_badScopesAndCap() public {
        vm.startPrank(user);
        vm.expectRevert(Permission.BadScopes.selector);
        perms.grant(keeper, 0, 0);
        vm.expectRevert(Permission.BadScopes.selector);
        perms.grant(keeper, 8, 0);
        vm.expectRevert(Permission.BadScopes.selector);
        perms.grant(user, 1, 0);
        for (uint160 i = 1; i <= 8; ++i) perms.grant(address(i), 1, 0);
        vm.expectRevert(Permission.TooManyAgents.selector);
        perms.grant(address(99), 1, 0);
        vm.stopPrank();
    }
}

contract FeeEscrowTest is Base {
    function test_depositWithdraw() public {
        usdc.mint(user, 5e6);
        vm.startPrank(user);
        usdc.approve(address(fees), 5e6);
        fees.deposit(5e6);
        fees.withdraw(2e6);
        vm.stopPrank();
        assertEq(fees.balanceOf(user), 3e6);
        assertEq(usdc.balanceOf(address(fees)), fees.totalBalance());
    }

    function test_onlySlicerCharges() public {
        vm.expectRevert(FeeEscrow.NotSlicer.selector);
        fees.charge(user, keeper);
    }

    function test_chargeRevertsWhenEmpty() public {
        vm.prank(address(slicer));
        vm.expectRevert(abi.encodeWithSelector(FeeEscrow.InsufficientFee.selector, 0, 100_000));
        fees.charge(user, keeper);
    }

    function test_chargePaysKeeper() public {
        _onboard(user, BTC, 0, 0, 1e6);
        vm.prank(address(slicer));
        fees.charge(user, keeper);
        assertEq(usdc.balanceOf(keeper), 100_000);
        assertEq(fees.balanceOf(user), 900_000);
    }

    function test_overWithdraw() public {
        vm.prank(user);
        vm.expectRevert();
        fees.withdraw(1);
    }
}
