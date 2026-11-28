// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {VexlonDeploy, Suite} from "../../script/VexlonDeploy.sol";
import {MockCore} from "../../src/mocks/MockCore.sol";
import {MockUSDC} from "../../src/mocks/MockUSDC.sol";
import {IERC20, Rule, Rigidity, Act} from "../../src/interfaces/IVexlon.sol";
import {MarketRegistry} from "../../src/MarketRegistry.sol";
import {Rules} from "../../src/Rules.sol";
import {Permission} from "../../src/Permission.sol";
import {HealthSource} from "../../src/HealthSource.sol";
import {OrderSink} from "../../src/OrderSink.sol";
import {FeeEscrow} from "../../src/FeeEscrow.sol";
import {RiskScore} from "../../src/RiskScore.sol";
import {Slicer} from "../../src/Slicer.sol";

abstract contract Base is Test {
    uint32 internal constant BTC = 0;
    uint32 internal constant ETH = 1;
    uint32 internal constant SOL = 5;
    uint32 internal constant HYPE = 159;

    MockCore internal core;
    MockUSDC internal usdc;
    MarketRegistry internal markets;
    Rules internal rules;
    Permission internal perms;
    HealthSource internal health;
    OrderSink internal sink;
    FeeEscrow internal fees;
    RiskScore internal risk;
    Slicer internal slicer;

    address internal user = makeAddr("user");
    address internal keeper = makeAddr("keeper");
    address internal stranger = makeAddr("stranger");

    function setUp() public virtual {
        vm.warp(1_800_000_000);
        core = new MockCore(address(this));
        usdc = new MockUSDC();
        _deploySuite();
        core.setMark(BTC, 60_000e8);
        core.setMark(ETH, 3_000e8);
        core.setMark(SOL, 150e8);
        core.setMark(HYPE, 40e8);
    }

    function _deploySuite() internal {
        Suite memory s = VexlonDeploy.deploy(address(this), IERC20(address(usdc)), address(core), address(core));
        markets = s.markets;
        rules = s.rules;
        perms = s.perms;
        health = s.health;
        sink = s.sink;
        fees = s.fees;
        risk = s.risk;
        slicer = s.slicer;
        VexlonDeploy.listDefaultMarkets(markets);
    }

    /// Margin, a position, OrderSink approved as trade-only core agent, fees and a keeper.
    function _onboard(address who, uint32 asset, uint256 margin, int256 szi, uint256 feeUsd) internal {
        vm.startPrank(who);
        core.faucetMargin(margin);
        if (szi != 0) core.openPosition(asset, szi);
        core.approveAgent(address(sink), true);
        perms.grant(keeper, Act.ALL_SCOPES, 0);
        if (feeUsd > 0) {
            usdc.mint(who, feeUsd);
            usdc.approve(address(fees), feeUsd);
            fees.deposit(feeUsd);
        }
        vm.stopPrank();
    }

    function _rule(uint32 asset) internal view returns (Rule memory) {
        return rules.defaultRule(asset);
    }

    function _hedgeRule(uint32 asset, uint32 hedgeAsset) internal view returns (Rule memory r) {
        r = rules.defaultRule(asset);
        r.actions = Act.ALL;
        r.hedgeAsset = hedgeAsset;
        r.hedgeRatioBps = 5000;
        r.unhedgeAfter = 4 hours;
        r.delay = 60;
    }

    function _setArm(address who, uint32 asset, Rule memory r, Rigidity rig) internal {
        vm.startPrank(who);
        rules.setRule(asset, r, rig);
        rules.arm(asset);
        vm.stopPrank();
    }

    function _szi(address who, uint32 asset) internal view returns (int256) {
        return core.sziOf(who, asset);
    }

    function _skip(uint256 secs) internal {
        vm.warp(vm.getBlockTimestamp() + secs);
    }

    function _now() internal view returns (uint256) {
        return vm.getBlockTimestamp();
    }

    function _copy(Rule memory r) internal pure returns (Rule memory) {
        return abi.decode(abi.encode(r), (Rule));
    }

    function _dist(address who, uint32 asset) internal view returns (uint256) {
        return risk.positionRisk(who, asset).distanceBps;
    }
}
