// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// Whitelist of perp markets Vexlon will act on, with notional and leverage caps.
/// The deployer lists the initial markets once and seals; after that every change goes
/// through `admin`, which on mainnet is the 48h VexlonTimelock owned by a Safe.
/// Caps can only be tightened, never loosened.
contract MarketRegistry {
    struct Market {
        bool enabled;
        uint64 maxNotional; // USDC 1e6, cap per rule
        uint16 maxLeverage; // x
        string symbol;
    }

    uint32 public constant MAX_ASSET = 10000;

    address public admin;
    address public pendingAdmin;
    address public immutable deployer;
    bool public sealed_;
    mapping(uint32 => Market) internal _markets;
    uint32[] public assetIds;

    event MarketListed(uint32 indexed asset, string symbol, uint64 maxNotional, uint16 maxLeverage);
    event MarketTightened(uint32 indexed asset, uint64 maxNotional, uint16 maxLeverage);
    event MarketDisabled(uint32 indexed asset);
    event Sealed();
    event AdminProposed(address indexed next);
    event AdminAccepted(address indexed next);

    error NotAdmin();
    error AlreadyListed();
    error NotListed();
    error NotStricter();
    error BadParams();

    constructor(address admin_) {
        admin = admin_;
        deployer = msg.sender;
    }

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    /// Bootstrap listing by the deployer, before `seal`.
    function bootstrap(uint32 asset, string calldata symbol, uint64 maxNotional, uint16 maxLeverage) external {
        if (msg.sender != deployer || sealed_) revert NotAdmin();
        _list(asset, symbol, maxNotional, maxLeverage);
    }

    function seal() external {
        if (msg.sender != deployer) revert NotAdmin();
        sealed_ = true;
        emit Sealed();
    }

    function list(uint32 asset, string calldata symbol, uint64 maxNotional, uint16 maxLeverage) external onlyAdmin {
        _list(asset, symbol, maxNotional, maxLeverage);
    }

    function _list(uint32 asset, string calldata symbol, uint64 maxNotional, uint16 maxLeverage) internal {
        if (_markets[asset].maxLeverage != 0) revert AlreadyListed();
        // main perp dex only: builder-deployed perps (index >= 100000) live on other dexes
        if (asset >= MAX_ASSET || maxNotional == 0 || maxLeverage == 0 || maxLeverage > 50) revert BadParams();
        _markets[asset] = Market(true, maxNotional, maxLeverage, symbol);
        assetIds.push(asset);
        emit MarketListed(asset, symbol, maxNotional, maxLeverage);
    }

    function tighten(uint32 asset, uint64 maxNotional, uint16 maxLeverage) external onlyAdmin {
        Market storage m = _markets[asset];
        if (m.maxLeverage == 0) revert NotListed();
        if (maxNotional > m.maxNotional || maxLeverage > m.maxLeverage || maxNotional == 0 || maxLeverage == 0) {
            revert NotStricter();
        }
        m.maxNotional = maxNotional;
        m.maxLeverage = maxLeverage;
        emit MarketTightened(asset, maxNotional, maxLeverage);
    }

    /// Disabling stops escalations (trim, hedge). Flatten and unhedge stay available.
    function disable(uint32 asset) external onlyAdmin {
        if (_markets[asset].maxLeverage == 0) revert NotListed();
        _markets[asset].enabled = false;
        emit MarketDisabled(asset);
    }

    function proposeAdmin(address next) external onlyAdmin {
        pendingAdmin = next;
        emit AdminProposed(next);
    }

    function acceptAdmin() external {
        if (msg.sender != pendingAdmin) revert NotAdmin();
        admin = msg.sender;
        pendingAdmin = address(0);
        emit AdminAccepted(msg.sender);
    }

    function isEnabled(uint32 asset) external view returns (bool) {
        return _markets[asset].enabled;
    }

    function market(uint32 asset) external view returns (Market memory) {
        return _markets[asset];
    }

    function count() external view returns (uint256) {
        return assetIds.length;
    }
}
