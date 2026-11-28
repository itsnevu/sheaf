# Vexlon

A non-custodial risk layer for perp positions on HyperCore. Vexlon watches a position's distance to liquidation and responds in stages under rules the user locks in advance. Vexlon never holds anyone's funds.

- You won't rewrite your own rules in a panic: loosening waits a 10 minute cooldown, tightening applies instantly.
- Your money never moves: the contracts hold no margin, and the agent can only send reduce-only orders.

Vexlon does not remove liquidation risk and guarantees no outcome. It is a tool.

## Status

| Part | Status |
| --- | --- |
| Contracts (8 + 2 mocks) | Build green |
| Unit, scenario, fork tests | 69 green (see "Running") |
| Invariants (6 required + 1 extra) | 2,000 runs x 25 depth, green |
| UI (Next.js + wagmi + viem, English) | Build green |
| Mainnet 99901 | **Not ready.** See "Mainnet readiness". |

## Mainnet readiness

Checked on 29 Nov 2026 against Elysium mainnet (99901): **not ready to deploy.**

| Blocker | Detail |
| --- | --- |
| No read precompile on 99901 | Candidate addresses (`0x...0800`, `0x...0806`) have no code and return empty data. `PrecompileHealthBackend` is a stub that reverts. |
| No CoreWriter on 99901 | `0x3333...3333` has no code. `CoreWriterOrderBackend` is a stub that reverts. |
| Only the mock path works | Without the two above, a mainnet deploy could only point at `MockCore`, a simulated core. Its positions are not real positions. Presenting that on mainnet as protection would be misleading, so the deploy script refuses any chain other than 99801. |
| USDC address incomplete | Only `0xb47c...0B65` is known. The full address must be supplied, not guessed. |
| No independent audit | The contracts have tests and invariants, not an audit. |
| Single-key admin | Admin is one EOA. For mainnet it should be a multisig: it controls the 48h backend flag and market listing. |

What has to happen before mainnet, in order:
1. Elysium publishes the read precompile and ElysiumCoreWriter ABIs and addresses.
2. Implement the two real backends (see "What to replace when the real ABI ships") and add fork tests that run against the real precompile.
3. Get the full USDC address, set a multisig admin, get an independent audit.
4. Add a mainnet deploy script that deploys **without** `MockCore` and wires the routers straight to the real backends.

## Architecture

```
             user                               keeper (anyone the user grants)
               |                                    |
   Rules  <----+  (rules, arm, cooldown)            |  alert / trim / autoFlatten
   Permission <+  (keeper scopes, revoke)           v
   FeeEscrow  <+  (USDC fee balance)  <--------  Slicer  ---- readFresh ---->  HealthSource (permanent address)
               |                       charge       |                              |-- mock: MockCore
               +-- flatten(...) ------------------->|                              '-- real: PrecompileHealthBackend (stub)
                   (always available)               |
                                                    v  the only order path
                                                OrderSink (permanent address)
                                                    |-- mock: MockCore
                                                    '-- real: CoreWriterOrderBackend (stub)
   RiskScore (view)  ---- reads ----> HealthSource
   MarketRegistry    ---- whitelist, notional cap, leverage cap
```

| Contract | Responsibility |
| --- | --- |
| `Permission.sol` | Agents per user, scopes (alert, trim, flatten), expiry, instant revoke |
| `Rules.sol` | Rule and bound validation, rule hash, arm/disarm, two rigidity levels, 10 minute cooldown |
| `Slicer.sol` | The slice(size, step, delay) primitive. One call = at most one slice. The only caller of OrderSink |
| `HealthSource.sol` | Permanent `IHealthSource` + real backend stub. Refuses data older than 3 seconds |
| `OrderSink.sol` | Permanent `IOrderSink` + real backend stub. Only Slicer may call it |
| `FeeEscrow.sol` | Per-user USDC fee balance, charged only when an action actually runs, paid to the keeper |
| `RiskScore.sol` | Distance to liquidation and risk score of one position, view only |
| `MarketRegistry.sol` | Market whitelist, notional cap, leverage cap. Admin can only tighten |
| `mocks/MockCore.sol` | Simulated perp core: health and order backend in one, with trade-only agent approval |
| `mocks/MockUSDC.sol` | 6-decimal test USDC, only when no real USDC address is given |

### Rules

