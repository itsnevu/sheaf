# Vexlon: a non-custodial risk layer for perp positions

Version 1.0, November 2026. Draft. The contracts have not been audited.

## Abstract

Vexlon is a non-custodial risk layer for Hyperliquid perp positions, built on HyperEVM. It measures each position's distance to liquidation and responds in stages (warn, trim, hedge, flatten) under a rule the user locks in advance. Margin stays in a vault that only the user's wallet can withdraw from; Vexlon can only send that vault IOC limit orders, almost all of them reduce-only. Keepers trigger one paced step at a time and are trusted only to show up. Admin power sits behind a 48 hour timelock owned by a 2-of-3 Safe and cannot touch rules, permissions, positions or fee balances.

Vexlon does not remove liquidation risk and promises no outcome. It is a tool.

## 1. Problem

Liquidation rarely comes out of nowhere. Price walks toward the liquidation price, and the right response is usually small and early: cut a little, hedge a little, and close everything only if the move continues. Traders know this and still fail at it, for three reasons:

1. **Timing.** The move happens while nobody is watching.
2. **Discipline.** Under stress, people loosen their own plan: they widen stops, add margin late, or wait for a bounce.
3. **Custody.** Existing automation usually asks for funds or broad trading keys, which trades one risk for another.

Vexlon addresses all three: the chain watches and acts on time, a locked rule makes loosening slow, and funds never leave the user's own account.

## 2. Design goals

- **Non-custodial.** No path in Vexlon moves funds. No withdraw, transfer or approve exists in it.
- **Rule-bound.** Every automated action must be allowed by a rule the user set, and emits that rule's hash.
- **Paced.** At most one slice per call, with enforced delays and caps.
- **Exit always open.** The user's own flatten and unhedge work in every state.
- **Minimal trust.** Keepers, admin and data feeds each have narrow, enumerated powers.
- **Honest.** Limits are stated, not hidden.

## 3. Measuring risk

Every trigger uses distance to liquidation:

```
distance = |mark - liquidationPrice| / mark
```

Distance, not profit and loss, decides liquidation, so it is the only input to the ladder.

The liquidation price is computed on-chain from HyperCore's read precompiles (position, mark price, asset info, account margin summary). Maintenance is taken at the market's base margin tier plus a 10% buffer on every leg; in cross margin the account's other positions are approximated with this asset's rate. HyperCore's higher margin tiers for very large positions are not modelled. On mainnet every read is live HyperCore state from the current block; the permanent read address also refuses any backend data older than 3 seconds.

**Risk score.** Each position scores 0% at 30% or more distance, rising linearly to 100% at the liquidation price. The portfolio score is the notional-weighted average over open positions. Positions are ranked weakest first (highest risk, then largest notional); a portfolio trim acts on the top of that list under that position's own rule.

## 4. The action ladder

Four rungs, lightest first. The user chooses thresholds; the order must hold (warn >= trim >= hedge >= flatten).

| Rung | Default distance | Action |
| --- | --- | --- |
| Warn | 20% | On-chain alert, no order |
| Trim | 15% | Reduce-only slice of 10% of the position, then a pause |
| Hedge | 10% (off by default) | Partial opposite position on another market, at most 70% of the main leg, with its exit installed in the same step |
| Flatten | 5% (off by default) | Reduce-only slices of 25% of the starting size until the position is gone |

**Hysteresis.** A rung fires when `distance <= threshold` and stays active until `distance >= threshold + band`. The band is mandatory (0.25% to 20%), so a position hovering at the line does not flip on and off.

**Pacing.** One slice per call; at least 10 seconds between slices (up to one day); at most 96 trim and hedge steps per UTC day (alerts pace on their own clock and never take a slot from another rung); trims bounded by the rule's total notional cap. Flatten and unhedge are exempt from the daily limit so the exit is never blocked. A started automated flatten runs to zero even if distance improves; a manual flatten ends it.

### Rule bounds

