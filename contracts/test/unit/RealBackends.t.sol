// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {HealthSourceReal} from "../../src/real/HealthSourceReal.sol";
import {OrderSinkReal} from "../../src/real/OrderSinkReal.sol";
import {PositionData, Order} from "../../src/interfaces/IVexlon.sol";
import {PositionPc, MarkPc, PerpInfoPc, MarginPc, CoreWriterRecorder} from "../utils/L1ReadFixture.sol";

/// HealthSourceReal and OrderSinkReal against precompile stand-ins etched at the L1Read
/// addresses: unit conversion, liquidation price, order encoding and rounding.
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
        // liq = (0 - 10000 + 60000) / (1 * (1 - 0.0125)) = 50,632.91
        assertEq(p.liqPx, uint256(50_000e6) * 1e14 / (1e8 * 9875));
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
        assertEq(p.liqPx, uint256(33_000e6) * 1e14 / (5e7 * 10125));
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

    function test_orderEncodingAndRounding() public {
        CoreWriterRecorder cw = new CoreWriterRecorder();
        OrderSinkReal os = new OrderSinkReal(address(cw), INFO);
        os.bindRouter(address(this));
        // sell 0.123456789 BTC, limit 59,412.3456 -> lot 0.00001, 5 sig figs, round up for sells
        os.submit(Order(user, 0, false, 5_941_234_560_000, 12_345_678, true));
        assertEq(cw.lastAccount(), user, "acts on the user's own account");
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
        OrderSinkReal os = new OrderSinkReal(address(1), address(2));
        assertEq(os.roundPrice(5_941_234_560_000, 5, true), 5_941_200_000_000, "buys round down");
        assertEq(os.roundPrice(5_941_234_560_000, 5, false), 5_941_300_000_000, "sells round up");
        assertEq(os.roundPrice(type(uint64).max, 5, true), type(uint64).max, "open exit limit kept");
        assertEq(os.roundSize(99, 5), 0);
        assertEq(os.roundSize(123_456_789, 2), 123_000_000);
    }

    function test_dustOrderSkipped() public {
        CoreWriterRecorder cw = new CoreWriterRecorder();
        OrderSinkReal os = new OrderSinkReal(address(cw), INFO);
        os.bindRouter(address(this));
        os.submit(Order(user, 0, false, 1, 999, true)); // below one lot
        assertEq(cw.calls(), 0);
    }
}
