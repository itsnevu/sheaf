# Vexlon

A non-custodial risk layer for Hyperliquid perp positions, on HyperEVM. Vexlon watches a position's distance to liquidation and responds in stages under rules the user locks in advance. It never holds anyone's funds.

- You won't rewrite your own rules in a panic: loosening waits a 10 minute cooldown, tightening applies at once.
- Your funds stay yours: margin sits in your own vault, which only your wallet can withdraw from. Vexlon can only send it IOC orders.

Vexlon does not remove liquidation risk and promises no outcome. It is a tool. **Not audited yet.**

## Mainnet status (probe result)

`contracts/script/probe.sh` checks every mainnet dependency and writes [MAINNET_STATUS.md](MAINNET_STATUS.md). Last run on HyperEVM mainnet (999):

| Dependency | Status |
| --- | --- |
| USDC `0xb88339CB7199b77E23DB6E890353E22632Ba630f` | live, symbol `USDC`, 6 decimals |
| Safe 1.3.0 (proxy factory, L2 singleton, fallback handler) | live |
| Read precompiles (position, markPx, perpAssetInfo, accountMarginSummary) | live |
| CoreWriter `0x3333...3333` | live |

**Deployed** on HyperEVM mainnet (999), start block 52641896. Admin: 2-of-3 Safe `0x8A93f8b671F3d29A97D3d7811278b47960860DFe` behind the 48h timelock `0x7F9F78A40b1EaF762d9f7370f08d3Cf355214aC8`.

| Contract | Address |
| --- | --- |
| Slicer | `0xcE49C44D753F34a4CF8646b67Be11432c44AE773` |
| Rules | `0x5523A64DEAF5F2c3443E6f7Dc15423172e55008C` |
| Permission | `0x7a0E95d5070d01244E5Bb8e1eca68318b5347477` |
| HealthSource | `0x94C147ce478FF28bC3547C727E18E3Fa766Eb851` |
| OrderSink | `0x350C066bA6571C2c0d2f827D0E8d07aca9C92Ff3` |
| VaultFactory | `0xA1F8AD3de4F0483592efE98e3187bC52b734dd46` |
| FeeEscrow | `0x485D792F6949f698D046007eb8A8Cb8C4635EFbA` |
| RiskScore | `0x3B066bd06eBbfCcA4984cDdb424b3A0Eeef46676` |
| MarketRegistry | `0x85b8e3de4D4abb88ee7d80a21Dca4921ea6150C1` |

Full list: `contracts/deployments/hyperevm-mainnet-999.json`.

## Status

| Part | Status |
| --- | --- |
| Contracts | 14 contracts, about 1,210 nSLOC, build green |
| Tests | 116 pass, 0 skipped |
| Invariants | 11, each 2,000 runs x depth 25, with a reachability test proving hedges and unhedges are exercised |
| Fork tests | HyperEVM testnet (998): full flow and every hedge scenario. HyperEVM mainnet (999): USDC check, preflight, deploy refusal, full deploy path with Safe, timelock and a vault order through the live CoreWriter |
| UI | Landing plus app, typecheck, vitest, copy check and build green. Lighthouse mobile: performance 89, accessibility 100 |
| Mainnet | Deployed on HyperEVM mainnet (999); not audited. The review fixes of 2026-12-01 (Slicer alert pacing and hedge tracking, HealthSourceReal buffer) are in this repo but not yet on mainnet |

More: [AUDIT_SCOPE.md](AUDIT_SCOPE.md), [GRANT.md](GRANT.md), [BUILD_LOG.md](BUILD_LOG.md).

## Architecture

```
            user                                keeper (anyone the user grants a scope)
              |                                     |  alert / trim / hedge / autoFlatten / unhedge / portfolioTrim
  Rules <-----+ (rules, arm, cooldown)              v
  Permission <+ (keeper scopes, revoke)          Slicer ---- readFresh ---> HealthSource (permanent) --> HealthSourceReal --> read precompile
  FeeEscrow <-+ (USDC fee balance) <-- charge ---   |
              +-- flatten / unhedge (any state) --->|
                                                    v  the only order path
                                                 OrderSink (permanent) --> OrderSinkReal --> user's VexlonVault --> CoreWriter --> vault's HyperCore account
  RiskScore (view): per position, portfolio score, weakest first
  MarketRegistry: whitelist, notional cap, leverage cap
  Admin of everything: VexlonTimelock (48h) owned by a 2-of-3 Safe
```

