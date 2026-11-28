// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// Units used everywhere in Vexlon:
///   size (szi)  signed, 1e8 decimals of the base asset
///   price       1e8 decimals (USD)
///   usd amount  1e6 decimals (USDC)
///   notional    |szi| * px / 1e10  -> USDC 1e6
///   bps         1e4 = 100%

library Act {
    uint8 internal constant ALERT = 1; // alert
    uint8 internal constant TRIM = 2; // partial reduce
    uint8 internal constant FLATTEN = 4; // staged close
    uint8 internal constant HEDGE = 8; // partial opposite leg on another market, auto-unhedge mandatory
    uint8 internal constant UNHEDGE = 16; // permission scope only
    uint8 internal constant ALL = ALERT | TRIM | FLATTEN | HEDGE;
    uint8 internal constant ALL_SCOPES = ALL | UNHEDGE;
    uint8 internal constant DEFAULT_ACTIONS = ALERT | TRIM;
}

enum Rigidity {
    LOOSE, // loose: every change applies instantly
    LOCKED // locked (default): tightening instant, loosening waits a 10 minute cooldown
}

struct Rule {
    uint16 alertBps; // distance to liquidation (bps of mark) at which the action fires
    uint16 trimBps;
    uint16 flattenBps;
    uint16 hedgeBps; // hedge fires at this distance (between trim and flatten)
    uint16 bandBps; // tolerance band: the action clears once distance >= threshold + band
    uint8 actions; // bitmask Act.*
    uint16 stepBps; // one slice, bps of the current position
    uint32 delay; // minimum delay between slices (seconds)
    uint16 dailySteps; // max steps per UTC day
    uint64 notionalCap; // total trim notional allowed (USDC 1e6)
    uint16 maxSlippageBps; // IOC limit price bound relative to mark
    uint32 hedgeAsset; // market of the hedge leg, must differ from the main market
    uint16 hedgeRatioBps; // max hedge notional relative to the main leg, <= 7000
    uint32 unhedgeAfter; // the hedge leg closes no later than this (seconds)
}

struct PositionData {
    int256 szi;
    uint256 entryPx;
    uint256 markPx;
    uint256 liqPx; // 0 = no relevant liquidation price
    uint256 marginUsed; // account, USDC 1e6
    uint256 accountValue; // account, USDC 1e6
    uint64 updatedAt;
}

struct Order {
    address account;
    uint32 asset;
    bool isBuy;
    uint64 limitPx;
    uint64 sz;
    bool reduceOnly;
}

/// Permanent read interface. Callers bind to the HealthSource router address forever.
interface IHealthSource {
    function position(address account, uint32 asset) external view returns (PositionData memory);
}

/// Permanent write interface. The only path an order can take toward the perp core.
/// It accepts IOC limit orders and nothing else: no withdraw, transfer or approval exists.
interface IOrderSink {
    function submit(Order calldata o) external;
}

interface IERC20 {
    function transfer(address to, uint256 v) external returns (bool);
    function transferFrom(address from, address to, uint256 v) external returns (bool);
    function balanceOf(address a) external view returns (uint256);
}
