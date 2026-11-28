# Vexlon

A non-custodial risk layer for perp positions on HyperCore. Vexlon watches a position's distance to liquidation and responds in stages under rules the user locks in advance. It never holds anyone's funds.

- You won't rewrite your own rules in a panic: loosening waits a 10 minute cooldown, tightening applies at once.
- Your funds never leave your account: the contracts hold no margin, and the agent on your HyperCore account is trade-only.

Vexlon does not remove liquidation risk and promises no outcome. It is a tool. **Not audited yet.**

## Mainnet status (probe result)

`contracts/script/probe.sh` checks every mainnet dependency and writes [MAINNET_STATUS.md](MAINNET_STATUS.md). Last run on Elysium mainnet (99901):

| Dependency | Status |
| --- | --- |
| USDC `0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65` | live, symbol `USDC`, 6 decimals |
| Safe 1.3.0 (proxy factory, L2 singleton, fallback handler) | live |
| Read precompile (position, markPx, perpAssetInfo, accountMarginSummary) | **missing** |
| ElysiumCoreWriter predeploy | **missing**, address not published |

**Verdict: blocked.** `DeployMainnet.s.sol` refuses to run until the probe passes. Kinetiq's docs place the read precompile and ElysiumCoreWriter in an ArbOS upgrade about four weeks after the 9 November 2026 mainnet. Nothing is deployed to mainnet, so there are no addresses to list yet; they will be written to `contracts/deployments/elysium-mainnet-99901.json` and copied here by the deploy.

## Status

| Part | Status |
| --- | --- |
| Contracts | 12 contracts, 1,134 nSLOC, build green |
| Tests | 110 pass, 1 skipped by design (live precompile read, runs once it ships) |
| Invariants | 11, each 2,000 runs x depth 25, with a reachability test proving hedges and unhedges are exercised |
| Fork tests | Elysium testnet (99801): full flow and every hedge scenario. Elysium mainnet (99901): USDC check, deploy refusal, full deploy path with Safe and timelock |
| UI | Landing plus app, typecheck, vitest, copy check and build green. Lighthouse mobile: performance 89, accessibility 100 |
| Mainnet | Blocked on the read precompile and ElysiumCoreWriter (see above) |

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
                                                 OrderSink (permanent) --> OrderSinkReal --> ElysiumCoreWriter --> user's HyperCore account
  RiskScore (view): per position, portfolio score, weakest first
  MarketRegistry: whitelist, notional cap, leverage cap
  Admin of everything: VexlonTimelock (48h) owned by a 2-of-3 Safe
