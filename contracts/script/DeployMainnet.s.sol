// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {VexlonDeploy, Suite} from "./VexlonDeploy.sol";
import {VexlonTimelock} from "../src/VexlonTimelock.sol";
import {HealthSourceReal} from "../src/real/HealthSourceReal.sol";
import {OrderSinkReal} from "../src/real/OrderSinkReal.sol";
import {VaultFactory} from "../src/real/VexlonVault.sol";
import {IERC20} from "../src/interfaces/IVexlon.sol";

interface ISafeProxyFactory {
    function createProxyWithNonce(address singleton, bytes memory initializer, uint256 saltNonce) external returns (address);
}

interface ISafe {
    function setup(
        address[] calldata owners,
        uint256 threshold,
        address to,
        bytes calldata data,
        address fallbackHandler,
        address paymentToken,
        uint256 payment,
        address paymentReceiver
    ) external;
    function getOwners() external view returns (address[] memory);
    function getThreshold() external view returns (uint256);
}

interface IERC20Meta {
    function symbol() external view returns (string memory);
    function decimals() external view returns (uint8);
}

/// HyperEVM mainnet (999) deploy. No mock anywhere: routers point straight at the real
/// backends, and orders reach HyperCore through each user's VexlonVault. Refuses to run unless
/// every dependency the probe checks is live. Admin of every contract is a VexlonTimelock (48h)
/// owned by a fresh 2-of-3 Safe.
///
/// The deployer must be on HyperEVM big blocks first: Slicer does not fit a 2M gas small block.
///   SAFE_OWNERS=0xA,0xB,0xC forge script script/DeployMainnet.s.sol \
///     --rpc-url https://rpc.hyperliquid.xyz/evm --private-key $DEPLOY_PRIVATE_KEY --broadcast
contract DeployMainnet is Script {
    struct Cfg {
        address usdc;
        address safeFactory;
        address safeSingleton;
        address safeFallback;
        address positionPc;
        address markPxPc;
        address perpInfoPc;
        address marginPc;
        address coreWriter;
        address existingSafe; // SAFE_ADDRESS: reuse this Safe instead of creating one
    }

    struct Out {
        address safe;
        VexlonTimelock timelock;
        HealthSourceReal healthBackend;
        OrderSinkReal orderBackend;
        VaultFactory vaults;
        Suite suite;
    }

    error WrongChain(uint256 chainId);
    error NotLive(string what, address at);
    error BadUsdc(string symbol, uint8 decimals);
    error BadOwners();

    function loadConfig() public view returns (Cfg memory c) {
        string memory json = vm.readFile("config/mainnet.json");
        c.usdc = vm.parseJsonAddress(json, ".usdc");
        c.safeFactory = vm.parseJsonAddress(json, ".safe.proxyFactory");
        c.safeSingleton = vm.parseJsonAddress(json, ".safe.singletonL2");
        c.safeFallback = vm.parseJsonAddress(json, ".safe.fallbackHandler");
        c.positionPc = vm.parseJsonAddress(json, ".readPrecompile.position");
        c.markPxPc = vm.parseJsonAddress(json, ".readPrecompile.markPx");
        c.perpInfoPc = vm.parseJsonAddress(json, ".readPrecompile.perpAssetInfo");
        c.marginPc = vm.parseJsonAddress(json, ".readPrecompile.accountMarginSummary");
        c.coreWriter = vm.parseJsonAddress(json, ".coreWriter");
        c.existingSafe = vm.envOr("SAFE_ADDRESS", address(0));
    }

    /// Checks everything that has bytecode. The HyperCore read precompiles are native to
    /// Hyperliquid nodes: forge simulates a script locally before broadcasting and cannot run
    /// them, so they are checked over RPC by script/probe.sh, which deploy-mainnet.sh runs
    /// first and requires to say READY.
    function preflight(Cfg memory c) public view {
        if (block.chainid != 999) revert WrongChain(block.chainid);
        IERC20Meta u = IERC20Meta(c.usdc);
        string memory sym = u.symbol();
        uint8 dec = u.decimals();
        if (keccak256(bytes(sym)) != keccak256("USDC") || dec != 6) revert BadUsdc(sym, dec);
        _live("safe factory", c.safeFactory);
        _live("safe singleton", c.safeSingleton);
        _live("safe fallback", c.safeFallback);
        _live("CoreWriter", c.coreWriter);
    }

    function _live(string memory what, address a) internal view {
        if (a.code.length == 0) revert NotLive(what, a);
    }

    function deployWith(Cfg memory c, address[] memory owners) public returns (Out memory o) {
        preflight(c);
        if (
            owners.length != 3 || owners[0] == address(0) || owners[1] == address(0) || owners[2] == address(0)
                || owners[0] == owners[1] || owners[1] == owners[2] || owners[0] == owners[2]
        ) {
            revert BadOwners();
        }
        bytes memory init = abi.encodeCall(
            ISafe.setup, (owners, 2, address(0), bytes(""), c.safeFallback, address(0), 0, address(0))
        );
        if (c.existingSafe != address(0)) {
            // a redeploy keeps the same admin: the Safe must have exactly these owners, 2-of-3
            o.safe = c.existingSafe;
            _live("existing Safe", o.safe);
            address[] memory cur = ISafe(o.safe).getOwners();
            if (ISafe(o.safe).getThreshold() != 2 || cur.length != 3) revert BadOwners();
            for (uint256 i; i < 3; ++i) {
                if (cur[i] != owners[0] && cur[i] != owners[1] && cur[i] != owners[2]) revert BadOwners();
            }
        } else {
            o.safe = ISafeProxyFactory(c.safeFactory).createProxyWithNonce(c.safeSingleton, init, uint256(keccak256("vexlon")));
        }
        o.timelock = new VexlonTimelock(o.safe);
        o.healthBackend = new HealthSourceReal(c.positionPc, c.markPxPc, c.perpInfoPc, c.marginPc);
        o.orderBackend = new OrderSinkReal(c.perpInfoPc, c.markPxPc, c.positionPc);
        o.suite = VexlonDeploy.deploy(address(o.timelock), IERC20(c.usdc), address(o.healthBackend), address(o.orderBackend));
        o.vaults = new VaultFactory(address(o.suite.sink), c.coreWriter);
        o.orderBackend.bind(address(o.suite.sink), o.vaults);
        VexlonDeploy.listDefaultMarkets(o.suite.markets);
    }

    function run() external {
        Cfg memory c = loadConfig();
        address[] memory owners = vm.envAddress("SAFE_OWNERS", ",");
        vm.startBroadcast();
        Out memory o = deployWith(c, owners);
        vm.stopBroadcast();

        string memory k = "m";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeUint(k, "startBlock", block.number); // the keeper scans events from here
        vm.serializeAddress(k, "Safe", o.safe);
        vm.serializeAddress(k, "VexlonTimelock", address(o.timelock));
        vm.serializeAddress(k, "USDC", c.usdc);
        vm.serializeAddress(k, "HealthSourceReal", address(o.healthBackend));
        vm.serializeAddress(k, "OrderSinkReal", address(o.orderBackend));
        vm.serializeAddress(k, "VaultFactory", address(o.vaults));
        vm.serializeAddress(k, "MarketRegistry", address(o.suite.markets));
        vm.serializeAddress(k, "Rules", address(o.suite.rules));
        vm.serializeAddress(k, "Permission", address(o.suite.perms));
        vm.serializeAddress(k, "HealthSource", address(o.suite.health));
        vm.serializeAddress(k, "OrderSink", address(o.suite.sink));
        vm.serializeAddress(k, "FeeEscrow", address(o.suite.fees));
        vm.serializeAddress(k, "RiskScore", address(o.suite.risk));
        string memory json = vm.serializeAddress(k, "Slicer", address(o.suite.slicer));
        if (vm.isContext(VmSafe.ForgeContext.ScriptBroadcast)) {
            vm.writeJson(json, "deployments/hyperevm-mainnet-999.json");
        }
        console2.log(json);
    }
}
