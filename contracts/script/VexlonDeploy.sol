// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "../src/interfaces/IVexlon.sol";
import {MarketRegistry} from "../src/MarketRegistry.sol";
import {Rules} from "../src/Rules.sol";
import {Permission} from "../src/Permission.sol";
import {HealthSource} from "../src/HealthSource.sol";
import {OrderSink} from "../src/OrderSink.sol";
import {FeeEscrow} from "../src/FeeEscrow.sol";
import {RiskScore} from "../src/RiskScore.sol";
import {Slicer} from "../src/Slicer.sol";

struct Suite {
    MarketRegistry markets;
    Rules rules;
    Permission perms;
    HealthSource health;
    OrderSink sink;
    FeeEscrow fees;
    RiskScore risk;
    Slicer slicer;
}

/// Shared by tests and deploy scripts so every environment is wired identically.
/// The caller (test contract or broadcasting EOA) is the deployer: it binds the Slicer and
/// lists the initial markets, then seals. `admin` owns every later change.
library VexlonDeploy {
    uint256 internal constant FEE_PER_ACTION = 100_000; // 0.10 USDC

    function deploy(address admin, IERC20 usdc, address healthBackend, address orderBackend)
        internal
        returns (Suite memory s)
    {
        s.markets = new MarketRegistry(admin);
        s.rules = new Rules(s.markets);
        s.perms = new Permission();
        s.health = new HealthSource(admin, healthBackend);
        s.sink = new OrderSink(admin, orderBackend);
        s.fees = new FeeEscrow(usdc, FEE_PER_ACTION);
        s.risk = new RiskScore(s.health, s.rules);
        s.slicer = new Slicer(s.rules, s.perms, s.health, s.sink, s.fees, s.markets, s.risk);
        s.sink.bindSlicer(address(s.slicer));
        s.fees.bindSlicer(address(s.slicer));
    }

    /// HyperCore perp indexes: 0 BTC, 1 ETH, 5 SOL, 159 HYPE.
    function listDefaultMarkets(MarketRegistry m) internal {
        m.bootstrap(0, "BTC", 5_000_000e6, 40);
        m.bootstrap(1, "ETH", 2_500_000e6, 25);
        m.bootstrap(5, "SOL", 1_000_000e6, 20);
        m.bootstrap(159, "HYPE", 1_000_000e6, 10);
        m.seal();
    }
}