```

| Contract | Responsibility |
| --- | --- |
| `Permission.sol` | Keeper agents per user, scopes, expiry, instant revoke |
| `Rules.sol` | Rule hash, bound validation, arm/disarm, loose/locked rigidity, 10 minute loosening cooldown |
| `Slicer.sol` | slice(size, step, delay). One slice per call. The only caller of OrderSink |
| `HealthSource.sol` | Permanent `IHealthSource`. Refuses data older than 3 seconds |
| `OrderSink.sol` | Permanent `IOrderSink`. Only the Slicer may call it |
| `real/HealthSourceReal.sol` | Reads HyperCore positions, mark, asset info and margin from the read precompile; computes liquidation price |
| `real/OrderSinkReal.sol` | Encodes IOC limit orders for ElysiumCoreWriter on the user's own account |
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
- Orders land on the user's own HyperCore account through an API agent the user approves. HyperCore enforces that this agent can place and cancel orders but never withdraw or transfer. The user can revoke it with one native HyperCore action.
- `OrderSink` only accepts the `Slicer`, bound once at deploy.
- Keepers hold scopes per user in `Permission` and can be revoked at once.
- Contracts never hold margin. The only tokens held are fee balances in `FeeEscrow`, withdrawable at any time.
- Admin (timelock, 48h, Safe 2-of-3) can list markets, tighten caps, disable markets, and swap the read or order backend (48h in the timelock plus 48h in the router). It cannot touch rules, permissions, positions or fee balances.

## Keeper trust

A keeper is trusted for one thing: showing up. It can trigger slices your locked rule allows and collect the per-action fee, or trigger nothing. It cannot act outside thresholds, skip pacing, exceed caps, act on stale data, or move funds.

**If the keeper dies:** positions stay intact and simply stop being watched. No orders, no fees, the rule stays armed, margin untouched (`test_keeperDead_positionIntact`). You can still flatten, unhedge, trigger any rung yourself without a fee, or appoint another keeper. Anyone can run one: `KEEPER_PRIVATE_KEY=0x... npm run keeper`.

## What to replace when the real ABI ships

Kinetiq has not published the precompile addresses or the ElysiumCoreWriter ABI. The real backends are written in full against the best public layout and are tested against stand-ins etched at the candidate addresses. When the ABI ships:

1. Put the addresses in `contracts/config/mainnet.json`.
2. `HealthSourceReal`: confirm the L1Read layout for `position`, `markPx`, `perpAssetInfo`, `accountMarginSummary`; confirm that a stale native read reverts (otherwise stamp `updatedAt` from the response's HyperCore timestamp); confirm the maintenance margin rule.
3. `OrderSinkReal`: replace `IElysiumCoreWriter.sendRawAction(account, action)` with the published signature and the account binding (bind once, registrar).
4. Run `contracts/script/probe.sh`. When it says READY, run `DeployMainnet.s.sol`.

`Slicer`, `Rules`, `Permission`, `FeeEscrow`, `RiskScore`, `MarketRegistry` and the router addresses do not change.

## Conservative decisions

| Ambiguity | Decision |
| --- | --- |
| USDC address | Taken from Kinetiq's contract addresses page and verified on-chain (symbol, decimals). Deploy fails on a mismatch. |
| Precompile layout and ElysiumCoreWriter ABI | Not published. Backends implement the public L1Read and CoreWriter layouts, isolated behind routers so a wrong guess costs a 48h swap, not a redeploy. The mainnet deploy refuses until both answer on-chain. |
| Third-party shims at look-alike addresses | Not used. They are fed by a third-party keeper, not by the chain. |
| `0x3333...3333` | HyperEVM's CoreWriter, not Elysium's. Not probed. |
| Admin | Safe 1.3.0 exists on 99901, so a fresh 2-of-3 Safe; it owns a 48h timelock that administers everything. |
| Which parameter changes wait 48h | All of them, including tightening a market cap and disabling a market, since both can affect users' rules. |
| Liquidation price | Computed. Cross margin approximates other legs' maintenance with this asset's rate plus 10%, so triggers err early. |
| Hedge ratio | Max 70%. Hedge blocked, with a clear message, when free margin cannot carry it. |
| Hedge exit | Auto-unhedge mandatory, installed in the same step; deadline at most 7 days; the user can always close it. |
| Started automated flatten | Runs to zero even if distance improves; a manual flatten ends it. |
| Daily limit | Counts alert, trim, hedge. Flatten and unhedge are exempt so the exit is never blocked. |
| Notional cap on rule change | Each rule version has its own trim budget; lowering the cap is loosening and waits the cooldown. |
| Block space | Elysium blocks are 0.12 s, so pacing is a risk choice (minimum 10 s between slices), not a block-space workaround. |
| Funding per day in the UI | From Hyperliquid's public hourly funding, times 24. Shown as an estimate; nothing on-chain depends on it. |
| Fee recipient | The keeper that executed the action. No treasury. Self-triggered actions carry no fee. |

## Running

```bash
cd contracts
git clone --depth 1 https://github.com/foundry-rs/forge-std lib/forge-std   # once
forge build
forge test                        # everything, invariants at 2,000 runs, fork tests use public RPCs
FOUNDRY_PROFILE=quick forge test  # invariants at 200 runs
./script/probe.sh                 # mainnet dependencies -> MAINNET_STATUS.md

cd ..
npm install
npm run abi          # ABIs and the deployment into src/lib
npm run dev          # http://localhost:3000
npm test             # vitest
npm run check:copy   # banned claims, emoji, old name
```

### Mainnet deploy (blocked until the probe passes)

```bash
cd contracts
SAFE_OWNERS=0xOwnerA,0xOwnerB,0xOwnerC \
forge script script/DeployMainnet.s.sol --rpc-url https://rpc.elysium.kinetiq.xyz \
  --private-key $DEPLOY_PRIVATE_KEY --broadcast
```

### Testnet

`deploy-testnet.sh` deploys to 99801 with `MockCore` standing in for HyperCore, because the precompile and ElysiumCoreWriter do not exist there either. The app's `/sim` page only works on testnet.

### Routes

| Route | Content |
| --- | --- |
| `/` | Landing: dot engine, halftone rings, live health demo, ladder, honest limits |
| `/dashboard` | Portfolio score, exposure, weakest-first positions, fee balance |
| `/position/[asset]` | Health, distance to liquidation, free margin warning, active rule, hedge leg, flatten and unhedge |
| `/rules` | Rule form with hedge preview: net exposure after hedge, funding per day, margin block. Agent approval, fees, keeper |
| `/history` | Actions with time, size, price, distance, trigger and tx hash |
| `/sim` | Testnet only |

## Out of scope for v1

Token, governance, vault, pool, LP, auto-entry into new positions, spot, lending, RWA, tax, copy-trading.
