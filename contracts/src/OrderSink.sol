// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {BackendRouter} from "./lib/BackendRouter.sol";
import {IOrderSink, Order} from "./interfaces/IVexlon.sol";

/// The single order path. Only Slicer may call it; the Slicer is bound once by the deployer
/// and can never change. Forwards IOC limit orders to its backend
/// (`real/OrderSinkReal.sol` on mainnet). Swapping the backend waits 48h.
contract OrderSink is IOrderSink, BackendRouter {
    address public immutable deployer;
    address public slicer;

    event SlicerBound(address indexed slicer);
    event OrderSent(address indexed account, uint32 indexed asset, bool isBuy, uint64 sz, uint64 limitPx, bool reduceOnly);

    error NotSlicer();
    error SlicerAlreadyBound();
    error EmptyOrder();

    constructor(address admin_, address backend_) BackendRouter(admin_, backend_) {
        deployer = msg.sender;
    }

    function bindSlicer(address slicer_) external {
        if (msg.sender != deployer) revert NotAdmin();
        if (slicer != address(0)) revert SlicerAlreadyBound();
        if (slicer_ == address(0)) revert ZeroAddress();
        slicer = slicer_;
        emit SlicerBound(slicer_);
    }

    function submit(Order calldata o) external override {
        if (msg.sender != slicer || slicer == address(0)) revert NotSlicer();
        if (o.sz == 0) revert EmptyOrder();
        IOrderSink(backend).submit(o);
        emit OrderSent(o.account, o.asset, o.isBuy, o.sz, o.limitPx, o.reduceOnly);
    }
}
