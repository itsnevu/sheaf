# Vexlon audit scope

Repository branch `vexlon`, directory `contracts/`. Solidity 0.8.24, via-IR, Foundry. 12 contracts, 1,134 nSLOC.

**Not audited yet.**

| Contract | nSLOC | In one line |
| --- | --- | --- |
| `Slicer.sol` | 334 | The only caller of OrderSink. One paced slice per call: alert, trim, hedge, flatten, unhedge |
| `Rules.sol` | 204 | Rule validation, hash, arm/disarm, loose/locked rigidity with a 10 minute loosening cooldown |
| `RiskScore.sol` | 89 | View only: distance to liquidation, risk, portfolio score, weakest-first ranking |
| `MarketRegistry.sol` | 87 | Market whitelist and caps; bootstrap then sealed; tighten-only |
| `real/HealthSourceReal.sol` | 86 | Reads HyperCore positions from the read precompile (L1Read layout), computes liquidation price |
| `real/OrderSinkReal.sol` | 72 | Encodes IOC limit orders for ElysiumCoreWriter on the user's own account |
| `lib/BackendRouter.sol` | 60 | Permanent address, backend swappable after 48h |
| `FeeEscrow.sol` | 60 | Prepaid USDC fees, charged only on executed actions, paid to the keeper |
| `VexlonTimelock.sol` | 50 | 48h queue for every admin call, owned by a 2-of-3 Safe |
| `Permission.sol` | 47 | Keeper scopes per user, expiry, instant revoke |
| `OrderSink.sol` | 28 | Router for orders; only the bound Slicer may call |
| `HealthSource.sol` | 17 | Router for reads; refuses data older than 3 seconds |

Out of scope: `src/mocks/*` (test fixtures and testnet only, never on the mainnet path), `test/*`, `script/*`, the Next.js app, the keeper script.

---

## Slicer

**Does.** Executes at most one slice per call for a user and market: `alert`, `trim`, `hedge`, `autoFlatten`, `portfolioTrim`, `unhedge`, and the user's own `flatten`. Enforces trigger (distance <= threshold, hysteresis band), pacing (delay, daily steps), notional budget per rule version, hedge ratio, margin check, freshness (via `HealthSource.readFresh`) and fees.

**Trust and permissions.** Callers: the user, or an agent with the matching scope in `Permission`. Every order is reduce-only except the hedge-opening slice. The hedge leg's deadline and recover level are written in the same step that opens it.

**Look at.** Hysteresis latch and `flattenBase` state; the trim budget reset on rule version change; hedge accounting (`hedgeSzi` vs. fills that may be partial); `unhedge` by the user in any state; the `try` reads in `flatten`/`unhedge`; rounding in slice sizes; fee charging order (before the order is sent, whole call reverts on an empty balance).

## Rules

**Does.** Stores one rule per user and market (max 8 markets per user). Validates bounds and ladder order (alert >= trim >= hedge >= flatten), hedge ratio <= 70%, mandatory unhedge deadline. LOCKED: tightening instant, anything else queued for 10 minutes. LOOSE: instant.

**Look at.** `isTighter` completeness (a field treated as tightening that actually loosens); pending queue overwrite; `applyPending` re-validation after market caps tighten.

## RiskScore

**Does.** View-only scoring. Ranking excludes closed positions and sorts by risk then notional (insertion sort, max 8).

**Look at.** Division and edge cases (zero mark, liquidation already crossed, short with liquidation above mark).

## MarketRegistry

**Does.** Deployer lists initial markets and seals. Afterwards admin (the timelock) can list, tighten caps, disable. Disable stops escalations; flatten and unhedge keep working.

## HealthSourceReal

**Does.** `staticcall`s the read precompile for position, mark price, asset info and account margin summary; converts to 1e8 size/price and 1e6 USD; computes liquidation price (cross: other legs' maintenance approximated with this asset's rate plus 10%, so the estimate errs early; isolated: from isolated raw USD).

**Assumptions to verify when Kinetiq publishes the ABI.** Layout identical to HyperEVM L1Read; addresses; a native read reverts when stale (so `updatedAt = block.timestamp`); maintenance = 1 / (2 x max leverage).

## OrderSinkReal

**Does.** Router-only. Rounds size down to the lot, price to 5 significant figures toward the passive side, encodes version 1 / action 1 (limit order), TIF IOC, incrementing cloid, and calls `sendRawAction(account, action)`.

**Assumption to verify.** The `ElysiumCoreWriter` signature and how it binds to the user's HyperCore account. Kinetiq's docs describe bind-once plus a registrar; the exact ABI is not published.

## BackendRouter, HealthSource, OrderSink

**Does.** Permanent addresses. Backend swap: `queueBackend`, wait 48h, `applyBackend`. Two-step admin transfer. OrderSink's Slicer is bound once by the deployer.

**Look at.** Whether a malicious backend could cause harm beyond refusing service (it controls reads and order delivery for everyone, which is why the swap is delayed 48h in the router plus 48h in the timelock).

## FeeEscrow

**Does.** USDC deposits and withdrawals, `charge` only by the Slicer, fee paid to the executing keeper. Holds no margin.

**Look at.** `totalBalance` accounting; reverting transfers.

## VexlonTimelock

**Does.** Owner-only queue, cancel, execute after 48h, expires after 14 days.

## Permission

**Does.** Up to 8 agents per user, scope bits (alert 1, trim 2, flatten 4, hedge 8, unhedge 16), optional expiry, instant revoke.

---

## Invariants (all 2,000 runs x depth 25, `test/invariant`)

1. Sum of trims under a rule version <= that rule's notional cap
2. Steps today <= daily limit
3. Fee balances >= 0 and the escrow is fully backed
4. The user's flatten never reverts, in any state
5. OrderSink only reachable through the Slicer
6. No Vexlon contract ever holds margin or a position
7. Every active hedge has an auto-unhedge installed
8. Hedge ratio <= 70%
9. The user's unhedge never reverts while a hedge exists
10. The portfolio ranking never contains a closed position
11. Stale data never led to an executed automated action

`test_handlerReachesEveryAction` proves the handler actually executes trims, hedges and unhedges, so 7 to 9 are not passing vacuously.

## Keeper trust

A keeper is trusted only to show up. It can trigger slices the user's locked rule allows and collect the per-action fee, or do nothing. It cannot act outside thresholds, skip pacing, exceed caps, act on stale data, or move funds. If no keeper runs, positions stay intact and unwatched; the user keeps every exit.

## Permission limits

- Orders only: IOC limit orders. No withdraw, transfer or approve exists anywhere in Vexlon.
- HyperCore itself enforces that the user's API agent cannot withdraw.
- Admin (timelock, 48h, Safe 2-of-3) can list markets, tighten caps, disable markets, swap backends. It cannot touch rules, permissions, positions or fee balances.

## Deliberately not done

- No token, governance, vault, pool, LP, or developer capital
- No auto-entry into new positions; hedge is the only order that is not reduce-only
- No spot, lending, RWA, copy-trading
- No upgradeable proxies: contracts are immutable; only the two backends behind routers can change, after 48h + 48h
- No price oracle of its own: all data comes from HyperCore through the read precompile
- No liquidation guarantee: gaps can outrun staged slices
