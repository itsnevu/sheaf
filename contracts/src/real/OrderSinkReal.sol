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
/// This contract only checks the account is a vault and rounds size and price to the market's
/// lot and tick.
contract OrderSinkReal is IOrderSink {
    struct PerpInfo {
        string coin;
        uint32 marginTableId;
        uint8 szDecimals;
        uint8 maxLeverage;
        bool onlyIsolated;
    }

    address public immutable deployer;
    address public immutable perpInfoPc;
    address public router;
    VaultFactory public factory;
    uint128 public nonce;

    error NotRouter();
    error NotVault(address account);
    error PrecompileFailed();
    error AlreadyBound();

    constructor(address perpInfo_) {
        deployer = msg.sender;
        perpInfoPc = perpInfo_;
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
        uint64 sz = roundSize(o.sz, szd);
        if (sz == 0) return; // below the market's lot size: nothing to send
        uint64 px = roundPrice(o.limitPx, szd, o.isBuy);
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
