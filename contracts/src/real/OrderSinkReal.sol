// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IOrderSink, Order} from "../interfaces/IVexlon.sol";
import {VexlonVault, VaultFactory} from "./VexlonVault.sol";

/// Real order backend on HyperEVM. Only the OrderSink router may call it.
///
/// HyperEVM's CoreWriter acts only on its caller's own HyperCore account, so every order goes
/// to the user's VexlonVault, which builds the CoreWriter limit-order action itself:
///   bytes1(0x01) version | bytes3(0x000001) action id | abi.encode(asset, isBuy, limitPx, sz,
///   reduceOnly, tif, cloid), with limitPx and sz as 1e8 * human value, tif 3 = IOC.
/// This contract checks the account is a vault, rounds size and price to the market's lot and
/// tick, and makes exits concrete, because HyperCore silently drops orders it cannot place:
///   - an open-ended exit limit (1 or uint64 max) becomes mark +/- EXIT_BAND;
///   - a reduce-only size is capped at the vault's real position on that market (the Slicer
///     sends uint64 max for a full flatten); with nothing to reduce, no order is sent.
contract OrderSinkReal is IOrderSink {
    struct PerpInfo {
        string coin;
        uint32 marginTableId;
        uint8 szDecimals;
        uint8 maxLeverage;
        bool onlyIsolated;
    }

    uint256 public constant EXIT_BAND_BPS = 500; // 5% through mark for open-ended exits

    address public immutable deployer;
    address public immutable perpInfoPc;
    address public immutable markPxPc;
    address public immutable positionPc;
    address public router;
    VaultFactory public factory;
    uint128 public nonce;

    error NotRouter();
    error NotVault(address account);
    error PrecompileFailed();
    error AlreadyBound();

    constructor(address perpInfo_, address markPx_, address position_) {
        deployer = msg.sender;
        perpInfoPc = perpInfo_;
        markPxPc = markPx_;
        positionPc = position_;
    }

    /// One-shot: the deployer binds the OrderSink router this backend serves and the factory
    /// whose vaults it may send orders to.
    function bind(address router_, VaultFactory factory_) external {
        if (msg.sender != deployer || router != address(0) || router_ == address(0) || address(factory_) == address(0)) {
            revert AlreadyBound();
        }
        router = router_;
        factory = factory_;
    }

    function submit(Order calldata o) external override {
        if (msg.sender != router || router == address(0)) revert NotRouter();
        if (!factory.isVault(o.account)) revert NotVault(o.account);
        uint8 szd = _szDecimals(o.asset);
        uint64 sz = o.sz;
        if (o.reduceOnly) {
            uint64 open = reducible(o.account, o.asset, szd, o.isBuy);
            if (sz > open) sz = open;
        }
        sz = roundSize(sz, szd);
        if (sz == 0) return; // below the market's lot size: nothing to send
        uint64 limit = o.limitPx;
        if (limit <= 1 || limit == type(uint64).max) limit = exitLimit(o.asset, szd, o.isBuy);
        uint64 px = roundPrice(limit, szd, o.isBuy);
        nonce += 1;
        VexlonVault(payable(o.account)).placeOrder(o.asset, o.isBuy, px, sz, o.reduceOnly, nonce);
    }

    /// Size in 1e8 units rounded down to the market's lot (szDecimals).
    function roundSize(uint64 sz1e8, uint8 szd) public pure returns (uint64) {
        uint64 lot = uint64(10 ** (8 - szd));
        return sz1e8 - (sz1e8 % lot);
    }

    /// Price in 1e8 units to at most 5 significant figures and (6 - szDecimals) decimals.
    /// Rounded toward the passive side (buy down, sell up) so the order never crosses
    /// further than the slippage bound the rule allows.
    function roundPrice(uint64 px1e8, uint8 szd, bool isBuy) public pure returns (uint64) {
        uint256 step = 10 ** (2 + szd); // max decimals for perps: 6 - szDecimals
        uint256 digits;
        for (uint256 v = px1e8; v > 0; v /= 10) ++digits;
        if (digits > 5 + 8) digits = 13;
        uint256 sig = digits > 5 ? 10 ** (digits - 5) : 1; // 5 significant figures
        if (sig > step) step = sig;
        uint256 down = px1e8 - (px1e8 % step);
        if (isBuy || down == px1e8) return uint64(down);
        return uint64(down + step);
    }

    /// Mark +/- EXIT_BAND_BPS in 1e8, the limit for an exit that names no price.
    function exitLimit(uint32 asset, uint8 szd, bool isBuy) public view returns (uint64) {
        (bool ok, bytes memory out) = markPxPc.staticcall(abi.encode(asset));
        if (!ok || out.length == 0) revert PrecompileFailed();
        uint256 mark = uint256(abi.decode(out, (uint64))) * 10 ** (2 + szd);
        if (mark == 0) revert PrecompileFailed();
        uint256 px = isBuy ? mark * (10000 + EXIT_BAND_BPS) / 10000 : mark * (10000 - EXIT_BAND_BPS) / 10000;
        return px > type(uint64).max ? type(uint64).max - 1 : uint64(px);
    }

    /// Size in 1e8 that a reduce-only order in direction `isBuy` can close: a buy closes a
    /// short, a sell closes a long. Zero when the position is flat or on the other side.
    function reducible(address account, uint32 asset, uint8 szd, bool isBuy) public view returns (uint64) {
        if (asset > type(uint16).max) revert PrecompileFailed();
        (bool ok, bytes memory out) = positionPc.staticcall(abi.encode(account, uint16(asset)));
        if (!ok || out.length == 0) revert PrecompileFailed();
        (int64 szi) = abi.decode(out, (int64));
        if (szi == 0 || (szi < 0) != isBuy) return 0;
        uint256 a = uint256(uint64(szi < 0 ? -szi : szi)) * 10 ** (8 - szd);
        return a > type(uint64).max ? type(uint64).max : uint64(a);
    }

    function _szDecimals(uint32 asset) internal view returns (uint8) {
        (bool ok, bytes memory out) = perpInfoPc.staticcall(abi.encode(asset));
        if (!ok || out.length == 0) revert PrecompileFailed();
        return abi.decode(out, (PerpInfo)).szDecimals;
    }
}
