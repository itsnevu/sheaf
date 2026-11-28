// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// Feature flag with a public 48 hour delay. A permanent router keeps its address; only the
/// backend it forwards to changes, and only after anyone could see the change coming.
abstract contract Timelocked {
    uint256 public constant FLAG_DELAY = 48 hours;

    address public admin;
    address public pendingAdmin;

    /// false = mock backend, true = real backend
    bool public useReal;
    address public realBackend;
    address public queuedReal;
    bool public queuedUseReal;
    uint64 public queuedAt;
    bool public hasQueued;

    event FlagQueued(bool useReal, address realBackend, uint64 executableAt);
    event FlagApplied(bool useReal, address realBackend);
    event FlagCancelled();
    event AdminProposed(address indexed next);
    event AdminAccepted(address indexed next);

    error NotAdmin();
    error NothingQueued();
    error TooEarly(uint64 executableAt);
    error ZeroAddress();

    constructor(address admin_) {
        if (admin_ == address(0)) revert ZeroAddress();
        admin = admin_;
    }

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    function queueFlag(bool useReal_, address realBackend_) external onlyAdmin {
        if (useReal_ && realBackend_ == address(0)) revert ZeroAddress();
        queuedUseReal = useReal_;
        queuedReal = realBackend_;
        queuedAt = uint64(block.timestamp);
        hasQueued = true;
        emit FlagQueued(useReal_, realBackend_, uint64(block.timestamp + FLAG_DELAY));
    }

    function applyFlag() external onlyAdmin {
        if (!hasQueued) revert NothingQueued();
        uint64 at = uint64(queuedAt + FLAG_DELAY);
        if (block.timestamp < at) revert TooEarly(at);
        useReal = queuedUseReal;
        realBackend = queuedReal;
        hasQueued = false;
        emit FlagApplied(useReal, realBackend);
    }

    function cancelFlag() external onlyAdmin {
        if (!hasQueued) revert NothingQueued();
        hasQueued = false;
        emit FlagCancelled();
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