v1 actions: **alert**, **partial trim**, **staged flatten**. Active by default: alert and trim.

Each threshold is a distance from mark price to liquidation price (bps of mark). An action fires when `distance <= threshold` and clears only once `distance >= threshold + tolerance band`. The tolerance band is mandatory (0.25% to 20%).

| Bound | Value |
| --- | --- |
| Step per slice | 1% to 50% of the position |
| Delay between slices | 60 seconds to 1 day |
| Steps per UTC day | 1 to 96, counted for alert and trim |
| Total trim | up to the rule's notional cap, never above the market cap |
| Slippage | 0.01% to 5%, IOC orders |
| Minimum slice | 1 USDC notional |

Rigidity:
- **Locked (default)**: tightening applies instantly. Anything else, including disarm and switching to Loose, is queued for 10 minutes. The current rule keeps working while the change waits.
- **Loose**: every change applies instantly.

Flatten is always available: the user's `Slicer.flatten` works in any state (locked or unarmed rule, zero fee balance, stale data, health source down, market disabled), with no cooldown, and it never disarms the rule.

## Permission limits

- The only action Vexlon can send to the core is an **IOC reduce-only order**. Vexlon never opens or increases a position.
- `OrderSink` accepts calls only from `Slicer`, bound once at deploy and never changeable.
- The user approves `OrderSink` as a **trade-only** agent on their own core account. The agent has no withdraw, transfer or approve action. In MockCore that approval allows `submit` and nothing else.
- Keepers get scopes (alert / trim / flatten) per user via `Permission`, optionally with an expiry, revocable instantly at any time.
- A keeper can only trigger slices the user's rule actually triggers, with delay, daily limit and notional cap enforced on-chain.
- The contracts never hold margin. The only tokens held are fee balances in `FeeEscrow`, which the user can withdraw at any time.
- The admin can only: list markets or tighten their caps, disable a market (flatten keeps working), and switch the health/order backend through a public 48 hour timelock. The admin cannot touch user rules, permissions or balances.

## Keeper trust

A keeper is trusted for **one thing only: showing up on time**. Direction, size and timing are enforced by the contracts. At worst a misbehaving keeper can:
- trigger slices that are valid under the rule you locked, and collect the per-action fee;
- trigger nothing.

A keeper cannot act outside thresholds, skip delays or daily limits, exceed the notional cap, execute on stale data, or move funds.

### If the keeper dies

The position stays intact and simply stops being watched. No orders are sent, no fee is charged, the rule stays armed, and margin is untouched (tested in `test_keeperDead_positionIntact`). The user can still:
- flatten at any time from the UI or directly via `Slicer.flatten`;
- trigger `trim`, `alert`, `autoFlatten` themselves (no fee), since a user is always permitted on their own position;
- appoint another keeper.

Anyone can run a keeper: `KEEPER_PRIVATE_KEY=0x... npm run keeper`.

## What to replace when the real ABI ships

The `HealthSource` and `OrderSink` addresses never change; only the backend behind them does.

1. **`contracts/src/HealthSource.sol` -> `PrecompileHealthBackend`**
   - Replace `POSITION_PRECOMPILE` and `MARK_PRECOMPILE` with the official precompile addresses.
   - Implement `position(account, asset)`: `staticcall` the precompile, decode per the official ABI, and fill `PositionData`: `szi`, `entryPx`, `markPx`, `liqPx`, `marginUsed`, `accountValue`, `updatedAt`.
   - Convert units to Vexlon's convention: size 1e8, price 1e8, USD 1e6. Hyperliquid-style precompiles use per-asset `szDecimals`, so a per-market decimals table (or a metadata precompile read) is needed.
   - `updatedAt`: if the precompile reads the latest L1 state in the same block, use `block.timestamp`. If an L1 timestamp is available, use it so the 3 second bound stays meaningful.
   - If the precompile does not return `liqPx`, compute it from account value and per-asset maintenance margin (see `MockCore._liq` for the formula).
2. **`contracts/src/OrderSink.sol` -> `CoreWriterOrderBackend`**
   - Replace `CORE_WRITER` with the ElysiumCoreWriter address.
   - Make `submit` encode **only** an IOC reduce-only limit order in the official layout (version, action id, asset, isBuy, limitPx, sz, reduceOnly, TIF=IOC, cloid), then call `sendRawAction`. Convert `limitPx` and `sz` to core decimals.
   - Confirm how an order is attributed to the user's account: most likely `OrderSink` must be an agent/API wallet approved by the user on the core. The UI approval step (`MockCore.approveAgent`) is replaced by the official agent approval action.
   - Keep the `msg.sender == router` check.
