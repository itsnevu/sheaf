// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {BackendRouter} from "./lib/BackendRouter.sol";
import {IHealthSource, PositionData} from "./interfaces/IVexlon.sol";

/// Permanent read address for position health. Forwards to its backend
/// (`real/HealthSourceReal.sol` on mainnet). Swapping the backend waits 48h.
contract HealthSource is IHealthSource, BackendRouter {
    uint256 public constant MAX_AGE = 3; // seconds

    error StaleHealth(uint64 updatedAt, uint256 nowTs);

    constructor(address admin_, address backend_) BackendRouter(admin_, backend_) {}

    /// Unchecked read: display, and the user's own reduce-only exits.
    function position(address account, uint32 asset) external view override returns (PositionData memory) {
        return IHealthSource(backend).position(account, asset);
    }

    /// Every automated action reads through this. Data older than MAX_AGE is refused.
    function readFresh(address account, uint32 asset) external view returns (PositionData memory p) {
        p = IHealthSource(backend).position(account, asset);
        if (p.updatedAt > block.timestamp || block.timestamp - p.updatedAt > MAX_AGE || p.markPx == 0) {
            revert StaleHealth(p.updatedAt, block.timestamp);
        }
    }
}
