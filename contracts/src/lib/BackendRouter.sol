// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// A permanent address whose backend can only change after a public 48 hour delay.
/// Callers bind to the router forever; only `backend` moves. On mainnet `admin` is the
/// VexlonTimelock owned by a Safe, so a swap waits 48h in the timelock and 48h here.
abstract contract BackendRouter {
    uint256 public constant SWAP_DELAY = 48 hours;

    address public admin;
    address public pendingAdmin;
    address public backend;
    address public queuedBackend;
    uint64 public queuedAt;

    event BackendQueued(address indexed next, uint64 executableAt);
    event BackendSwapped(address indexed previous, address indexed next);
    event BackendQueueCancelled(address indexed next);
    event AdminProposed(address indexed next);
    event AdminAccepted(address indexed next);

    error NotAdmin();
    error NothingQueued();
    error TooEarly(uint64 executableAt);
    error ZeroAddress();

    constructor(address admin_, address backend_) {
        if (admin_ == address(0) || backend_ == address(0)) revert ZeroAddress();
        admin = admin_;
        backend = backend_;
        emit BackendSwapped(address(0), backend_);
    }

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    function queueBackend(address next) external onlyAdmin {
        if (next == address(0)) revert ZeroAddress();
        queuedBackend = next;
        queuedAt = uint64(block.timestamp);
        emit BackendQueued(next, uint64(block.timestamp + SWAP_DELAY));
    }

    function applyBackend() external onlyAdmin {
        address next = queuedBackend;
        if (next == address(0)) revert NothingQueued();
        uint64 at = uint64(queuedAt + SWAP_DELAY);
        if (block.timestamp < at) revert TooEarly(at);
        emit BackendSwapped(backend, next);
        backend = next;
        queuedBackend = address(0);
        queuedAt = 0;
    }

    function cancelBackend() external onlyAdmin {
        if (queuedBackend == address(0)) revert NothingQueued();
        emit BackendQueueCancelled(queuedBackend);
        queuedBackend = address(0);
        queuedAt = 0;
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
}
