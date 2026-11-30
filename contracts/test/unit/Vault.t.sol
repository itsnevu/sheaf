// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {VexlonVault, VaultFactory} from "../../src/real/VexlonVault.sol";
import {HealthSourceReal} from "../../src/real/HealthSourceReal.sol";
import {OrderSinkReal} from "../../src/real/OrderSinkReal.sol";
import {Slicer} from "../../src/Slicer.sol";
import {MockUSDC} from "../../src/mocks/MockUSDC.sol";
import {IERC20} from "../../src/interfaces/IVexlon.sol";
import {VexlonDeploy, Suite} from "../../script/VexlonDeploy.sol";
import {PositionPc, MarkPc, PerpInfoPc, MarginPc, CoreWriterRecorder} from "../utils/L1ReadFixture.sol";
import {RouterStub} from "./RealBackends.t.sol";

contract Target {
    uint256 public last;

    function hit(uint256 x) external payable returns (uint256) {
        last = x;
        return x * 2;
    }

    function boom() external pure {
        revert("boom");
    }
}

/// VexlonVault: the user's own HyperCore account on HyperEVM.
contract VaultTest is Test {
    address constant POS = 0x0000000000000000000000000000000000000800;
    address constant MARK = 0x0000000000000000000000000000000000000806;
    address constant INFO = 0x000000000000000000000000000000000000080a;
    address constant MARGIN = 0x000000000000000000000000000000000000080F;

    address owner = makeAddr("owner");
    address stranger = makeAddr("stranger");
    CoreWriterRecorder cw;
    RouterStub router;
    VaultFactory factory;
    VexlonVault vault;

    function setUp() public {
        cw = new CoreWriterRecorder();
        router = new RouterStub(address(this)); // this test plays the order backend
        factory = new VaultFactory(address(router), address(cw));
        vm.prank(owner);
        vault = VexlonVault(payable(factory.create()));
    }

    function test_factoryOneVaultPerOwnerAtPredictedAddress() public {
        assertEq(address(vault), factory.predict(owner));
        assertEq(factory.vaultOf(owner), address(vault));
        assertTrue(factory.isVault(address(vault)));
        assertFalse(factory.isVault(owner));
        assertEq(vault.owner(), owner);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(VaultFactory.VaultExists.selector, address(vault)));
        factory.create();
    }

    function test_execOwnerOnlyAndBubblesReverts() public {
        Target t = new Target();
        vm.deal(address(vault), 1 ether);
        vm.prank(owner);
        bytes memory out = vault.exec(address(t), 0.5 ether, abi.encodeCall(Target.hit, (21)));
        assertEq(abi.decode(out, (uint256)), 42);
        assertEq(address(t).balance, 0.5 ether);

        vm.prank(owner);
        vm.expectRevert(bytes("boom"));
        vault.exec(address(t), 0, abi.encodeCall(Target.boom, ()));

        vm.prank(stranger);
        vm.expectRevert(VexlonVault.NotOwner.selector);
        vault.exec(address(t), 0, abi.encodeCall(Target.hit, (1)));
    }

    function test_coreActionOwnerOnly() public {
        bytes memory usdClassTransfer = abi.encodePacked(bytes4(0x01000007), abi.encode(uint64(100e6), true));
        vm.prank(owner);
        vault.coreAction(usdClassTransfer);
        assertEq(cw.lastAccount(), address(vault));
        assertEq(cw.lastAction(), usdClassTransfer);

        vm.prank(stranger);
        vm.expectRevert(VexlonVault.NotOwner.selector);
        vault.coreAction(usdClassTransfer);
    }

    function test_placeOrderIsAlwaysAnIocLimitOrder() public {
        vault.placeOrder(0, true, 60_000e8, 1e8, false, 7);
        bytes memory a = cw.lastAction();
        assertEq(bytes4(a[0]) | (bytes4(a[1]) >> 8) | (bytes4(a[2]) >> 16) | (bytes4(a[3]) >> 24), bytes4(0x01000001));
        bytes memory body = new bytes(a.length - 4);
        for (uint256 i; i < body.length; ++i) body[i] = a[i + 4];
        (,,,,, uint8 tif, uint128 cloid) = abi.decode(body, (uint32, bool, uint64, uint64, bool, uint8, uint128));
        assertEq(tif, 3);
        assertEq(cloid, 7);
    }

    function test_placeOrderOnlyFromPinnedBackend() public {
        assertEq(vault.orderBackend(), address(this), "pinned at creation");
        vm.prank(owner); // not even the owner: owner trades through coreAction
        vm.expectRevert(VexlonVault.NotOrderBackend.selector);
        vault.placeOrder(0, true, 1, 1, false, 1);

        // admin swaps the router's backend: the vault does not follow on its own
        address next = makeAddr("nextBackend");
        router.set(next);
        vm.prank(next);
        vm.expectRevert(VexlonVault.NotOrderBackend.selector);
        vault.placeOrder(0, true, 1, 1, false, 1);

        // a stranger cannot opt the vault in
        vm.prank(stranger);
        vm.expectRevert(VexlonVault.NotOwner.selector);
        vault.acceptBackend();

        // only after the owner accepts does the new backend reach the vault, and the old one stops
        vm.prank(owner);
        vault.acceptBackend();
        assertEq(vault.orderBackend(), next);
        vm.prank(next);
        vault.placeOrder(0, true, 1, 1, false, 1);
        assertEq(cw.calls(), 1);
        vm.expectRevert(VexlonVault.NotOrderBackend.selector);
        vault.placeOrder(0, true, 1, 1, false, 1);
    }

    /// End to end on the real backends: the vault owner's own flatten goes Slicer ->
    /// OrderSink -> OrderSinkReal -> vault -> CoreWriter as a reduce-only order.
    function test_ownerFlattenReachesCoreWriterThroughVault() public {
        vm.etch(POS, address(new PositionPc()).code);
        vm.etch(MARK, address(new MarkPc()).code);
        vm.etch(INFO, address(new PerpInfoPc()).code);
        vm.etch(MARGIN, address(new MarginPc()).code);
        PerpInfoPc(INFO).set(0, 5, 40);
        MarkPc(MARK).set(0, 600000);

        HealthSourceReal hs = new HealthSourceReal(POS, MARK, INFO, MARGIN);
        OrderSinkReal os = new OrderSinkReal(INFO, MARK);
        Suite memory s = VexlonDeploy.deploy(address(this), IERC20(address(new MockUSDC())), address(hs), address(os));
        VaultFactory f = new VaultFactory(address(s.sink), address(cw));
        os.bind(address(s.sink), f);
        VexlonDeploy.listDefaultMarkets(s.markets);

        vm.prank(owner);
        address v = f.create();
        PositionPc(POS).set(v, 0, 100000, 60_000e6, 0, 10, false); // 1 BTC long on the vault
        MarginPc(MARGIN).set(v, 10_000e6, 6_000e6, 60_000e6, -50_000e6);

        vm.prank(owner);
        VexlonVault(payable(v)).exec(address(s.slicer), 0, abi.encodeCall(Slicer.flatten, (uint32(0), uint16(10000), uint64(0), true)));

        assertEq(cw.lastAccount(), v);
        bytes memory a = cw.lastAction();
        bytes memory body = new bytes(a.length - 4);
        for (uint256 i; i < body.length; ++i) body[i] = a[i + 4];
        (uint32 asset, bool isBuy,, uint64 sz, bool ro,,) =
            abi.decode(body, (uint32, bool, uint64, uint64, bool, uint8, uint128));
        assertEq(asset, 0);
        assertFalse(isBuy, "closing a long sells");
        // a full flatten sends an open-ended size; reduce-only caps it at the position
        assertEq(sz, os.roundSize(type(uint64).max, 5), "open-ended size, rounded to the lot");
        assertTrue(ro, "reduce-only");
    }
}
