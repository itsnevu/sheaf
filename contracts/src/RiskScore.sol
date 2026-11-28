// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {PositionData} from "./interfaces/IVexlon.sol";
import {HealthSource} from "./HealthSource.sol";

/// View-only risk of a single position.
///   distance = |mark - liq| / mark in bps (0 if liq already crossed, 10000 if no liq)
///   risk     = 0 when distance >= HORIZON, else (HORIZON - distance) * 10000 / HORIZON
contract RiskScore {
    uint256 public constant HORIZON = 3000; // 30% distance counts as zero risk

    HealthSource public immutable health;

    struct PositionRisk {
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

    constructor(HealthSource h) {
        health = h;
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

    function positionRisk(address user, uint32 asset) external view returns (PositionRisk memory r) {
        PositionData memory p = health.position(user, asset);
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
}
