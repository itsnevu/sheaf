// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IOrderSink, Order} from "../interfaces/IVexlon.sol";

/// ElysiumCoreWriter as documented by Kinetiq: a contract binds a HyperCore trading account
/// once, names a registrar, and emits order intents; the keeper lane signs each intent as the
/// account's trade-only API agent. HyperCore itself forbids that agent from withdrawing.
///
/// ASSUMED interface until the ABI is published (see MAINNET_STATUS.md). The action payload
/// uses HyperCore's published CoreWriter limit-order layout:
///   bytes1(0x01) version | bytes3(0x000001) action id | abi.encode(asset, isBuy, limitPx, sz,
///   reduceOnly, tif, cloid), with limitPx and sz as 1e8 * human value, tif 3 = IOC.
interface IElysiumCoreWriter {
    function sendRawAction(address account, bytes calldata action) external;
}

/// Real order backend. Only the OrderSink router may call it.
contract OrderSinkReal is IOrderSink {
    struct PerpInfo {
        string coin;
        uint32 marginTableId;
        uint8 szDecimals;
        uint8 maxLeverage;
        bool onlyIsolated;
    }

    uint8 public constant TIF_IOC = 3;
    uint24 public constant ACTION_LIMIT_ORDER = 1;

    address public immutable deployer;
    address public router;
    IElysiumCoreWriter public immutable coreWriter;
    address public immutable perpInfoPc;
    uint128 public nonce;

    error NotRouter();
    error PrecompileFailed();
    error AlreadyBound();

    constructor(address coreWriter_, address perpInfo_) {
        deployer = msg.sender;
        coreWriter = IElysiumCoreWriter(coreWriter_);
        perpInfoPc = perpInfo_;
    }

    /// One-shot: the deployer binds the OrderSink router this backend serves.
    function bindRouter(address router_) external {
        if (msg.sender != deployer || router != address(0) || router_ == address(0)) revert AlreadyBound();
        router = router_;
    }

    function submit(Order calldata o) external override {
        if (msg.sender != router || router == address(0)) revert NotRouter();
        uint8 szd = _szDecimals(o.asset);
        uint64 sz = roundSize(o.sz, szd);
        if (sz == 0) return; // below the market's lot size: nothing to send
        uint64 px = roundPrice(o.limitPx, szd, o.isBuy);
        nonce += 1;
        coreWriter.sendRawAction(o.account, encode(o.asset, o.isBuy, px, sz, o.reduceOnly, nonce));
    }

    function encode(uint32 asset, bool isBuy, uint64 limitPx, uint64 sz, bool reduceOnly, uint128 cloid)
        public
        pure
        returns (bytes memory)
    {
        return abi.encodePacked(
            uint8(1), ACTION_LIMIT_ORDER, abi.encode(asset, isBuy, limitPx, sz, reduceOnly, TIF_IOC, cloid)
        );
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
        if (px1e8 == type(uint64).max || px1e8 <= 1) return px1e8; // open-ended exit limits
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

    function _szDecimals(uint32 asset) internal view returns (uint8) {
        (bool ok, bytes memory out) = perpInfoPc.staticcall(abi.encode(asset));
        if (!ok || out.length == 0) revert PrecompileFailed();
        return abi.decode(out, (PerpInfo)).szDecimals;
    }
}
