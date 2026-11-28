// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Rule, Rigidity, Act} from "./interfaces/IVexlon.sol";
import {MarketRegistry} from "./MarketRegistry.sol";

/// Rule storage, bound validation, arm/disarm and the two-level rigidity model.
///   LOOSE  - every change applies instantly
///   LOCKED - tightening applies instantly, anything else waits COOLDOWN (default)
/// Flatten and the user's own unhedge are not governed here: they work in every state.
contract Rules {
    uint256 public constant COOLDOWN = 10 minutes;

    uint16 public constant MIN_BAND = 25;
    uint16 public constant MAX_BAND = 2000;
    uint16 public constant MIN_STEP = 100;
    uint16 public constant MAX_STEP = 5000; // never more than half a position per slice
    uint32 public constant MIN_DELAY = 10; // staged execution, many blocks apart
    uint32 public constant MAX_DELAY = 1 days;
    uint16 public constant MAX_DAILY = 96;
    uint16 public constant MAX_SLIPPAGE = 500;
    uint16 public constant MAX_HEDGE_RATIO = 7000; // 70%
    uint32 public constant MIN_UNHEDGE = 1 hours;
    uint32 public constant MAX_UNHEDGE = 7 days;
    uint256 public constant MAX_ASSETS_PER_USER = 8;

    struct State {
        Rule rule;
        bytes32 ruleHash;
        Rigidity rigidity;
        bool exists;
        bool armed;
        uint64 version;
        bool hasPending;
        bool pendingDisarm;
        Rule pendingRule;
        Rigidity pendingRigidity;
        uint64 pendingReadyAt;
    }

    MarketRegistry public immutable markets;
    mapping(address => mapping(uint32 => State)) internal _s;
    mapping(address => uint32[]) internal _assets;

    event RuleSet(address indexed user, uint32 indexed asset, bytes32 ruleHash, Rigidity rigidity, uint64 version);
    event RuleQueued(address indexed user, uint32 indexed asset, bytes32 ruleHash, Rigidity rigidity, uint64 readyAt);
    event PendingCancelled(address indexed user, uint32 indexed asset);
    event Armed(address indexed user, uint32 indexed asset, bytes32 ruleHash);
    event Disarmed(address indexed user, uint32 indexed asset);
    event DisarmQueued(address indexed user, uint32 indexed asset, uint64 readyAt);

    error InvalidRule(string reason);
    error NoRule();
    error NoPending();
    error CooldownActive(uint64 readyAt);
    error TooManyAssets();

    constructor(MarketRegistry markets_) {
        markets = markets_;
    }

    /// Default: only alert and trim active, locked.
    function defaultRule(uint32 asset) public view returns (Rule memory) {
        return Rule({
            alertBps: 2000,
            trimBps: 1500,
            flattenBps: 500,
            hedgeBps: 1000,
            bandBps: 200,
            actions: Act.DEFAULT_ACTIONS,
            stepBps: 1000,
            delay: 300,
            dailySteps: 12,
            notionalCap: markets.market(asset).maxNotional,
            maxSlippageBps: 100,
            hedgeAsset: 0,
            hedgeRatioBps: 0,
            unhedgeAfter: 0
        });
    }

    function validate(uint32 asset, Rule memory r) public view {
        MarketRegistry.Market memory m = markets.market(asset);
        if (!m.enabled) revert InvalidRule("market not whitelisted");
        uint8 a = r.actions;
        if (a == 0 || a & ~Act.ALL != 0) revert InvalidRule("actions");
        if (r.bandBps < MIN_BAND || r.bandBps > MAX_BAND) revert InvalidRule("band");
        if (r.stepBps < MIN_STEP || r.stepBps > MAX_STEP) revert InvalidRule("step");
        if (r.delay < MIN_DELAY || r.delay > MAX_DELAY) revert InvalidRule("delay");
        if (r.dailySteps == 0 || r.dailySteps > MAX_DAILY) revert InvalidRule("daily");
        if (r.notionalCap == 0 || r.notionalCap > m.maxNotional) revert InvalidRule("notional cap");
        if (r.maxSlippageBps == 0 || r.maxSlippageBps > MAX_SLIPPAGE) revert InvalidRule("slippage");
        // ladder order: alert >= trim >= hedge >= flatten (distance thresholds)
        uint16 prev = type(uint16).max;
        uint16[4] memory th = [r.alertBps, r.trimBps, r.hedgeBps, r.flattenBps];
        uint8[4] memory bit = [Act.ALERT, Act.TRIM, Act.HEDGE, Act.FLATTEN];
        for (uint256 i; i < 4; ++i) {
            if (a & bit[i] == 0) continue;
            if (th[i] == 0 || th[i] > 9000) revert InvalidRule("threshold");
            if (uint256(th[i]) + r.bandBps > 10000) revert InvalidRule("threshold+band");
            if (th[i] > prev) revert InvalidRule("threshold order");
            prev = th[i];
        }
        if (a & Act.HEDGE != 0) {
            if (r.hedgeAsset == asset || !markets.isEnabled(r.hedgeAsset)) revert InvalidRule("hedge asset");
            if (r.hedgeRatioBps == 0 || r.hedgeRatioBps > MAX_HEDGE_RATIO) revert InvalidRule("hedge ratio");
            // auto-unhedge is mandatory: a hedge rule without an unhedge deadline is invalid
            if (r.unhedgeAfter < MIN_UNHEDGE || r.unhedgeAfter > MAX_UNHEDGE) revert InvalidRule("unhedge");
        } else if (r.hedgeAsset != 0 || r.hedgeRatioBps != 0 || r.unhedgeAfter != 0) {
            revert InvalidRule("hedge fields without hedge");
        }
    }

    /// True when `n` is at least as protective as `o` on every field.
    function isTighter(Rule memory o, Rule memory n) public pure returns (bool) {
        if (o.actions & ~n.actions != 0) return false;
        uint8[4] memory bit = [Act.ALERT, Act.TRIM, Act.HEDGE, Act.FLATTEN];
        uint16[4] memory ot = [o.alertBps, o.trimBps, o.hedgeBps, o.flattenBps];
        uint16[4] memory nt = [n.alertBps, n.trimBps, n.hedgeBps, n.flattenBps];
        for (uint256 i; i < 4; ++i) {
            if (o.actions & bit[i] != 0 && nt[i] < ot[i]) return false;
        }
        if (o.actions & Act.HEDGE != 0) {
            // any change to the hedge leg itself counts as loosening
            if (n.hedgeAsset != o.hedgeAsset || n.unhedgeAfter != o.unhedgeAfter || n.hedgeRatioBps != o.hedgeRatioBps) {
                return false;
            }
        }
        return n.bandBps >= o.bandBps && n.stepBps >= o.stepBps && n.delay <= o.delay
            && n.dailySteps >= o.dailySteps && n.notionalCap >= o.notionalCap && n.maxSlippageBps == o.maxSlippageBps;
    }

    function hashRule(address user, uint32 asset, Rule memory r) public pure returns (bytes32) {
        return keccak256(abi.encode(user, asset, r));
    }

    function setRule(uint32 asset, Rule calldata r, Rigidity rig) external {
        validate(asset, r);
        State storage s = _s[msg.sender][asset];
        if (!s.exists) {
            if (_assets[msg.sender].length >= MAX_ASSETS_PER_USER) revert TooManyAssets();
            _assets[msg.sender].push(asset);
            s.exists = true;
            _apply(msg.sender, asset, s, r, rig);
            return;
        }
        if (s.rigidity == Rigidity.LOOSE || (rig == Rigidity.LOCKED && isTighter(s.rule, r))) {
            s.hasPending = false;
            s.pendingDisarm = false;
            _apply(msg.sender, asset, s, r, rig);
            return;
        }
        s.hasPending = true;
        s.pendingDisarm = false;
        s.pendingRule = r;
        s.pendingRigidity = rig;
        s.pendingReadyAt = uint64(block.timestamp + COOLDOWN);
        emit RuleQueued(msg.sender, asset, hashRule(msg.sender, asset, r), rig, s.pendingReadyAt);
    }

    function applyPending(uint32 asset) external {
        State storage s = _s[msg.sender][asset];
        if (!s.hasPending) revert NoPending();
        if (block.timestamp < s.pendingReadyAt) revert CooldownActive(s.pendingReadyAt);
        s.hasPending = false;
        if (s.pendingDisarm) {
            s.pendingDisarm = false;
            s.armed = false;
            emit Disarmed(msg.sender, asset);
            return;
        }
        Rule memory r = s.pendingRule;
        validate(asset, r);
        _apply(msg.sender, asset, s, r, s.pendingRigidity);
    }

    function cancelPending(uint32 asset) external {
        State storage s = _s[msg.sender][asset];
        if (!s.hasPending) revert NoPending();
        s.hasPending = false;
        s.pendingDisarm = false;
        emit PendingCancelled(msg.sender, asset);
    }

    function arm(uint32 asset) external {
        State storage s = _s[msg.sender][asset];
        if (!s.exists) revert NoRule();
        validate(asset, s.rule);
        s.armed = true;
        emit Armed(msg.sender, asset, s.ruleHash);
    }

    function disarm(uint32 asset) external {
        State storage s = _s[msg.sender][asset];
        if (!s.exists) revert NoRule();
        if (s.rigidity == Rigidity.LOOSE) {
            s.armed = false;
            emit Disarmed(msg.sender, asset);
            return;
        }
        s.hasPending = true;
        s.pendingDisarm = true;
        s.pendingReadyAt = uint64(block.timestamp + COOLDOWN);
        emit DisarmQueued(msg.sender, asset, s.pendingReadyAt);
    }

    function _apply(address user, uint32 asset, State storage s, Rule memory r, Rigidity rig) internal {
        s.rule = r;
        s.rigidity = rig;
        s.version += 1;
        s.ruleHash = hashRule(user, asset, r);
        emit RuleSet(user, asset, s.ruleHash, rig, s.version);
    }

    function ruleOf(address user, uint32 asset) external view returns (Rule memory) {
        return _s[user][asset].rule;
    }

    function stateOf(address user, uint32 asset) external view returns (State memory) {
        return _s[user][asset];
    }

    function versionOf(address user, uint32 asset) external view returns (uint64) {
        return _s[user][asset].version;
    }

    function isArmed(address user, uint32 asset) external view returns (bool) {
        return _s[user][asset].armed;
    }

    function ruleHashOf(address user, uint32 asset) external view returns (bytes32) {
        return _s[user][asset].ruleHash;
    }

    function assetsOf(address user) external view returns (uint32[] memory) {
        return _assets[user];
    }
}