| Field | Range |
| --- | --- |
| Step per slice | 1% to 50% of the position |
| Delay between slices | 10 seconds to 1 day |
| Daily step limit | 1 to 96 |
| Total trim cap | Up to the market's notional cap |
| Max slippage | 0.01% to 5% (IOC orders) |
| Minimum slice | 1 USDC notional |

## 5. Rigidity: protecting the user from themself

A rule is either **Locked** (default) or **Loose**.

- **Locked.** A change at least as protective as the current rule applies at once: earlier thresholds, a wider band, bigger steps, shorter delays, a higher cap, turning a rung on. Anything else, including disarming and switching to Loose, waits a 10 minute cooldown. The current rule keeps working during the wait, and the change can be cancelled.
- **Loose.** Every change applies at once.

The asymmetry is the point: the moment a trader most wants to loosen a rule is usually the moment they should not. Closing the position by hand is never delayed.

## 6. Hedging and auto-unhedge

The hedge rung opens a partial opposite position on a different market the user chooses, sized in steps up to a ratio of the main leg (at most 70%). It is the only Vexlon order that is not reduce-only. A hedge opens only on a market where the vault holds no position of its own.

Before arming, the app shows net exposure after the hedge, an estimate of funding per day (Hyperliquid's hourly rate times 24, informational only) and the margin the full hedge needs. If free margin cannot carry it, arming is blocked and the contract refuses the hedge.

Every hedge installs its exit in the same step. The hedge leg is closed when:

- distance is back above the hedge threshold plus band,
- the rule is disarmed or hedging is switched off,
- the main leg is closed, or
- the rule's deadline passes (1 hour to 7 days).

An unhedge never closes more than the hedge-side position that is open, hedge slices that never filled are dropped from the tracked leg, and a keeper unhedge that sends no order charges no fee. While a hedge leg is open on a market, automated actions refuse that market as a main position. The user can close the hedge at any time, in any state.

## 7. Architecture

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
| `Slicer` | The slice primitive: one paced slice per call. The only caller of `OrderSink` |
| `Rules` | Rule validation and hash, arm and disarm, rigidity, cooldown |
| `Permission` | Keeper scopes per user, expiry, instant revoke |
| `HealthSource` | Permanent read address; Refuses data older than 3 seconds; on mainnet every read is live from the current block |
| `OrderSink` | Permanent order address; only the `Slicer` may call it |
| `HealthSourceReal` | Reads HyperCore state and computes the liquidation price |
| `OrderSinkReal` | Accepts only factory vaults; rounds size and price; calls the vault |
| `VexlonVault` / `VaultFactory` | The user's own HyperCore account, one per owner |
| `FeeEscrow` | Prepaid USDC fees, charged only on executed actions |
| `RiskScore` | View only: distance, risk, portfolio score, ranking |
| `MarketRegistry` | Market whitelist with notional and leverage caps; caps only tighten |
| `VexlonTimelock` | 48 hour queue for every admin call, owned by the Safe |
| `BackendRouter` | Keeps addresses permanent; a backend swap waits 48 hours |

### Why a vault per user

HyperEVM's CoreWriter acts only on its caller's own HyperCore account. Instead of asking users to approve a shared agent, each user gets a `VexlonVault`: their own account, created deterministically by `VaultFactory`. The vault's address is the user everywhere in Vexlon.

The vault has two lanes:

- **Owner lane.** The owner can deposit, withdraw, trade by hand and call any HyperCore action. Nothing in Vexlon can block it.
- **Vexlon lane.** Accepts calls only from the order backend pinned when the vault was created, and builds every order itself as an IOC limit order. No other action can pass through it.

## 8. Permission model

| Actor | Can | Cannot |
| --- | --- | --- |
| User (vault owner) | Everything: set rules, arm, flatten, unhedge, trigger any rung with no fee, grant and revoke keepers, withdraw | Loosen a locked rule faster than the cooldown |
| Keeper | Trigger slices the locked rule allows, within its granted scopes; collect the per-action fee | Act outside thresholds, skip pacing, exceed caps, act on stale data, move funds |
| Admin (timelock + Safe) | List markets, tighten caps, disable markets, swap the read or order backend, all after 48 hours | Touch rules, permissions, positions or fee balances |
| Anyone | Run a keeper | Act for a user who has not granted them a scope |

Scope bits: warn 1, trim 2, flatten 4, hedge 8, unhedge 16. Scopes can carry an expiry and are revocable at once.

**Backend swaps.** A swap waits 48 hours in the timelock plus 48 hours in the router. A swapped order backend reaches a vault only after that vault's owner calls `acceptBackend`. Until then automated actions and the in-app flatten stop for that vault, and the owner can still close positions directly through the vault.

**Prices on exits.** Exits that name no price (the user's flatten, an unhedge without data) are sent at mark +/- 5%, because HyperCore rejects prices far from the reference price. A move of more than 5% before the order lands leaves it unfilled.

## 9. Keepers

A keeper is trusted for one thing: showing up. It watches positions off-chain and calls the `Slicer` when a rung is active; the contracts check everything else. Anyone can run one.

If a keeper stops, positions stay intact and are simply no longer watched: no orders, no fees, the rule stays armed, margin untouched. The user can act themself or appoint another keeper.

## 10. Fees and economics

- 0.10 USDC per executed action, paid from a prepaid balance in `FeeEscrow` that can be withdrawn at any time.
- The fee goes to the keeper that executed the action. There is no treasury.
- Nothing is charged when a check finds nothing to do, and actions the user triggers carry no fee.
- If the balance is empty, keepers stop acting and positions stay as they are.

There is no token, no governance, no pool and no developer capital in Vexlon.

## 11. Security

- **Invariants.** 11 invariants, each run 2,000 times at depth 25, with a reachability test proving hedges and unhedges are exercised. They include: only the `Slicer` reaches `OrderSink`; every order is reduce-only except the hedge-opening slice; every active hedge has its exit installed; the user's own flatten never reverts.
- **Tests.** 116 unit, scenario and fork tests, including fork tests against HyperEVM mainnet through the live CoreWriter.
- **Separation.** Mocks are test fixtures only and are never on the mainnet path.
- **Audit.** Not audited yet. Scope is in [AUDIT_SCOPE.md](AUDIT_SCOPE.md).

## 12. Honest limits

- **No promise of profit.** Trimming and hedging cost money, and a trimmed position can still lose.
- **Liquidation is still possible.** If price gaps through thresholds faster than slices can run, Hyperliquid's liquidation engine can act first.
- **Hedging needs free margin.** Without it the hedge is blocked.
- **Keepers can be late or absent,** and fills can land anywhere within the slippage bound.
- **The liquidation price is computed.** It carries a 10% buffer, but HyperCore's higher margin tiers for very large positions are not modelled, so for those the estimate can land after the real liquidation price.
- **Block space.** HyperEVM small blocks are about 1 second and 2M gas; pacing is a risk choice, not a throughput guarantee.

## 13. Scope

Out of scope for v1: token, governance, pooled vault, LP, auto-entry into new positions, spot, lending, RWA, tax and copy-trading.

## 14. Deployment

Vexlon is deployed on HyperEVM mainnet (chain 999); the Slicer is at `0xcE49C44D753F34a4CF8646b67Be11432c44AE773` and the VaultFactory at `0xA1F8AD3de4F0483592efE98e3187bC52b734dd46`. It depends on Circle's native USDC, Safe 1.3.0, the HyperCore read precompiles and CoreWriter, all verified live by `contracts/script/probe.sh`. Deployed addresses are recorded in `contracts/deployments/hyperevm-mainnet-999.json`. There is no testnet deployment.

## References

- [README.md](README.md): architecture, permission limits and the conservative decisions log
- [AUDIT_SCOPE.md](AUDIT_SCOPE.md): audit scope
- [MAINNET_STATUS.md](MAINNET_STATUS.md): dependency probe results
- In-app docs: `/docs`