3. **Deploy the real backends**, then on each router: `queueFlag(true, <backend>)`, wait 48 hours, `applyFlag()`.
4. **UI**: the `/sim` page and the `MockCore` calls (agent approval, faucet) are replaced by the real core flow. `src/lib/config.ts` stays.
5. **Tests**: add fork tests that use the real backends once the precompile is live. The mock unit tests remain valid.

Unchanged: `Slicer`, `Rules`, `Permission`, `FeeEscrow`, `RiskScore`, `MarketRegistry`, the `HealthSource` and `OrderSink` addresses, the ABI used by the UI and integrators.

## Conservative decisions (from ambiguous spec points)

| Ambiguity | Decision |
| --- | --- |
| USDC address given truncated (`0xb47c...0B65`) | Deploy reads the full `USDC_ADDRESS` from env. Empty means a 6-decimal test USDC is deployed (testnet only). Never guessed. |
| "Stake" in USDC is undefined | Not built. Only a prepaid fee balance. Users can lose nothing to Vexlon beyond the per-action fee. |
| Who receives the fee | The keeper that executed the action. No treasury, no developer capital. Actions the user triggers themselves are not charged. |
| Mock/real feature flag | Held by the admin, but every change goes through a public 48 hour timelock. |
| Order direction | Every order is reduce-only. Vexlon never opens a position. |
| An automated flatten that has started | Runs to zero even if distance improves, in linear slices (25% of the starting size). A manual user flatten ends the automated run. |
| Daily limit | Counts alert and trim. Flatten is exempt so the exit is never blocked; it is still bound by the delay. |
| Notional cap when a rule changes | Each rule version gets its own trim budget. Lowering the cap is loosening, so it waits the cooldown. |
| When a cut is counted | When the order is sent (intent), not when filled. Fills can only be smaller, so `sum(cuts) <= cap` holds. |
| Stale health data | The 3 second bound is inclusive. Future timestamps and a zero mark are also refused. |
| What triggers read | Distance to liquidation price, not PnL, since that is what decides liquidation. |
| UI margin warning | "Thin" when free margin is under 25% of margin in use. "Critical" when free margin is zero or the position is already inside its trim threshold. |
| One user, many markets | At most 8 markets and 8 keepers per user, so loops stay bounded. |
| Mainnet | Not deployed. See "Mainnet readiness". |

## Running

```bash
# contracts
cd contracts
git clone --depth 1 https://github.com/foundry-rs/forge-std lib/forge-std   # once
forge build
forge test                       # unit, scenario, fork (testnet RPC), invariants at 2,000 runs
FOUNDRY_PROFILE=quick forge test # invariants at 200 runs for fast iteration

# UI
cd ..
npm install
npm run abi          # copy ABI + deployed addresses into src/lib
npm run dev          # http://localhost:3000
npm test             # vitest: UI risk math matches the contracts
npm run check:copy   # banned claims, emoji, old name
```

### Testnet deploy (99801)

```bash
# contracts/.env.deploy.local (gitignored)
DEPLOY_PRIVATE_KEY=0x...
USDC_ADDRESS=0x...   # optional, full address

cd contracts && ./deploy-testnet.sh
```

The script refuses any chain other than 99801 and writes the address file only on a real broadcast.

### UI routes

| Route | Content |
| --- | --- |
| `/` | Risk score of every position, exposure, fee balance, empty-fee warning |
| `/position/[asset]` | Health, distance to liquidation, free margin and warning, active rule, rigidity, flatten |
| `/rules` | Rule form: thresholds per action, tolerance band, step, delay, daily limit, cap, slippage, rigidity. Cooldown queue. Agent approval, fee balance, keeper |
| `/history` | Action history: time, action, size, price, distance then, trigger, tx hash |
| `/sim` | Testnet only: margin and positions on the simulated core, test USDC |

## Out of scope for v1

Hedging, combined portfolio, integrator registry, token, governance, vault, pool, LP, auto-entry into new positions, spot, lending, copy-trading.
