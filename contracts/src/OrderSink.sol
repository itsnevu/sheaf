// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Timelocked} from "./lib/Timelocked.sol";
import {IOrderSink, Order} from "./interfaces/IVexlon.sol";

/// The single order path. Only Slicer may call it (bound once at deploy, never changeable).
/// Forwards IOC limit orders to the mock backend today and to the real CoreWriter backend
/// once the feature flag is flipped (48h timelock). The address never changes.
contract OrderSink is IOrderSink, Timelocked {
    IOrderSink public immutable mockBackend;
    address public slicer;

    event SlicerBound(address indexed slicer);
    event OrderSent(address indexed account, uint32 indexed asset, bool isBuy, uint64 sz, uint64 limitPx, bool reduceOnly);

    error NotSlicer();
    error SlicerAlreadyBound();
    error EmptyOrder();

    constructor(address admin_, IOrderSink mock_) Timelocked(admin_) {
        if (address(mock_) == address(0)) revert ZeroAddress();
        mockBackend = mock_;
    }

    function bindSlicer(address slicer_) external onlyAdmin {
        if (slicer != address(0)) revert SlicerAlreadyBound();
        if (slicer_ == address(0)) revert ZeroAddress();
        slicer = slicer_;
        emit SlicerBound(slicer_);
    }

    function backend() public view returns (IOrderSink) {
        return useReal ? IOrderSink(realBackend) : mockBackend;
    }

    function submit(Order calldata o) external override {
        if (msg.sender != slicer || slicer == address(0)) revert NotSlicer();
        if (o.sz == 0) revert EmptyOrder();
        backend().submit(o);
        emit OrderSent(o.account, o.asset, o.isBuy, o.sz, o.limitPx, o.reduceOnly);
    }
}

/// Real backend stub for ElysiumCoreWriter. Only the OrderSink router may call it. Until
/// the CoreWriter ABI is published it reverts. When the ABI lands: set the address, fill in
/// `_encode` with the published action layout (IOC limit order only), deploy, then queue the
/// flag on OrderSink. Nothing else in the system changes.
contract CoreWriterOrderBackend is IOrderSink {
    /// Placeholder. Replace with the published ElysiumCoreWriter address.
    address public constant CORE_WRITER = 0x3333333333333333333333333333333333333333;

    address public immutable router;

    error NotRouter();
    error NotLive();

    constructor(address router_) {
        router = router_;
    }

    function submit(Order calldata) external view override {
        if (msg.sender != router) revert NotRouter();
        revert NotLive();
    }
}