| Contract | Responsibility |
| --- | --- |
| `Permission.sol` | Keeper agents per user, scopes, expiry, instant revoke |
| `Rules.sol` | Rule hash, bound validation, arm/disarm, loose/locked rigidity, 10 minute loosening cooldown |
| `Slicer.sol` | slice(size, step, delay). One slice per call. The only caller of OrderSink |
| `HealthSource.sol` | Permanent `IHealthSource`. Refuses data older than 3 seconds; on mainnet every read is live from the current block |
| `OrderSink.sol` | Permanent `IOrderSink`. Only the Slicer may call it |
| `real/HealthSourceReal.sol` | Reads HyperCore positions, mark, asset info and margin from the read precompile; computes liquidation price |
| `real/OrderSinkReal.sol` | Accepts only factory vaults; rounds size and price; calls the vault's `placeOrder` |
| `real/VexlonVault.sol` | `VexlonVault`: the user's own HyperCore account. Owner can do anything; Vexlon can only place IOC orders. `VaultFactory`: one vault per owner |
| `FeeEscrow.sol` | Prepaid USDC fees, charged only when an action runs, paid to the keeper |
| `RiskScore.sol` | View only: distance, risk, portfolio score, weakest-first ranking |
| `MarketRegistry.sol` | Whitelist and caps. Bootstrap once, then admin only; caps only tighten |
| `VexlonTimelock.sol` | 48h queue for every admin call, owned by the Safe |
| `lib/BackendRouter.sol` | Permanent address; backend swap waits 48h |
| `mocks/MockCore.sol`, `mocks/MockUSDC.sol` | Test fixtures and testnet only. Never on the mainnet path |

### The ladder

| Rung | Default distance | What it does |
| --- | --- | --- |
| Warn | 20% | On-chain alert, no order |
| Trim | 15% | Reduce-only slice of 10% of the position, then a pause |
| Hedge | 10% (off by default) | Opposite position on another market, capped at 70% of the main leg, auto-unhedge installed in the same step |
| Flatten | 5% (off by default) | Linear reduce-only slices until the position is gone |

An action fires when `distance <= threshold` and clears once `distance >= threshold + tolerance band`. The band is mandatory.

Auto-unhedge closes the hedge leg when distance is back above the hedge threshold plus band, when the rule is disarmed or hedging is switched off, when the main leg is closed, or at the rule's deadline (1 hour to 7 days). The user can close it at any time, in any state.

## Permission limits

