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
/// slice. This is the only contract allowed to call OrderSink.
///
/// Ladder: ALERT -> TRIM -> HEDGE (auto-unhedge installed in the same step) -> FLATTEN.
/// Every order is reduce-only except the slice that opens a hedge leg.
/// The user's own `flatten` and `unhedge` work in every state: armed or not, any rigidity,
/// zero fee balance, stale or missing data, market disabled.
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
        uint128 cutNotional; // trim budget used under `ruleVersion` (USDC 1e6)
        uint128 flattenBase; // |size| when the current automated flatten run started
        uint64 ruleVersion;
        // hedge leg
        int128 hedgeSzi;
        uint128 hedgePeak;
        uint32 hedgeAsset;
        uint64 hedgeOpenedAt;
        uint64 unhedgeDeadline; // non-zero whenever hedgeSzi != 0
        uint16 unhedgeRecoverBps;
        uint16 hedgeRatioBps;
    }

    struct Stats {
        uint32 alerts;
        uint32 trims;
        uint32 hedges;
        uint32 unhedges;
        uint32 flattens;
        uint128 trimmedUsd;
        uint128 protectedUsd; // estimate: notional removed * distance to liquidation
    }

    mapping(address => mapping(uint32 => Track)) internal _t;
    mapping(address => Stats) internal _stats;
    /// Alerts pace on their own clock so they never take a trim, hedge or flatten slot.
    mapping(address => mapping(uint32 => uint64)) public lastAlertAt;
    /// Number of open hedge legs a user holds on a market. Automated actions never act on a
    /// market that carries a hedge leg as if it were a main position.
    mapping(address => mapping(uint32 => uint8)) public hedgeLegsOn;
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
    event HedgeOpened(address indexed user, uint32 indexed asset, uint32 hedgeAsset, uint64 unhedgeDeadline, uint16 recoverBps);
    event HedgeClosed(address indexed user, uint32 indexed asset);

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
    error HedgeFull();
    error InsufficientMarginForHedge(uint256 free, uint256 needed);
    error NoHedge();
    error UnhedgeNotDue();
    error NothingEligible();
    error HedgeAssetInUse();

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

    // ================================================================ ladder

    function alert(address user, uint32 asset) external nonReentrant returns (bool) {
        return _act(user, asset, Act.ALERT);
    }

    function trim(address user, uint32 asset) external nonReentrant returns (bool) {
        return _act(user, asset, Act.TRIM);
    }

    function hedge(address user, uint32 asset) external nonReentrant returns (bool) {
        return _act(user, asset, Act.HEDGE);
    }

    function autoFlatten(address user, uint32 asset) external nonReentrant returns (bool) {
        return _act(user, asset, Act.FLATTEN);
    }

    /// Portfolio scale: trims the weakest eligible open position first, under that
    /// position's own rule and trigger.
    function portfolioTrim(address user) external nonReentrant returns (bool, uint32) {
        RiskScore.PositionRisk[] memory ps = risk.ranked(user);
        for (uint256 i; i < ps.length; ++i) {
            uint32 a = ps[i].asset;
            if (!rules.isArmed(user, a) || rules.ruleOf(user, a).actions & Act.TRIM == 0) continue;
            if (!markets.isEnabled(a)) continue;
            if (hedgeLegsOn[user][a] != 0) continue;
            return (_act(user, a, Act.TRIM), a);
        }
        revert NothingEligible();
    }

    function _act(address user, uint32 asset, uint8 action) internal returns (bool) {
        if (!perms.isAllowed(user, msg.sender, action)) revert NotPermitted();
        if (!rules.isArmed(user, asset)) revert NotArmed();
        Rule memory r = rules.ruleOf(user, asset);
        if (r.actions & action == 0) revert ActionOff();
        if (action != Act.FLATTEN && !markets.isEnabled(asset)) revert MarketDisabled();

        if (hedgeLegsOn[user][asset] != 0) revert HedgeAssetInUse();
        PositionData memory p = health.readFresh(user, asset); // stale data: refuse
        if (p.szi == 0) revert NoPosition();

        Track storage t = _t[user][asset];
        uint256 d = risk.distanceBps(p.szi, p.markPx, p.liqPx);
        uint16 th = action == Act.ALERT
            ? r.alertBps
            : action == Act.TRIM ? r.trimBps : action == Act.HEDGE ? r.hedgeBps : r.flattenBps;
        bool flattenRun = action == Act.FLATTEN && t.flattenBase != 0; // a started flatten finishes
        if (!flattenRun && !_triggered(t, action, th, r.bandBps, d)) {
            emit NotTriggered(user, asset, action, d);
            return false;
        }
        if (action == Act.ALERT) {
            uint64 nextAlert = lastAlertAt[user][asset] + r.delay;
            if (lastAlertAt[user][asset] != 0 && block.timestamp < nextAlert) revert TooSoon(nextAlert);
            lastAlertAt[user][asset] = uint64(block.timestamp);
        } else {
            _pace(t, r.delay, r.dailySteps, action != Act.FLATTEN);
        }
        if (msg.sender != user) fees.charge(user, msg.sender); // empty balance: whole action reverts

        if (action == Act.ALERT) {
            _stats[user].alerts += 1;
            _emit(user, asset, Act.ALERT, 0, p.markPx, 0, d);
        } else if (action == Act.TRIM) {
            _trim(user, asset, r, p, t, d);
        } else if (action == Act.HEDGE) {
            _hedge(user, asset, r, p, t, d);
        } else {
            _flattenSlice(user, asset, r, p, t, d);
        }
        return true;
    }

    function _trim(address user, uint32 asset, Rule memory r, PositionData memory p, Track storage t, uint256 d) internal {
        uint64 v = rules.versionOf(user, asset);
        if (t.ruleVersion != v) {
            t.ruleVersion = v; // a new rule version brings its own notional budget
            t.cutNotional = 0;
        }
        uint256 sz = _abs(p.szi) * r.stepBps / 10000;
        if (sz == 0) sz = _abs(p.szi);
        uint256 n = risk.notionalOf(int256(sz), p.markPx);
        uint256 remaining = r.notionalCap > t.cutNotional ? r.notionalCap - t.cutNotional : 0;
        if (n > remaining) {
            sz = remaining * 1e10 / p.markPx;
            n = risk.notionalOf(int256(sz), p.markPx);
        }
        if (sz == 0 || n < MIN_SLICE_NOTIONAL) revert CapReached();
        t.cutNotional += uint128(n); // counted at intent; fills can only be smaller
        _send(user, asset, p.szi < 0, sz, _limit(p.szi < 0, p.markPx, r.maxSlippageBps), true);
        _stats[user].trims += 1;
        _stats[user].trimmedUsd += uint128(n);
        _stats[user].protectedUsd += uint128(n * d / 10000);
        _emit(user, asset, Act.TRIM, sz, p.markPx, n, d);
    }

    function _flattenSlice(address user, uint32 asset, Rule memory r, PositionData memory p, Track storage t, uint256 d)
        internal
    {
        uint16 step = r.stepBps > MIN_FLATTEN_STEP ? r.stepBps : MIN_FLATTEN_STEP;
        uint256 absSz = _abs(p.szi);
        if (t.flattenBase == 0 || t.flattenBase < absSz) t.flattenBase = uint128(absSz);
        uint256 sz = uint256(t.flattenBase) * step / 10000;
        if (sz == 0 || sz >= absSz || risk.notionalOf(int256(absSz - sz), p.markPx) < MIN_SLICE_NOTIONAL) {
            sz = absSz; // last slice closes the remainder
            t.flattenBase = 0;
        }
        uint256 n = risk.notionalOf(int256(sz), p.markPx);
        _send(user, asset, p.szi < 0, sz, _limit(p.szi < 0, p.markPx, r.maxSlippageBps), true);
        _stats[user].flattens += 1;
        _stats[user].protectedUsd += uint128(n * d / 10000);
        _emit(user, asset, Act.FLATTEN, sz, p.markPx, n, d);
    }

    function _hedge(address user, uint32 asset, Rule memory r, PositionData memory p, Track storage t, uint256 d) internal {
        if (t.hedgeSzi != 0 && t.hedgeAsset != r.hedgeAsset) revert HedgeFull();
        PositionData memory hp = health.readFresh(user, r.hedgeAsset);
        bool isBuy = p.szi < 0; // opposite exposure to the main leg
        // The hedge market must hold nothing but this hedge. An own position there would be
        // cut by the hedge's opposite order, or later by its reduce-only unhedge.
        if (hp.szi != 0 && (t.hedgeSzi == 0 || (hp.szi > 0) != isBuy)) revert HedgeAssetInUse();
        if (t.hedgeSzi != 0) {
            // an IOC hedge slice that did not fill must not use up the hedge cap
            uint256 real = _abs(hp.szi);
            if (real < _abs(t.hedgeSzi)) t.hedgeSzi = isBuy ? int128(int256(real)) : -int128(int256(real));
            if (t.hedgeSzi == 0) _clearHedge(user, asset, t);
        }
        uint256 mainN = risk.notionalOf(p.szi, p.markPx);
        uint256 capN = mainN * r.hedgeRatioBps / 10000; // <= 70% by rule validation
        uint256 curN = risk.notionalOf(int256(t.hedgeSzi), hp.markPx);
        if (curN >= capN) revert HedgeFull();
        uint256 sliceN = mainN * r.stepBps / 10000;
        if (sliceN > capN - curN) sliceN = capN - curN;
        uint256 hsz = sliceN * 1e10 / hp.markPx;
        sliceN = risk.notionalOf(int256(hsz), hp.markPx);
        if (hsz == 0 || sliceN < MIN_SLICE_NOTIONAL) revert HedgeFull();

        uint256 free = p.accountValue > p.marginUsed ? p.accountValue - p.marginUsed : 0;
        uint256 need = sliceN / markets.market(r.hedgeAsset).maxLeverage + 1;
        if (free < need) revert InsufficientMarginForHedge(free, need);

        if (t.hedgeSzi == 0) {
            // invariant: the auto-unhedge is installed in the same step that opens the hedge
            t.hedgeAsset = r.hedgeAsset;
            t.hedgeOpenedAt = uint64(block.timestamp);
            t.unhedgeDeadline = uint64(block.timestamp + r.unhedgeAfter);
            t.unhedgeRecoverBps = r.hedgeBps + r.bandBps;
            t.hedgeRatioBps = r.hedgeRatioBps;
            hedgeLegsOn[user][r.hedgeAsset] += 1;
            emit HedgeOpened(user, asset, r.hedgeAsset, t.unhedgeDeadline, t.unhedgeRecoverBps);
        }
        t.hedgeSzi += isBuy ? int128(int256(hsz)) : -int128(int256(hsz));
        uint256 absH = _abs(t.hedgeSzi);
        if (absH > t.hedgePeak) t.hedgePeak = uint128(absH);
        _send(user, r.hedgeAsset, isBuy, hsz, _limit(isBuy, hp.markPx, r.maxSlippageBps), false);
        _stats[user].hedges += 1;
        _emit(user, asset, Act.HEDGE, hsz, hp.markPx, sliceN, d);
    }

    // ================================================================ unhedge

    /// Closes the hedge leg.
    ///   the user: always, in any state, no fee, no data needed, whole leg at once
    ///   a keeper (UNHEDGE scope): slice by slice, when risk has passed (distance >= hedge
    ///     threshold + band), when the rule is disarmed or hedging switched off, when the main
    ///     leg is closed, or past the deadline
    function unhedge(address user, uint32 asset) external nonReentrant returns (bool) {
        Track storage t = _t[user][asset];
        if (t.hedgeSzi == 0) revert NoHedge();
        bool self = msg.sender == user;
        Rule memory r = rules.ruleOf(user, asset);
        if (!self) {
            if (!perms.isAllowed(user, msg.sender, Act.UNHEDGE)) revert NotPermitted();
            if (!_unhedgeDue(user, asset, t)) revert UnhedgeNotDue();
            _pace(t, r.delay == 0 ? 60 : r.delay, 0, false);
        }
        uint256 absH = _abs(t.hedgeSzi);
        uint256 sz = self ? absH : uint256(t.hedgePeak) * (r.stepBps == 0 ? 5000 : r.stepBps) / 10000;
        if (sz == 0 || sz > absH || block.timestamp >= uint256(t.unhedgeDeadline) + 1 hours) sz = absH;
        bool isBuy = t.hedgeSzi < 0;
        uint32 hAsset = t.hedgeAsset;
        uint256 limitPx = isBuy ? type(uint64).max : 1;
        uint256 sendSz = sz;
        uint256 realOpen = absH;
        try health.position(user, hAsset) returns (PositionData memory hp) {
            if (hp.markPx != 0) limitPx = _limit(isBuy, hp.markPx, r.maxSlippageBps == 0 ? 100 : r.maxSlippageBps);
            // close no more than the hedge-side position that is really there: a hedge slice
            // that never filled must not cut anything else on that market
            uint256 open = hp.szi != 0 && (hp.szi > 0) == !isBuy ? _abs(hp.szi) : 0;
            if (sendSz > open) sendSz = open;
            if (open < realOpen) realOpen = open;
        } catch {}
        // slices that never filled are dropped from the tracked leg along with this one
        if (realOpen < absH) {
            uint256 drop = absH - realOpen + sendSz;
            sz = drop > absH ? absH : drop;
        }
        if (!self && sendSz != 0) fees.charge(user, msg.sender); // no order, no fee
        t.hedgeSzi += isBuy ? int128(int256(sz)) : -int128(int256(sz));
        if (t.hedgeSzi == 0) _clearHedge(user, asset, t);
        if (sendSz != 0) _send(user, hAsset, isBuy, sendSz, limitPx, true);
        _stats[user].unhedges += 1;
        _emit(user, asset, Act.UNHEDGE, sz, limitPx, 0, 0);
        return true;
    }

    function _clearHedge(address user, uint32 asset, Track storage t) internal {
        if (hedgeLegsOn[user][t.hedgeAsset] != 0) hedgeLegsOn[user][t.hedgeAsset] -= 1;
        t.hedgeSzi = 0;
        t.hedgePeak = 0;
        t.hedgeAsset = 0;
        t.hedgeOpenedAt = 0;
        t.unhedgeDeadline = 0;
        t.unhedgeRecoverBps = 0;
        t.hedgeRatioBps = 0;
        emit HedgeClosed(user, asset);
    }

    function _unhedgeDue(address user, uint32 asset, Track storage t) internal view returns (bool) {
        if (block.timestamp >= t.unhedgeDeadline) return true;
        if (!rules.isArmed(user, asset)) return true;
        if (rules.ruleOf(user, asset).actions & Act.HEDGE == 0) return true;
        PositionData memory p = health.readFresh(user, asset);
        if (p.szi == 0) return true;
        return risk.distanceBps(p.szi, p.markPx, p.liqPx) >= t.unhedgeRecoverBps;
    }

    function unhedgeDue(address user, uint32 asset) external view returns (bool) {
        Track storage t = _t[user][asset];
        if (t.hedgeSzi == 0) return false;
        return _unhedgeDue(user, asset, t);
    }

    // ================================================================ user exit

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
        _send(user, asset, isBuy, sz, limitPx, true);
        _stats[user].flattens += 1;
        _emit(user, asset, Act.FLATTEN, sz, limitPx, 0, 0);
    }

    // ================================================================ internals

    function _triggered(Track storage t, uint8 action, uint16 th, uint16 band, uint256 d) internal returns (bool) {
        bool latched = t.latched & action != 0;
        if (d <= th || (latched && d < uint256(th) + band)) {
            t.latched |= action;
            return true;
        }
        t.latched &= ~action;
        return false;
    }

    function _pace(Track storage t, uint32 delay, uint16 dailySteps, bool countsDaily) internal {
        uint64 next = t.lastSliceAt + delay;
        if (t.lastSliceAt != 0 && block.timestamp < next) revert TooSoon(next);
        uint32 today = uint32(block.timestamp / 1 days);
        if (t.day != today) {
            t.day = today;
            t.stepsToday = 0;
        }
        if (countsDaily) {
            if (t.stepsToday >= dailySteps) revert DailyLimit();
            t.stepsToday += 1;
        }
        t.lastSliceAt = uint64(block.timestamp);
    }

    function _send(address user, uint32 asset, bool isBuy, uint256 sz, uint256 limitPx, bool reduceOnly) internal {
        if (sz > type(uint64).max) sz = type(uint64).max;
        if (limitPx > type(uint64).max) limitPx = type(uint64).max;
        sink.submit(Order(user, asset, isBuy, uint64(limitPx), uint64(sz), reduceOnly));
    }

    function _emit(address user, uint32 asset, uint8 action, uint256 sz, uint256 px, uint256 n, uint256 d) internal {
        emit ActionExecuted(user, asset, action, sz, px, n, d, rules.ruleHashOf(user, asset), msg.sender);
    }

    function _limit(bool isBuy, uint256 px, uint16 slip) internal pure returns (uint256) {
        return isBuy ? px * (10000 + slip) / 10000 : px * (10000 - slip) / 10000;
    }

    function _abs(int256 x) internal pure returns (uint256) {
        return x >= 0 ? uint256(x) : uint256(-x);
    }

    // ================================================================ views

    function trackOf(address user, uint32 asset) external view returns (Track memory) {
        return _t[user][asset];
    }

    function statsOf(address user) external view returns (Stats memory) {
        return _stats[user];
    }
}
