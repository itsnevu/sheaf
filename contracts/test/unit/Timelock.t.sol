// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {VexlonTimelock} from "../../src/VexlonTimelock.sol";

contract Target {
    uint256 public v;

    function set(uint256 x) external {
        v = x;
    }
}

contract TimelockTest is Test {
    VexlonTimelock tl;
    Target t;
    address safe = makeAddr("safe");

    function setUp() public {
        tl = new VexlonTimelock(safe);
        t = new Target();
    }

    function test_queueWaitExecute() public {
        bytes memory data = abi.encodeCall(Target.set, (7));
        vm.prank(safe);
        tl.queue(address(t), data, 0);
        vm.prank(safe);
        vm.expectRevert();
        tl.execute(address(t), data, 0);
        vm.warp(vm.getBlockTimestamp() + 48 hours);
        vm.prank(safe);
        tl.execute(address(t), data, 0);
        assertEq(t.v(), 7);
        vm.prank(safe);
        vm.expectRevert(VexlonTimelock.NotQueued.selector);
        tl.execute(address(t), data, 0);
    }

    function test_onlyOwnerCancelExpiry() public {
        bytes memory data = abi.encodeCall(Target.set, (1));
        vm.expectRevert(VexlonTimelock.NotOwner.selector);
        tl.queue(address(t), data, 0);
        vm.prank(safe);
        bytes32 id = tl.queue(address(t), data, 0);
        vm.prank(safe);
        tl.cancel(id);
        vm.prank(safe);
        tl.queue(address(t), data, 0);
        vm.warp(vm.getBlockTimestamp() + 48 hours + 14 days + 1);
        vm.prank(safe);
        vm.expectRevert(VexlonTimelock.Expired.selector);
        tl.execute(address(t), data, 0);
    }
}
