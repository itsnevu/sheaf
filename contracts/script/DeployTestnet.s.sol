// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {VexlonDeploy, Suite} from "./VexlonDeploy.sol";
import {MockCore} from "../src/mocks/MockCore.sol";
import {MockUSDC} from "../src/mocks/MockUSDC.sol";
import {IERC20} from "../src/interfaces/IVexlon.sol";

/// Testnet only: wires the routers to MockCore because the read precompile and
/// ElysiumCoreWriter are not on 99801. Mainnet uses DeployMainnet.s.sol, which has no mock.
/// forge script script/DeployTestnet.s.sol --rpc-url elysium_testnet --broadcast --private-key $DEPLOY_PRIVATE_KEY
/// Optional env: USDC_ADDRESS (full address). Without it a 6-decimal test USDC is deployed.
contract DeployTestnet is Script {
    function run() external {
        require(block.chainid == 99801, "testnet only (99801)");
        address usdcAddr = vm.envOr("USDC_ADDRESS", address(0));

        vm.startBroadcast();
        address admin = msg.sender;
        MockCore core = new MockCore(admin);
        if (usdcAddr == address(0)) usdcAddr = address(new MockUSDC());
        Suite memory s = VexlonDeploy.deploy(admin, IERC20(usdcAddr), address(core), address(core));
        VexlonDeploy.listDefaultMarkets(s.markets);
        uint32[] memory as_ = new uint32[](4);
        uint256[] memory px = new uint256[](4);
        (as_[0], as_[1], as_[2], as_[3]) = (0, 1, 5, 159);
        (px[0], px[1], px[2], px[3]) = (60_000e8, 3_000e8, 150e8, 40e8);
        core.setMarks(as_, px);
        vm.stopBroadcast();

        string memory o = "d";
        vm.serializeUint(o, "chainId", block.chainid);
        vm.serializeAddress(o, "admin", admin);
        vm.serializeAddress(o, "USDC", usdcAddr);
        vm.serializeAddress(o, "MockCore", address(core));
        vm.serializeAddress(o, "MarketRegistry", address(s.markets));
        vm.serializeAddress(o, "Rules", address(s.rules));
        vm.serializeAddress(o, "Permission", address(s.perms));
        vm.serializeAddress(o, "HealthSource", address(s.health));
        vm.serializeAddress(o, "OrderSink", address(s.sink));
        vm.serializeAddress(o, "FeeEscrow", address(s.fees));
        vm.serializeAddress(o, "RiskScore", address(s.risk));
        string memory json = vm.serializeAddress(o, "Slicer", address(s.slicer));
        // only a real broadcast records addresses; a dry run must not look like a deployment
        if (vm.isContext(VmSafe.ForgeContext.ScriptBroadcast)) vm.writeJson(json, "deployments/elysium-testnet-99801.json");
        console2.log(json);
    }
}
