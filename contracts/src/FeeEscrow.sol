// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "./interfaces/IVexlon.sol";

/// Holds only prepaid action fees (USDC), never margin. A fee is charged only when an
/// action actually executes, and goes to the keeper that executed it. Users can withdraw
/// their unused fee balance at any time.
contract FeeEscrow {
    IERC20 public immutable usdc;
    uint256 public immutable feePerAction; // USDC 1e6
    address public slicer;
    address public immutable deployer;

    mapping(address => uint256) public balanceOf;
    uint256 public totalBalance;

    event Deposited(address indexed user, uint256 amount);
    event Withdrawn(address indexed user, uint256 amount);
    event Charged(address indexed user, address indexed keeper, uint256 amount);
    event SlicerBound(address indexed slicer);

    error NotSlicer();
    error InsufficientFee(uint256 balance, uint256 needed);
    error TransferFailed();
    error AlreadyBound();
    error ZeroAmount();

    constructor(IERC20 usdc_, uint256 feePerAction_) {
        usdc = usdc_;
        feePerAction = feePerAction_;
        deployer = msg.sender;
    }

    function bindSlicer(address slicer_) external {
        if (msg.sender != deployer || slicer != address(0) || slicer_ == address(0)) revert AlreadyBound();
        slicer = slicer_;
        emit SlicerBound(slicer_);
    }

    function deposit(uint256 amount) external {
        if (amount == 0) revert ZeroAmount();
        if (!usdc.transferFrom(msg.sender, address(this), amount)) revert TransferFailed();
        balanceOf[msg.sender] += amount;
        totalBalance += amount;
        emit Deposited(msg.sender, amount);
    }

    function withdraw(uint256 amount) external {
        if (amount == 0) revert ZeroAmount();
        uint256 bal = balanceOf[msg.sender];
        if (amount > bal) revert InsufficientFee(bal, amount);
        balanceOf[msg.sender] = bal - amount;
        totalBalance -= amount;
        if (!usdc.transfer(msg.sender, amount)) revert TransferFailed();
        emit Withdrawn(msg.sender, amount);
    }

    function canPay(address user) external view returns (bool) {
        return balanceOf[user] >= feePerAction;
    }

    /// Reverts (and with it the whole action) when the balance cannot cover the fee.
    function charge(address user, address keeper) external returns (uint256) {
        if (msg.sender != slicer) revert NotSlicer();
        uint256 fee = feePerAction;
        if (fee == 0) return 0;
        uint256 bal = balanceOf[user];
        if (bal < fee) revert InsufficientFee(bal, fee);
        balanceOf[user] = bal - fee;
        totalBalance -= fee;
        if (!usdc.transfer(keeper, fee)) revert TransferFailed();
        emit Charged(user, keeper, fee);
        return fee;
    }
}
