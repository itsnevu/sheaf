// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Rule, PositionData, Order, Act} from "./interfaces/IVexlon.sol";
import {Rules} from "./Rules.sol";
import {Permission} from "./Permission.sol";
import {HealthSource} from "./HealthSource.sol";
import {OrderSink} from "./OrderSink.sol";
import {FeeEscrow} from "./FeeEscrow.sol";
import {MarketRegistry} from "./MarketRegistry.sol";
import {RiskScore} from "./RiskScore.sol";

/// The slice primitive: slice(size, step, delay). Each call executes at most one paced
/// slice, so no protection ever depends on reacting inside a single block.
/// This is the only contract allowed to call OrderSink.
///
/// Actions: ALERT (event only), TRIM (reduce-only slice), FLATTEN (reduce-only slice).
/// The user's own `flatten` works in every state: armed or not, any rigidity, zero fee
/// balance, stale or missing data. It is reduce-only and never disarms the rule.
contract Slicer {
    uint16 public constant MIN_FLATTEN_STEP = 2500;
    uint256 public constant MIN_SLICE_NOTIONAL = 1e6; // 1 USDC: no dust slices

    Rules public immutable rules;
    Permission public immutable perms;
    HealthSource public immutable health;
    OrderSink public immutable sink;
    FeeEscrow public immutable fees;
    MarketRegistry public immutable markets;
    RiskScore public immutable risk;

    struct Track {
        uint64 lastSliceAt;
        uint32 day;
        uint16 stepsToday;
        uint8 latched; // hysteresis bit per action
        uint128 cutNotional; // sum of trim slices (USDC 1e6), never above rule.notionalCap
        uint128 flattenBase; // |size| when the current flatten run started: slices are linear
        uint64 ruleVersion; // cutNotional is the budget used under this rule version
    }

    struct Stats {
        uint32 alerts;
        uint32 trims;
        uint32 flattens;
        uint128 trimmedUsd;
        uint128 protectedUsd; // estimate: notional removed * distance to liquidation
    }

    mapping(address => mapping(uint32 => Track)) internal _t;
    mapping(address => Stats) internal _stats;
    uint256 private _lock = 1;

    event ActionExecuted(
        address indexed user,
        uint32 indexed asset,
        uint8 indexed action,
        uint256 sz,
        uint256 px,
        uint256 notional,
        uint256 distanceBps,
        bytes32 ruleHash,
        address keeper
    );
    event NotTriggered(address indexed user, uint32 indexed asset, uint8 action, uint256 distanceBps);

    error NotPermitted();
    error NotArmed();
    error ActionOff();
    error MarketDisabled();
    error NoPosition();
    error TooSoon(uint64 nextAt);
    error DailyLimit();
    error CapReached();
    error BadStep();
    error Reentrant();

    constructor(
        Rules rules_,
        Permission perms_,
        HealthSource health_,
        OrderSink sink_,
        FeeEscrow fees_,
        MarketRegistry markets_,
        RiskScore risk_
    ) {
        rules = rules_;
        perms = perms_;
        health = health_;
        sink = sink_;
        fees = fees_;
        markets = markets_;
        risk = risk_;
    }

    modifier nonReentrant() {
        if (_lock != 1) revert Reentrant();
        _lock = 2;
        _;
        _lock = 1;
    }

    function alert(address user, uint32 asset) external nonReentrant returns (bool) {
        return _act(user, asset, Act.ALERT);
    }

    function trim(address user, uint32 asset) external nonReentrant returns (bool) {
        return _act(user, asset, Act.TRIM);
    }

    /// Rule-driven flatten, one slice per call.
    function autoFlatten(address user, uint32 asset) external nonReentrant returns (bool) {
        return _act(user, asset, Act.FLATTEN);
    }

    function _act(address user, uint32 asset, uint8 action) internal returns (bool) {
        if (!perms.isAllowed(user, msg.sender, action)) revert NotPermitted();
        if (!rules.isArmed(user, asset)) revert NotArmed();
        Rule memory r = rules.ruleOf(user, asset);
        if (r.actions & action == 0) revert ActionOff();
        if (action != Act.FLATTEN && !markets.isEnabled(asset)) revert MarketDisabled();

        PositionData memory p = health.readFresh(user, asset); // stale data: refuse
        if (p.szi == 0) revert NoPosition();

        Track storage t = _t[user][asset];
        uint256 d = risk.distanceBps(p.szi, p.markPx, p.liqPx);
        uint16 th = action == Act.ALERT ? r.alertBps : action == Act.TRIM ? r.trimBps : r.flattenBps;
        bool flattenRun = action == Act.FLATTEN && t.flattenBase != 0; // a started flatten finishes
        if (!flattenRun && !_triggered(t, action, th, r.bandBps, d)) {
            emit NotTriggered(user, asset, action, d);
            return false;
        }
        _pace(t, r, action != Act.FLATTEN);
        if (msg.sender != user) fees.charge(user, msg.sender); // empty balance: whole action reverts

        uint256 sz;
        uint256 n;
        if (action == Act.TRIM) {
            sz = _abs(p.szi) * r.stepBps / 10000;
            if (sz == 0) sz = _abs(p.szi);
            n = risk.notionalOf(int256(sz), p.markPx);
            uint64 v = rules.stateOf(user, asset).version;
            if (t.ruleVersion != v) {
                t.ruleVersion = v; // a new rule brings its own notional budget
                t.cutNotional = 0;
            }
            uint256 remaining = r.notionalCap > t.cutNotional ? r.notionalCap - t.cutNotional : 0;
            if (n > remaining) {
                sz = remaining * 1e10 / p.markPx;
                n = risk.notionalOf(int256(sz), p.markPx);
            }
            if (sz == 0 || n < MIN_SLICE_NOTIONAL) revert CapReached();
            t.cutNotional += uint128(n); // counted at intent; fills can only be smaller
            _stats[user].trims += 1;
            _stats[user].trimmedUsd += uint128(n);
        } else if (action == Act.FLATTEN) {
            uint16 step = r.stepBps > MIN_FLATTEN_STEP ? r.stepBps : MIN_FLATTEN_STEP;
            uint256 absSz = _abs(p.szi);
            if (t.flattenBase == 0 || t.flattenBase < absSz) t.flattenBase = uint128(absSz);
            sz = uint256(t.flattenBase) * step / 10000;
            if (sz == 0 || sz >= absSz || risk.notionalOf(int256(absSz - sz), p.markPx) < MIN_SLICE_NOTIONAL) {
                sz = absSz; // last slice closes the remainder, no dust left behind
                t.flattenBase = 0;
            }
            n = risk.notionalOf(int256(sz), p.markPx);
            _stats[user].flattens += 1;
        } else {
            _stats[user].alerts += 1;
        }
        if (sz != 0) {
            bool isBuy = p.szi < 0;
            uint256 lim = isBuy ? p.markPx * (10000 + r.maxSlippageBps) / 10000 : p.markPx * (10000 - r.maxSlippageBps) / 10000;
            _send(user, asset, isBuy, sz, lim);
            _stats[user].protectedUsd += uint128(n * d / 10000);
        }
        emit ActionExecuted(user, asset, action, sz, p.markPx, n, d, rules.ruleHashOf(user, asset), msg.sender);
        return true;
    }

    /// The user's own flatten. `closeLong` is used only when the position cannot be read.
    function flatten(uint32 asset, uint16 stepBps, uint64 worstPx, bool closeLong) external nonReentrant {
        if (stepBps == 0 || stepBps > 10000) revert BadStep();
        address user = msg.sender;
        _t[user][asset].flattenBase = 0; // the user took over: any automated flatten run ends
        uint256 sz = type(uint64).max;
        bool isBuy = !closeLong;
        try health.position(user, asset) returns (PositionData memory p) {
            if (p.szi == 0) return;
            isBuy = p.szi < 0;
            if (stepBps < 10000) {
                sz = _abs(p.szi) * stepBps / 10000;
                if (sz == 0) sz = _abs(p.szi);
            }
        } catch {}
        uint256 limitPx = worstPx != 0 ? worstPx : (isBuy ? type(uint64).max : 1);
        _send(user, asset, isBuy, sz, limitPx);
        _stats[user].flattens += 1;
        emit ActionExecuted(user, asset, Act.FLATTEN, sz, limitPx, 0, 0, rules.ruleHashOf(user, asset), user);
    }

    function _triggered(Track storage t, uint8 action, uint16 th, uint16 band, uint256 d) internal returns (bool) {
        bool latched = t.latched & action != 0;
        if (d <= th || (latched && d < uint256(th) + band)) {
            t.latched |= action;
            return true;
        }
        t.latched &= ~action;
        return false;
    }

    function _pace(Track storage t, Rule memory r, bool countsDaily) internal {
        uint64 next = t.lastSliceAt + r.delay;
        if (t.lastSliceAt != 0 && block.timestamp < next) revert TooSoon(next);
        uint32 today = uint32(block.timestamp / 1 days);
        if (t.day != today) {
            t.day = today;
            t.stepsToday = 0;
        }
        if (countsDaily) {
            if (t.stepsToday >= r.dailySteps) revert DailyLimit();
            t.stepsToday += 1;
        }
        t.lastSliceAt = uint64(block.timestamp);
    }

    /// Every order is reduce-only. Vexlon never opens or increases a position.
    function _send(address user, uint32 asset, bool isBuy, uint256 sz, uint256 limitPx) internal {
        if (sz > type(uint64).max) sz = type(uint64).max;
        if (limitPx > type(uint64).max) limitPx = type(uint64).max;
        sink.submit(Order(user, asset, isBuy, uint64(limitPx), uint64(sz), true));
    }

    function _abs(int256 x) internal pure returns (uint256) {
        return x >= 0 ? uint256(x) : uint256(-x);
    }

    function trackOf(address user, uint32 asset) external view returns (Track memory) {
        return _t[user][asset];
    }

    function statsOf(address user) external view returns (Stats memory) {
        return _stats[user];
    }
}
