// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {HealthSourceReal} from "../../src/real/HealthSourceReal.sol";
import {OrderSinkReal} from "../../src/real/OrderSinkReal.sol";
import {PositionData, Order} from "../../src/interfaces/IVexlon.sol";
import {PositionPc, MarkPc, PerpInfoPc, MarginPc, CoreWriterRecorder} from "../utils/L1ReadFixture.sol";
import {VaultFactory} from "../../src/real/VexlonVault.sol";

/// HealthSourceReal and OrderSinkReal against precompile stand-ins etched at the L1Read
/// addresses: unit conversion, liquidation price, vault-only orders, encoding and rounding.
contract RealBackendsTest is Test {
    address constant POS = 0x0000000000000000000000000000000000000800;
    address constant MARK = 0x0000000000000000000000000000000000000806;
    address constant INFO = 0x000000000000000000000000000000000000080a;
    address constant MARGIN = 0x000000000000000000000000000000000000080F;

    HealthSourceReal hs;
    address user = makeAddr("user");

    function setUp() public {
        vm.etch(POS, address(new PositionPc()).code);
        vm.etch(MARK, address(new MarkPc()).code);
        vm.etch(INFO, address(new PerpInfoPc()).code);
        vm.etch(MARGIN, address(new MarginPc()).code);
        hs = new HealthSourceReal(POS, MARK, INFO, MARGIN);
        // BTC perp 0: szDecimals 5, max leverage 40 -> mmr 1.25%
        PerpInfoPc(INFO).set(0, 5, 40);
        // mark 60,000.0 with (6 - 5) = 1 decimal -> raw 600000
        MarkPc(MARK).set(0, 600000);
    }

    function test_assetAboveMainDexRefused() public {
        vm.expectRevert(abi.encodeWithSelector(HealthSourceReal.UnsupportedAsset.selector, uint32(110000)));
        hs.position(user, 110000);
    }

    function test_crossLongConvertsUnitsAndLiq() public {
        // 1 BTC = 100000 at szDecimals 5; entry notional 60,000 USDC (1e6)
        PositionPc(POS).set(user, 0, 100000, 60_000e6, 0, 10, false);
        MarginPc(MARGIN).set(user, 10_000e6, 6_000e6, 60_000e6, -50_000e6);
        PositionData memory p = hs.position(user, 0);
        assertEq(p.szi, 1e8, "size to 1e8");
        assertEq(p.markPx, 60_000e8, "price to 1e8");
        assertEq(p.entryPx, 60_000e8);
        assertEq(p.accountValue, 10_000e6);
        assertEq(p.marginUsed, 6_000e6);
        assertEq(p.updatedAt, block.timestamp);
        // mmr 1.25% plus a 10% buffer = 1.37%: liq = (0 - 10000 + 60000) / (1 * (1 - 0.0137))
        assertEq(p.liqPx, uint256(50_000e6) * 1e14 / (1e8 * 9863));
    }

    function test_crossOtherLegsBufferErrsEarly() public {
        PositionPc(POS).set(user, 0, 100000, 60_000e6, 0, 10, false);
        MarginPc(MARGIN).set(user, 10_000e6, 6_000e6, 60_000e6, 0);
        uint256 alone = hs.position(user, 0).liqPx;
        MarginPc(MARGIN).set(user, 10_000e6, 9_000e6, 90_000e6, 0); // another 30k notional leg
        uint256 withOthers = hs.position(user, 0).liqPx;
        assertGt(withOthers, alone, "other legs' maintenance pulls liquidation closer");
    }

    function test_isolatedShort() public {
        // -0.5 BTC isolated, rawUsd = margin + entry notional = 3,000 + 30,000
        PositionPc(POS).set(user, 0, -50000, 30_000e6, 33_000e6, 10, true);
        MarginPc(MARGIN).set(user, 3_000e6, 3_000e6, 30_000e6, 33_000e6);
        PositionData memory p = hs.position(user, 0);
        assertEq(p.szi, -5e7);
        assertEq(p.liqPx, uint256(33_000e6) * 1e14 / (5e7 * 10137));
        assertGt(p.liqPx, p.markPx);
    }

    function test_flatAccount() public {
        MarginPc(MARGIN).set(user, 1_000e6, 0, 0, 1_000e6);
        PositionData memory p = hs.position(user, 0);
        assertEq(p.szi, 0);
        assertEq(p.liqPx, 0);
    }

    function test_missingPrecompileReverts() public {
        HealthSourceReal bad = new HealthSourceReal(address(0x1234), MARK, INFO, MARGIN);
        vm.expectRevert(abi.encodeWithSelector(HealthSourceReal.PrecompileFailed.selector, address(0x1234)));
        bad.position(user, 0);
    }

    // ------------------------------------------------------------ orders

    /// Backend bound to this test as its router, with a vault for `user`.
    function _orders() internal returns (CoreWriterRecorder cw, OrderSinkReal os, address v) {
        cw = new CoreWriterRecorder();
        os = new OrderSinkReal(INFO, MARK, POS);
        RouterStub r = new RouterStub(address(os));
        VaultFactory f = new VaultFactory(address(r), address(cw));
        os.bind(address(this), f);
        vm.prank(user);
        v = f.create();
    }

    function test_orderEncodingAndRounding() public {
        (CoreWriterRecorder cw, OrderSinkReal os, address v) = _orders();
        PositionPc(POS).set(v, 0, 100000, 60_000e6, 0, 10, false); // 1 BTC long to reduce
        // sell 0.123456789 BTC, limit 59,412.3456 -> lot 0.00001, 5 sig figs, round up for sells
        os.submit(Order(v, 0, false, 5_941_234_560_000, 12_345_678, true));
        assertEq(cw.lastAccount(), v, "acts on the user's own vault account");
        bytes memory a = cw.lastAction();
        assertEq(uint8(a[0]), 1, "version");
        assertEq(uint8(a[1]), 0);
        assertEq(uint8(a[2]), 0);
        assertEq(uint8(a[3]), 1, "limit order action");
        bytes memory body = new bytes(a.length - 4);
        for (uint256 i; i < body.length; ++i) body[i] = a[i + 4];
        (uint32 asset, bool isBuy, uint64 px, uint64 sz, bool ro, uint8 tif, uint128 cloid) =
            abi.decode(body, (uint32, bool, uint64, uint64, bool, uint8, uint128));
        assertEq(asset, 0);
        assertFalse(isBuy);
        assertEq(sz, 12_345_000, "rounded down to 5 size decimals");
        assertEq(px, 5_941_300_000_000, "5 significant figures, rounded toward passive");
        assertTrue(ro);
        assertEq(tif, 3, "IOC");
        assertEq(cloid, 1);
    }

    function test_roundingHelpers() public {
        OrderSinkReal os = new OrderSinkReal(address(2), address(3), address(4));
        assertEq(os.roundPrice(5_941_234_560_000, 5, true), 5_941_200_000_000, "buys round down");
        assertEq(os.roundPrice(5_941_234_560_000, 5, false), 5_941_300_000_000, "sells round up");
        assertEq(os.roundSize(99, 5), 0);
        assertEq(os.roundSize(123_456_789, 2), 123_000_000);
    }

    /// Exits that name no price (the user's flatten, unhedge without data) get mark +/- 5%,
    /// rounded to a valid tick, never 1 or uint64 max, which HyperCore would reject.
    function test_openEndedExitUsesMarkBand() public {
        (CoreWriterRecorder cw, OrderSinkReal os, address v) = _orders();
        MarkPc(MARK).set(0, 600270); // 60,027.0
        PositionPc(POS).set(v, 0, 100000, 60_000e6, 0, 10, false); // 1 BTC long
        os.submit(Order(v, 0, false, 1, 1e8, true)); // sell, open-ended
        assertEq(_px(cw.lastAction()), 57_026_000_000_00, "60,027.0 * 0.95 = 57,025.65 -> 57,026 (5 sig figs, sells round up)");
        PositionPc(POS).set(v, 0, -100000, 60_000e6, 0, 10, false); // now 1 BTC short
        os.submit(Order(v, 0, true, type(uint64).max, 1e8, true)); // buy, open-ended
        assertEq(_px(cw.lastAction()), 63_028_000_000_00, "60,027.0 * 1.05 = 63,028.35 -> 63,028 (buys round down)");
    }

    function _px(bytes memory a) internal pure returns (uint64 px) {
        bytes memory body = new bytes(a.length - 4);
        for (uint256 i; i < body.length; ++i) body[i] = a[i + 4];
        (,, px,,,,) = abi.decode(body, (uint32, bool, uint64, uint64, bool, uint8, uint128));
    }

    /// HyperCore drops a reduce-only order larger than anything it could reduce (the Slicer
    /// sends uint64 max for a full flatten), so the size is capped at the real position.
    function test_reduceOnlyCappedAtPosition() public {
        (CoreWriterRecorder cw, OrderSinkReal os, address v) = _orders();
        PositionPc(POS).set(v, 0, 17000, 10_000e6, 0, 10, false); // 0.17 BTC long
        os.submit(Order(v, 0, false, 5_700_000_000_000, type(uint64).max, true));
        assertEq(_sz(cw.lastAction()), 17_000_000, "exactly the 0.17 open, not uint64 max");
    }

    function test_reduceOnlyWithNothingToReduceSendsNothing() public {
        (CoreWriterRecorder cw, OrderSinkReal os, address v) = _orders();
        os.submit(Order(v, 0, false, 5_700_000_000_000, type(uint64).max, true)); // flat
        PositionPc(POS).set(v, 0, -17000, 10_000e6, 0, 10, false); // short: a sell cannot reduce it
        os.submit(Order(v, 0, false, 5_700_000_000_000, 1e8, true));
        assertEq(cw.calls(), 0);
    }

    function test_hedgeOpeningOrderNotCapped() public {
        (CoreWriterRecorder cw, OrderSinkReal os, address v) = _orders();
        os.submit(Order(v, 0, false, 5_700_000_000_000, 5e7, false)); // opens: not reduce-only
        assertEq(_sz(cw.lastAction()), 5e7);
    }

    function _sz(bytes memory a) internal pure returns (uint64 sz) {
        bytes memory body = new bytes(a.length - 4);
        for (uint256 i; i < body.length; ++i) body[i] = a[i + 4];
        (,,, sz,,,) = abi.decode(body, (uint32, bool, uint64, uint64, bool, uint8, uint128));
    }

    function test_dustOrderSkipped() public {
        (CoreWriterRecorder cw, OrderSinkReal os, address v) = _orders();
        os.submit(Order(v, 0, false, 1, 999, true)); // below one lot
        assertEq(cw.calls(), 0);
    }

    function test_onlyVaultsReceiveOrders() public {
        (CoreWriterRecorder cw, OrderSinkReal os,) = _orders();
        vm.expectRevert(abi.encodeWithSelector(OrderSinkReal.NotVault.selector, user));
        os.submit(Order(user, 0, false, 1, 12_345_678, true));
        assertEq(cw.calls(), 0);
    }

    function test_onlyRouterSubmits() public {
        (, OrderSinkReal os, address v) = _orders();
        vm.prank(makeAddr("stranger"));
        vm.expectRevert(OrderSinkReal.NotRouter.selector);
        os.submit(Order(v, 0, false, 1, 12_345_678, true));
    }

    function test_bindIsOneShot() public {
        (, OrderSinkReal os,) = _orders();
        vm.expectRevert(OrderSinkReal.AlreadyBound.selector);
        os.bind(address(this), VaultFactory(address(1)));
    }
}

/// Minimal OrderSink router: only `backend()` matters to a vault.
contract RouterStub {
    address public backend;

    constructor(address b) {
        backend = b;
    }

    function set(address b) external {
        backend = b;
    }
}
