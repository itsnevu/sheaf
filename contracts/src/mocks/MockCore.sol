// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IOrderSink, IHealthSource, PositionData, Order} from "../interfaces/IVexlon.sol";

/// Simulated perp core, used until the Elysium read precompile and ElysiumCoreWriter are live.
/// It is the order backend and the health backend in one, and enforces trade-only agent approval: an approved
/// agent can place orders for an account, nothing else. There is no way for an agent to move
/// margin. Margin here is simulated bookkeeping, not tokens.
contract MockCore is IOrderSink, IHealthSource {
    uint256 public constant MMR_BPS = 250; // maintenance margin 2.5% of notional
    uint256 public constant LEVERAGE = 10; // margin used = notional / 10

    address public operator;
    uint64 public staleBy; // test knob: report data this many seconds old

    mapping(uint32 => uint256) public mark;
    mapping(address => int256) public collateral; // USDC 1e6, simulated
    mapping(address => mapping(uint32 => int256)) public sziOf;
    mapping(address => mapping(uint32 => uint256)) public entryOf;
    mapping(address => mapping(address => bool)) public agentApproved; // account => agent
    mapping(address => uint32[]) internal _assetsOf;
    mapping(address => mapping(uint32 => bool)) internal _has;
    uint256 public actionCount;

    event Fill(address indexed account, uint32 indexed asset, bool isBuy, uint256 sz, uint256 px, bool reduceOnly);
    event NoFill(address indexed account, uint32 indexed asset, uint256 limitPx, uint256 markPx);

    error NotOperator();
    error AgentNotApproved();

    constructor(address operator_) {
        operator = operator_;
    }

    modifier onlyOperator() {
        if (msg.sender != operator) revert NotOperator();
        _;
    }

    // ------------------------------------------------------------ operator / simulation

    function setOperator(address next) external onlyOperator {
        operator = next;
    }

    function setMark(uint32 asset, uint256 px) external onlyOperator {
        mark[asset] = px;
    }

    function setMarks(uint32[] calldata assets, uint256[] calldata pxs) external onlyOperator {
        for (uint256 i; i < assets.length; ++i) mark[assets[i]] = pxs[i];
    }

    function setStaleBy(uint64 s) external onlyOperator {
        staleBy = s;
    }

    /// Simulated deposit of margin into the caller's own core account.
    function faucetMargin(uint256 amount) external {
        collateral[msg.sender] += int256(amount);
    }

    /// Simulates the caller trading on the core directly (outside Vexlon).
    function openPosition(uint32 asset, int256 deltaSzi) external {
        _fill(msg.sender, asset, deltaSzi, mark[asset]);
    }

    /// Core-level agent approval. Trade-only: approved agents can submit orders, nothing else.
    function approveAgent(address agent, bool ok) external {
        agentApproved[msg.sender][agent] = ok;
    }

    // ------------------------------------------------------------ order backend

    /// Called by the OrderSink router. The router must be an approved trade-only agent of
    /// the account. IOC: fills at mark if mark is within the limit, otherwise nothing.
    function submit(Order calldata o) external override {
        if (!agentApproved[o.account][msg.sender]) revert AgentNotApproved();
        actionCount += 1;
        uint256 px = mark[o.asset];
        if (px == 0 || (o.isBuy && px > o.limitPx) || (!o.isBuy && px < o.limitPx)) {
            emit NoFill(o.account, o.asset, o.limitPx, px);
            return;
        }
        uint256 fillSz = o.sz;
        int256 cur = sziOf[o.account][o.asset];
        if (o.reduceOnly) {
            if (cur == 0 || (o.isBuy && cur > 0) || (!o.isBuy && cur < 0)) {
                emit NoFill(o.account, o.asset, o.limitPx, px);
                return;
            }
            uint256 a = _abs(cur);
            if (fillSz > a) fillSz = a;
        }
        _fill(o.account, o.asset, o.isBuy ? int256(fillSz) : -int256(fillSz), px);
        emit Fill(o.account, o.asset, o.isBuy, fillSz, px, o.reduceOnly);
    }

    // ------------------------------------------------------------ reads

    function position(address account, uint32 asset) external view override returns (PositionData memory p) {
        p.szi = sziOf[account][asset];
        p.entryPx = entryOf[account][asset];
        p.updatedAt = _ts();
        p.markPx = mark[asset];
        int256 av = collateral[account];
        uint256 mu;
        uint256 mmOthers;
        uint32[] memory as_ = _assetsOf[account];
        for (uint256 i; i < as_.length; ++i) {
            int256 s = sziOf[account][as_[i]];
            if (s == 0) continue;
            uint256 m = mark[as_[i]];
            av += s * (int256(m) - int256(entryOf[account][as_[i]])) / 1e10;
            uint256 n = _abs(s) * m / 1e10;
            mu += n / LEVERAGE;
            if (as_[i] != asset) mmOthers += n * MMR_BPS / 10000;
        }
        p.accountValue = av > 0 ? uint256(av) : 0;
        p.marginUsed = mu;
        p.liqPx = _liq(p.szi, mark[asset], av, mmOthers);
    }

    function assetsOf(address account) external view returns (uint32[] memory) {
        return _assetsOf[account];
    }

    // ------------------------------------------------------------ internals

    /// Price at which account value equals maintenance margin, other legs held at mark.
    function _liq(int256 s, uint256 m, int256 av, uint256 mmOthers) internal pure returns (uint256) {
        if (s == 0 || m == 0) return 0;
        uint256 a = _abs(s);
        int256 sm = int256(a * m / 1e10); // usd
        if (s > 0) {
            // p = (MMo - AV + s*m) / (s * (1 - mmr))
            int256 num = int256(mmOthers) - av + sm;
            if (num <= 0) return 0;
            return uint256(num) * 1e10 * 10000 / (a * (10000 - MMR_BPS));
        }
        // p = (AV - MMo + a*m) / (a * (1 + mmr))
        int256 num2 = av - int256(mmOthers) + sm;
        if (num2 <= 0) return 0;
        return uint256(num2) * 1e10 * 10000 / (a * (10000 + MMR_BPS));
    }

    function _fill(address account, uint32 asset, int256 delta, uint256 px) internal {
        if (delta == 0) return;
        if (!_has[account][asset]) {
            _has[account][asset] = true;
            _assetsOf[account].push(asset);
        }
        int256 cur = sziOf[account][asset];
        uint256 entry = entryOf[account][asset];
        if (cur == 0 || (cur > 0) == (delta > 0)) {
            uint256 a0 = _abs(cur);
            uint256 a1 = _abs(delta);
            entryOf[account][asset] = (a0 * entry + a1 * px) / (a0 + a1);
            sziOf[account][asset] = cur + delta;
            return;
        }
        // reducing (and possibly flipping)
        uint256 closing = _abs(delta) < _abs(cur) ? _abs(delta) : _abs(cur);
        int256 pnl = int256(closing) * (int256(px) - int256(entry)) / 1e10;
        if (cur < 0) pnl = -pnl;
        collateral[account] += pnl;
        int256 next = cur + delta;
        sziOf[account][asset] = next;
        if (next == 0) entryOf[account][asset] = 0;
        else if ((next > 0) != (cur > 0)) entryOf[account][asset] = px;
    }

    function _ts() internal view returns (uint64) {
        return block.timestamp > staleBy ? uint64(block.timestamp - staleBy) : 0;
    }

    function _abs(int256 x) internal pure returns (uint256) {
        return x >= 0 ? uint256(x) : uint256(-x);
    }
}
