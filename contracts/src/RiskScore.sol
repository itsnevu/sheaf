// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {PositionData} from "./interfaces/IVexlon.sol";
import {HealthSource} from "./HealthSource.sol";
import {Rules} from "./Rules.sol";

/// View-only risk. No storage of its own, nothing that can fail but the reads.
///   distance  = |mark - liq| / mark in bps (0 if liq already crossed, 10000 if no liq)
///   risk      = 0 when distance >= HORIZON, else (HORIZON - distance) * 10000 / HORIZON
///   portfolio = notional-weighted mean of the open positions' risk
///   ranked    = open positions only, weakest first (higher risk, then larger notional,
///               then earlier asset). A closed position is never ranked.
contract RiskScore {
    uint256 public constant HORIZON = 3000; // 30% distance counts as zero risk

    HealthSource public immutable health;
    Rules public immutable rules;

    struct PositionRisk {
        uint32 asset;
        int256 szi;
        uint256 markPx;
        uint256 liqPx;
        uint256 notional;
        uint256 distanceBps;
        uint256 riskBps;
        uint256 freeMargin;
        uint256 marginUsed;
        uint64 updatedAt;
    }

    constructor(HealthSource h, Rules r) {
        health = h;
        rules = r;
    }

    function distanceBps(int256 szi, uint256 markPx, uint256 liqPx) public pure returns (uint256) {
        if (szi == 0 || liqPx == 0 || markPx == 0) return 10000;
        if (szi > 0) {
            if (liqPx >= markPx) return 0;
            return ((markPx - liqPx) * 10000) / markPx;
        }
        if (liqPx <= markPx) return 0;
        uint256 d = ((liqPx - markPx) * 10000) / markPx;
        return d > 10000 ? 10000 : d;
    }

    function riskOf(uint256 dist) public pure returns (uint256) {
        if (dist >= HORIZON) return 0;
        return ((HORIZON - dist) * 10000) / HORIZON;
    }

    function notionalOf(int256 szi, uint256 px) public pure returns (uint256) {
        uint256 a = szi >= 0 ? uint256(szi) : uint256(-szi);
        return (a * px) / 1e10;
    }

    function positionRisk(address user, uint32 asset) public view returns (PositionRisk memory r) {
        PositionData memory p = health.position(user, asset);
        r.asset = asset;
        r.szi = p.szi;
        r.markPx = p.markPx;
        r.liqPx = p.liqPx;
        r.notional = notionalOf(p.szi, p.markPx);
        r.distanceBps = distanceBps(p.szi, p.markPx, p.liqPx);
        r.riskBps = p.szi == 0 ? 0 : riskOf(r.distanceBps);
        r.freeMargin = p.accountValue > p.marginUsed ? p.accountValue - p.marginUsed : 0;
        r.marginUsed = p.marginUsed;
        r.updatedAt = p.updatedAt;
    }

    /// Open positions across the user's ruled markets, weakest first.
    function ranked(address user) public view returns (PositionRisk[] memory out) {
        uint32[] memory assets = rules.assetsOf(user);
        PositionRisk[] memory all = new PositionRisk[](assets.length);
        uint256 n;
        for (uint256 i; i < assets.length; ++i) {
            PositionRisk memory r = positionRisk(user, assets[i]);
            if (r.szi == 0) continue; // a closed position is never ranked
            // insertion sort, at most 8 entries
            uint256 j = n;
            while (j > 0 && _weaker(r, all[j - 1])) {
                all[j] = all[j - 1];
                --j;
            }
            all[j] = r;
            ++n;
        }
        out = new PositionRisk[](n);
        for (uint256 i; i < n; ++i) out[i] = all[i];
    }

    function _weaker(PositionRisk memory a, PositionRisk memory b) internal pure returns (bool) {
        if (a.riskBps != b.riskBps) return a.riskBps > b.riskBps;
        return a.notional > b.notional;
    }

    /// Combined score of all open positions plus gross and net exposure.
    function portfolio(address user) external view returns (uint256 scoreBps, int256 netExposure, uint256 grossExposure, uint256 openCount) {
        PositionRisk[] memory ps = ranked(user);
        uint256 weighted;
        for (uint256 i; i < ps.length; ++i) {
            weighted += ps[i].notional * ps[i].riskBps;
            grossExposure += ps[i].notional;
            netExposure += ps[i].szi > 0 ? int256(ps[i].notional) : -int256(ps[i].notional);
        }
        scoreBps = grossExposure == 0 ? 0 : weighted / grossExposure;
        openCount = ps.length;
    }
}
