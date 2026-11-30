# Vexlon audit scope

Repository branch `vexlon`, directory `contracts/`. Solidity 0.8.24, via-IR, Foundry. 14 contracts, about 1,210 nSLOC. Target chain: HyperEVM mainnet (999).

**Not audited yet.**

| Contract | nSLOC | In one line |
| --- | --- | --- |
| `Slicer.sol` | 334 | The only caller of OrderSink. One paced slice per call: alert, trim, hedge, flatten, unhedge |
| `Rules.sol` | 204 | Rule validation, hash, arm/disarm, loose/locked rigidity with a 10 minute loosening cooldown |
| `RiskScore.sol` | 89 | View only: distance to liquidation, risk, portfolio score, weakest-first ranking |
| `MarketRegistry.sol` | 87 | Market whitelist and caps; bootstrap then sealed; tighten-only |
| `real/HealthSourceReal.sol` | 86 | Reads HyperCore positions from the read precompile (L1Read layout), computes liquidation price |
| `real/VexlonVault.sol` | ~85 | `VexlonVault`: the user's own HyperCore account; owner lane for everything, Vexlon lane for IOC orders only. `VaultFactory`: one vault per owner |
| `real/OrderSinkReal.sol` | ~62 | Checks the account is a factory vault, rounds size and price, calls the vault's `placeOrder` |
| `lib/BackendRouter.sol` | 60 | Permanent address, backend swappable after 48h |
| `FeeEscrow.sol` | 60 | Prepaid USDC fees, charged only on executed actions, paid to the keeper |
| `VexlonTimelock.sol` | 50 | 48h queue for every admin call, owned by a 2-of-3 Safe |
| `Permission.sol` | 47 | Keeper scopes per user, expiry, instant revoke |
| `OrderSink.sol` | 28 | Router for orders; only the bound Slicer may call |
| `HealthSource.sol` | 17 | Router for reads; Refuses data older than 3 seconds; on mainnet every read is live from the current block |

Out of scope: `src/mocks/*` (test fixtures and testnet only, never on the mainnet path), `test/*`, `script/*`, the Next.js app, the keeper script.

---

## Slicer

**Does.** Executes at most one slice per call for a user and market: `alert`, `trim`, `hedge`, `autoFlatten`, `portfolioTrim`, `unhedge`, and the user's own `flatten`. Enforces trigger (distance <= threshold, hysteresis band), pacing (delay, daily steps), notional budget per rule version, hedge ratio, margin check, freshness (via `HealthSource.readFresh`) and fees.

**Trust and permissions.** Callers: the user (on mainnet, the user's vault via `exec`), or an agent with the matching scope in `Permission`. Every order is reduce-only except the hedge-opening slice. The hedge leg's deadline and recover level are written in the same step that opens it.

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

**Does.** `staticcall`s the read precompile for position, mark price, asset info and account margin summary; converts to 1e8 size/price and 1e6 USD; computes liquidation price (maintenance at the base margin tier plus a 10% buffer on every leg; cross: other legs approximated with this asset's rate; higher tiers for very large positions not modelled; isolated: from isolated raw USD).

**Assumptions to verify.** Layout matches HyperEVM L1Read (verified live on 999 for all four reads); a read reflects HyperCore state as of the current EVM block (so `updatedAt = block.timestamp`); maintenance = 1 / (2 x max leverage).

## OrderSinkReal

**Does.** Router-only. Refuses any account that is not a `VaultFactory` vault. Turns an open-ended exit limit (1 or uint64 max) into mark +/- 5% from the markPx precompile. Rounds size down to the lot, price to 5 significant figures toward the passive side, increments the cloid and calls the vault's `placeOrder`. Router and factory are bound once by the deployer.

## VexlonVault, VaultFactory

**Why.** HyperEVM's CoreWriter (`0x3333...3333`) acts only on its caller's own HyperCore account, so a contract cannot trade a wallet's account. Each user's position lives in their own vault, and the vault address is the user everywhere in Vexlon (rules, grants, fees, health reads).

**Does.** Owner lane: `exec` (any call), `coreAction` (any raw HyperCore action) and `acceptBackend`, owner only. Vexlon lane: `placeOrder`, callable only by `orderBackend`, the backend pinned at creation (or later accepted by the owner), builds version 1 / action 1 (limit order) with TIF IOC itself, so no other action id can pass. Factory: one vault per owner via CREATE2, `isVault` registry.

**Look at.** That the Vexlon lane cannot express anything but an IOC limit order; that `exec` cannot be reached by anyone but the owner; that an admin backend swap never reaches a vault without its owner's `acceptBackend`; that the owner's own `flatten` through `exec` behaves exactly like a wallet's.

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

## Internal review, 2026-11-30 (not an independent audit)

| # | Severity | Finding | Status |
| --- | --- | --- | --- |
| 1 | High | The user's own flatten (and unhedge without data) sent limit 1 or uint64 max, which HyperCore rejects; the transaction succeeded while nothing closed | Fixed: `OrderSinkReal.exitLimit` sends mark +/- 5% |
| 2 | High | Vaults trusted whatever backend the router pointed at, so a compromised admin could, after 96h, send any order from every vault | Fixed: backend pinned per vault, owner opt-in via `acceptBackend` |
| 3 | Medium | Hedge state is recorded at intent; an own position on the hedge market could be cut by the hedge or by a reduce-only unhedge of a hedge that never filled | Fixed: hedge refused on a market with an own position; unhedge capped at the open hedge-side size |
| 4 | Medium | Maintenance margin uses 1 / (2 x max leverage) and ignores tiered margin tables, so very large positions trigger late | Open: keep rule notional caps below the first tier, or read margin tables |
| 5 | Low | Freshness check cannot fire on HyperEVM (reads stamped with block.timestamp); invariant 11 is vacuous there | Open, documented |
| 6 | Low | `uint16(asset)` and the hard-coded perp list 0 would read the wrong market for a builder-deployed perp | Fixed: registry refuses index >= 10000, health source refuses > uint16 |
| 7 | Low | Keeper fee is paid even when the IOC order does not fill | Open, bounded by pacing and daily limits. A keeper unhedge that sends no order now charges no fee |
| 8 | Info | Market caps can only be tightened, so launch caps are permanent | Kept at defaults; limit exposure off-chain for the soft launch |
| 9 | Info | Vault ownership is not transferable; a lost owner key locks the vault | Open, stated in the UI |

Slither: no true positives (reentrancy reports are behind `nonReentrant` with trusted callees).

## Invariants (all 2,000 runs x depth 25, `test/invariant`)

1. Sum of trims under a rule version <= that rule's notional cap
2. Steps today <= daily limit
3. Fee balances >= 0 and the escrow is fully backed
4. The user's flatten never reverts, in any state
5. OrderSink only reachable through the Slicer
6. No shared Vexlon contract ever holds margin or a position (a user's own vault does, by design)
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
- The vault's Vexlon lane accepts only IOC limit orders from the current order backend. Only the vault owner can withdraw or transfer.
- Admin (timelock, 48h, Safe 2-of-3) can list markets, tighten caps, disable markets, swap backends. It cannot touch rules, permissions, positions or fee balances.

## Deliberately not done

- No token, governance, pooled vault, pool, LP, or developer capital (each user's `VexlonVault` holds only that user's own funds)
- No auto-entry into new positions; hedge is the only order that is not reduce-only
- No spot, lending, RWA, copy-trading
- No upgradeable proxies: contracts are immutable; only the two backends behind routers can change, after 48h + 48h
- No price oracle of its own: all data comes from HyperCore through the read precompile
- No liquidation guarantee: gaps can outrun staged slices
