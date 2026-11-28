// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Timelocked} from "./lib/Timelocked.sol";
import {IHealthSource, PositionData} from "./interfaces/IVexlon.sol";

/// Permanent read address for position health. Forwards to the mock backend today and to
/// the real precompile backend once the feature flag is flipped (48h timelock).
contract HealthSource is IHealthSource, Timelocked {
    uint256 public constant MAX_AGE = 3; // seconds

    IHealthSource public immutable mockBackend;

    error StaleHealth(uint64 updatedAt, uint256 nowTs);

    constructor(address admin_, IHealthSource mock_) Timelocked(admin_) {
        if (address(mock_) == address(0)) revert ZeroAddress();
        mockBackend = mock_;
    }

    function backend() public view returns (IHealthSource) {
        return useReal ? IHealthSource(realBackend) : mockBackend;
    }

    /// Unchecked read: display, and the user's own reduce-only flatten.
    function position(address account, uint32 asset) external view override returns (PositionData memory) {
        return backend().position(account, asset);
    }

    /// Every automated action reads through this. Data older than MAX_AGE is refused.
    function readFresh(address account, uint32 asset) external view returns (PositionData memory p) {
        p = backend().position(account, asset);
        if (p.updatedAt > block.timestamp || block.timestamp - p.updatedAt > MAX_AGE || p.markPx == 0) {
            revert StaleHealth(p.updatedAt, block.timestamp);
        }
    }
}

/// Real backend stub for the Elysium read precompile. The precompile ABI is not published
/// yet, so every read reverts. When the ABI lands, implement `position` here (see README,
/// "What to replace when the real ABI ships"), deploy, then queue the flag on HealthSource.
contract PrecompileHealthBackend is IHealthSource {
    /// Placeholder. Replace with the published precompile addresses.
    address public constant POSITION_PRECOMPILE = 0x0000000000000000000000000000000000000800;
    address public constant MARK_PRECOMPILE = 0x0000000000000000000000000000000000000806;

    error NotLive();

    function position(address, uint32) external pure override returns (PositionData memory) {
        revert NotLive();
    }
}
