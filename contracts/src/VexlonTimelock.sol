// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// Admin of every Vexlon parameter. Owned by a Safe (2-of-3 on mainnet). Every call is
/// queued publicly and can only execute 48 hours later. The owner can cancel.
contract VexlonTimelock {
    uint256 public constant DELAY = 48 hours;
    uint256 public constant GRACE = 14 days;

    address public immutable owner;
    mapping(bytes32 => uint64) public eta;

    event Queued(bytes32 indexed id, address indexed target, bytes data, uint64 eta);
    event Executed(bytes32 indexed id, address indexed target, bytes data);
    event Cancelled(bytes32 indexed id);

    error NotOwner();
    error NotQueued();
    error TooEarly(uint64 eta);
    error Expired();
    error CallFailed(bytes reason);
    error ZeroOwner();

    constructor(address owner_) {
        if (owner_ == address(0)) revert ZeroOwner();
        owner = owner_;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    function idOf(address target, bytes calldata data, bytes32 salt) public pure returns (bytes32) {
        return keccak256(abi.encode(target, data, salt));
    }

    function queue(address target, bytes calldata data, bytes32 salt) external onlyOwner returns (bytes32 id) {
        id = idOf(target, data, salt);
        uint64 e = uint64(block.timestamp + DELAY);
        eta[id] = e;
        emit Queued(id, target, data, e);
    }

    function cancel(bytes32 id) external onlyOwner {
        if (eta[id] == 0) revert NotQueued();
        delete eta[id];
        emit Cancelled(id);
    }

    function execute(address target, bytes calldata data, bytes32 salt) external onlyOwner returns (bytes memory ret) {
        bytes32 id = idOf(target, data, salt);
        uint64 e = eta[id];
        if (e == 0) revert NotQueued();
        if (block.timestamp < e) revert TooEarly(e);
        if (block.timestamp > e + GRACE) revert Expired();
        delete eta[id];
        bool ok;
        (ok, ret) = target.call(data);
        if (!ok) revert CallFailed(ret);
        emit Executed(id, target, data);
    }
}