- Vexlon sends IOC limit orders only. No withdraw, transfer or approve exists anywhere in it.
- Every order is reduce-only, except the slice that opens a hedge leg.
- HyperEVM's CoreWriter acts only on its caller's own HyperCore account, so each user trades from their own `VexlonVault`. The vault address is the user everywhere in Vexlon. Its Vexlon lane builds every order itself as an IOC limit order and accepts it only from the order backend pinned when the vault was created. Only the owner can deposit, withdraw or trade by hand.
- `OrderSink` only accepts the `Slicer`, bound once at deploy.
- Keepers hold scopes per user in `Permission` and can be revoked at once.
- Vexlon's shared contracts never hold margin. Margin sits in the user's own vault; the only tokens the shared contracts hold are fee balances in `FeeEscrow`, withdrawable at any time.
- Admin (timelock, 48h, Safe 2-of-3) can list markets, tighten caps, disable markets, and swap the read or order backend (48h in the timelock plus 48h in the router). It cannot touch rules, permissions, positions or fee balances. A swapped order backend reaches a vault only after that vault's owner calls `acceptBackend`; until then automated actions and the in-app flatten stop for that vault, and the owner can still close positions directly with `coreAction`.
- Exits that name no price (the user's flatten, an unhedge without data) are sent at mark +/- 5%, because HyperCore rejects prices far from the reference price. A move of more than 5% before the order lands leaves it unfilled.
- A hedge only opens on a market where the vault holds no position of its own, and an unhedge never closes more than the hedge-side position that is open.

## Keeper trust

A keeper is trusted for one thing: showing up. It can trigger slices your locked rule allows and collect the per-action fee, or trigger nothing. It cannot act outside thresholds, skip pacing, exceed caps, act on stale data, or move funds.

**If the keeper dies:** positions stay intact and simply stop being watched. No orders, no fees, the rule stays armed, margin untouched (`test_keeperDead_positionIntact`). You can still flatten, unhedge, trigger any rung yourself without a fee, or appoint another keeper. Anyone can run one: `KEEPER_PRIVATE_KEY=0x... npm run keeper`.

## Using a vault

1. `VaultFactory.create()` from your wallet. The vault's address is deterministic (`predict(owner)`).
2. Move margin to the vault's address on HyperCore. Positions you want watched must be opened from the vault (`coreAction` with a CoreWriter limit order, or any HyperCore action).
3. Through `vault.exec`: set and arm rules, deposit fees, grant a keeper, or flatten and unhedge yourself. The app does this for you.
4. To leave, use `coreAction` to move funds back to your wallet. Nothing in Vexlon can block it.

## Conservative decisions

| Ambiguity | Decision |
| --- | --- |
| USDC address | Circle's native USDC on HyperEVM, verified on-chain (symbol, decimals). Deploy fails on a mismatch. |
| Order path on HyperEVM | CoreWriter only acts on the caller's own account, so each user gets a vault instead of approving an agent. The vault's Vexlon lane can only express an IOC limit order. |
| Precompile freshness | A read reflects HyperCore state as of the current EVM block; reads are stamped with `block.timestamp`. |
| Admin | Safe 1.3.0 exists on 999, so a fresh 2-of-3 Safe; it owns a 48h timelock that administers everything. |
| Which parameter changes wait 48h | All of them, including tightening a market cap and disabling a market, since both can affect users' rules. |
| Liquidation price | Computed. Maintenance at the base margin tier plus a 10% buffer on every leg; cross margin approximates other legs with this asset's rate. HyperCore's higher tiers for very large positions are not modelled, so above the first tier the estimate can land late. |
| Hedge ratio | Max 70%. Hedge blocked, with a clear message, when free margin cannot carry it. |
| Hedge exit | Auto-unhedge mandatory, installed in the same step; deadline at most 7 days; the user can always close it. |
| Started automated flatten | Runs to zero even if distance improves; a manual flatten ends it. |
| Daily limit | Counts trim and hedge. Alerts pace on their own clock and never take a slot from a trim, hedge or flatten. Flatten and unhedge are exempt so the exit is never blocked. |
| Hedge market | While a hedge leg is open on a market, automated actions refuse that market as a main position. A keeper unhedge that sends no order charges no fee, and slices that never filled are dropped from the tracked leg. |
| Notional cap on rule change | Each rule version has its own trim budget; lowering the cap is loosening and waits the cooldown. |
| Block space | HyperEVM small blocks are about 1 s and 2M gas; pacing (minimum 10 s between slices) is a risk choice. Deploying needs big blocks. |
| Funding per day in the UI | From Hyperliquid's public hourly funding, times 24. Shown as an estimate; nothing on-chain depends on it. |
| Fee recipient | The keeper that executed the action. No treasury. Self-triggered actions carry no fee. |

## Running

```bash
cd contracts
git clone --depth 1 https://github.com/foundry-rs/forge-std lib/forge-std   # once
forge build
forge test                        # everything, invariants at 2,000 runs, fork tests use public RPCs
FOUNDRY_PROFILE=quick forge test  # invariants at 200 runs
./script/probe.sh                 # HyperEVM mainnet dependencies -> MAINNET_STATUS.md

cd ..
npm install
npm run abi          # ABIs and the deployment into src/lib
npm run dev          # http://localhost:3000
npm test             # vitest
npm run check:copy   # banned claims, emoji, old name
```

### Mainnet deploy (HyperEVM)

Fill `contracts/.env.deploy.local` (gitignored):

| Variable | What it needs |
| --- | --- |
| `DEPLOY_PRIVATE_KEY` | At least 0.03 HYPE on HyperEVM, and a HyperCore user (send it about 2 USDC on HyperCore once): the deploy switches it to big blocks |
| `SAFE_OWNERS` | Three different addresses, comma separated. They form the 2-of-3 Safe that owns the 48h timelock |
| `KEEPER_PRIVATE_KEY` | Optional. A different key with at least 0.05 HYPE; the keeper then runs on the VPS |

```bash
contracts/deploy-mainnet.sh --check   # every check plus a full simulation against live mainnet; sends nothing
contracts/deploy-mainnet.sh           # asks you to type DEPLOY, then deploys (about 25 minutes)
```

The script checks the chain, balances, owners and HyperCore registration, runs `probe.sh`, simulates the whole deploy, switches the deployer to big blocks (`scripts/big-blocks.mjs`, Slicer needs 5.4M gas), broadcasts one transaction per big block, switches big blocks off, verifies every contract and binding on-chain, syncs the ABIs, redeploys the web app and starts the keeper. Then commit `contracts/deployments/hyperevm-mainnet-999.json` and `src/lib/deployment.json`.

### Routes

| Route | Content |
| --- | --- |
| `/` | Landing: dot engine, halftone rings, live health demo, ladder, honest limits |
| `/dashboard` | Portfolio score, exposure, weakest-first positions, fee balance |
| `/position/[asset]` | Health, distance to liquidation, free margin warning, active rule, hedge leg, flatten and unhedge |
| `/rules` | Rule form with hedge preview: net exposure after hedge, funding per day, margin block. Vault creation, fees, keeper |
| `/history` | Actions with time, size, price, distance, trigger and tx hash |
| `/sim` | Testnet only |

## Out of scope for v1

Token, governance, pooled vault, pool, LP, auto-entry into new positions, spot, lending, RWA, tax, copy-trading.
