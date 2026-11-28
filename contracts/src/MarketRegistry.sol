// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// Whitelist of perp markets Vexlon will act on, with notional and leverage caps.
/// Admin can only add markets or make caps stricter instantly; loosening is not possible
/// (a new market id entry would be needed), which keeps user rules from being undermined.
contract MarketRegistry {
    struct Market {
        bool enabled;
        uint64 maxNotional; // USDC 1e6, cap per rule
        uint16 maxLeverage; // x
        string symbol;
    }

    address public admin;
    mapping(uint32 => Market) internal _markets;
    uint32[] public assetIds;

    event MarketListed(uint32 indexed asset, string symbol, uint64 maxNotional, uint16 maxLeverage);
    event MarketTightened(uint32 indexed asset, uint64 maxNotional, uint16 maxLeverage);
    event MarketDisabled(uint32 indexed asset);

    error NotAdmin();
    error AlreadyListed();
    error NotListed();
    error NotStricter();
    error BadParams();

    constructor(address admin_) {
        admin = admin_;
    }

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    function list(uint32 asset, string calldata symbol, uint64 maxNotional, uint16 maxLeverage) external onlyAdmin {
        if (_markets[asset].maxLeverage != 0) revert AlreadyListed();
        if (maxNotional == 0 || maxLeverage == 0 || maxLeverage > 50) revert BadParams();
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

    /// Disabling stops new escalations (trim, hedge). Flatten and unhedge stay available.
    function disable(uint32 asset) external onlyAdmin {
        if (_markets[asset].maxLeverage == 0) revert NotListed();
        _markets[asset].enabled = false;
        emit MarketDisabled(asset);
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
