// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IHealthSource, PositionData} from "../interfaces/IVexlon.sol";

/// Real health backend over HyperEVM's HyperCore read precompiles (L1Read layout, 0x800 range):
///   position(address user, uint16 perp)            -> (int64 szi, uint64 entryNtl, int64 isolatedRawUsd, uint32 leverage, bool isIsolated)
///   markPx(uint32 perp)                            -> uint64, price with (6 - szDecimals) decimals
///   perpAssetInfo(uint32 perp)                     -> (string coin, uint32 marginTableId, uint8 szDecimals, uint8 maxLeverage, bool onlyIsolated)
///   accountMarginSummary(uint32 dex, address user) -> (int64 accountValue, uint64 marginUsed, uint64 ntlPos, int64 rawUsd)
///
/// The account read is the user's VexlonVault, which owns the HyperCore position.
///
/// ASSUMPTIONS (see MAINNET_STATUS.md):
///   1. Layout verified live on HyperEVM mainnet (chain 999). Addresses are constructor
///      arguments.
///   2. A read returns HyperCore state as of the current EVM block, so a successful read is
///      stamped with block.timestamp.
///   3. Liquidation price is computed, not read. Maintenance margin is 1 / (2 * maxLeverage)
///      of notional at the base tier, plus a 10% buffer on every leg. In cross margin the other
///      legs' maintenance is approximated with this asset's rate. HyperCore's higher margin
///      tiers for very large positions are not modelled, so above the first tier the estimate
///      can land after the real liquidation price.
contract HealthSourceReal is IHealthSource {
    address public immutable positionPc;
    address public immutable markPxPc;
    address public immutable perpInfoPc;
    address public immutable marginSummaryPc;

    struct L1Position {
        int64 szi;
        uint64 entryNtl;
        int64 isolatedRawUsd;
        uint32 leverage;
        bool isIsolated;
    }

    struct PerpInfo {
        string coin;
        uint32 marginTableId;
        uint8 szDecimals;
        uint8 maxLeverage;
        bool onlyIsolated;
    }

    struct MarginSummary {
        int64 accountValue;
        uint64 marginUsed;
        uint64 ntlPos;
        int64 rawUsd;
    }

    error PrecompileFailed(address pc);
    error NoCode(address pc);
    error UnsupportedAsset(uint32 asset);

    constructor(address position_, address markPx_, address perpInfo_, address marginSummary_) {
        positionPc = position_;
        markPxPc = markPx_;
        perpInfoPc = perpInfo_;
        marginSummaryPc = marginSummary_;
    }

    function _call(address pc, bytes memory input) internal view returns (bytes memory out) {
        bool ok;
        (ok, out) = pc.staticcall(input);
        if (!ok || out.length == 0) revert PrecompileFailed(pc);
    }

    function position(address account, uint32 asset) external view override returns (PositionData memory p) {
        // the position precompile takes a uint16 index on the main perp dex
        if (asset > type(uint16).max) revert UnsupportedAsset(asset);
        PerpInfo memory info = abi.decode(_call(perpInfoPc, abi.encode(asset)), (PerpInfo));
        L1Position memory lp = abi.decode(_call(positionPc, abi.encode(account, uint16(asset))), (L1Position));
        uint64 rawMark = abi.decode(_call(markPxPc, abi.encode(asset)), (uint64));
        MarginSummary memory ms = abi.decode(_call(marginSummaryPc, abi.encode(uint32(0), account)), (MarginSummary));

        uint8 szd = info.szDecimals;
        p.szi = int256(lp.szi) * int256(10 ** (8 - szd));
        p.markPx = uint256(rawMark) * 10 ** (2 + szd);
        uint256 absSz = p.szi >= 0 ? uint256(p.szi) : uint256(-p.szi);
        p.entryPx = absSz == 0 ? 0 : uint256(lp.entryNtl) * 1e10 / absSz;
        p.accountValue = ms.accountValue > 0 ? uint256(int256(ms.accountValue)) : 0;
        p.marginUsed = ms.marginUsed;
        p.updatedAt = uint64(block.timestamp);
        if (absSz == 0 || info.maxLeverage == 0) return p;

        // 10% buffer on this leg too, so the computed liquidation price lands before the real one
        uint256 mmrBps = 10000 * 11 / (20 * uint256(info.maxLeverage));
        uint256 ntl = absSz * p.markPx / 1e10;
        if (lp.isIsolated) {
            p.liqPx = liqIsolated(p.szi, p.markPx, int256(lp.isolatedRawUsd), mmrBps);
        } else {
            uint256 others = ms.ntlPos > ntl ? ms.ntlPos - ntl : 0;
            uint256 mmOthers = others * mmrBps / 10000;
            p.liqPx = liqCross(p.szi, p.markPx, int256(p.accountValue), mmOthers, mmrBps);
        }
    }

    /// Price where account value equals maintenance margin, other legs held at mark.
    function liqCross(int256 s, uint256 m, int256 av, uint256 mmOthers, uint256 mmrBps) public pure returns (uint256) {
        uint256 a = s >= 0 ? uint256(s) : uint256(-s);
        int256 sm = int256(a * m / 1e10);
        if (s > 0) {
            int256 num = int256(mmOthers) - av + sm;
            if (num <= 0) return 0;
            return uint256(num) * 1e14 / (a * (10000 - mmrBps));
        }
        int256 num2 = av - int256(mmOthers) + sm;
        if (num2 <= 0) return 0;
        return uint256(num2) * 1e14 / (a * (10000 + mmrBps));
    }

    /// Isolated: rawUsd + s * p = |s| * p * mmr.
    function liqIsolated(int256 s, uint256, int256 rawUsd, uint256 mmrBps) public pure returns (uint256) {
        uint256 a = s >= 0 ? uint256(s) : uint256(-s);
        if (s > 0) {
            if (rawUsd >= 0) return 0;
            return uint256(-rawUsd) * 1e14 / (a * (10000 - mmrBps));
        }
        if (rawUsd <= 0) return 0;
        return uint256(rawUsd) * 1e14 / (a * (10000 + mmrBps));
    }
}
