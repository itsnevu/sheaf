# Vexlon grant draft

**Ask:** funding for an independent security audit before mainnet, plus infrastructure for the first months.

## Problem

Perp traders on Hyperliquid lose positions to liquidation that a smaller, earlier, staged response would have saved. The usual answers are bad in a panic: watch the screen, set a stop that closes everything, or hand funds to a vault. People also rewrite their own risk limits at exactly the wrong moment.

## The primitive

One primitive at every scale:

```
risk threshold -> staged action -> locked rule -> on-chain proof
```

- **Staged action.** Warn, trim 10%, hedge part of it on another market, flatten in slices. One slice per call, paced.
- **Locked rule.** Tightening applies at once. Loosening waits 10 minutes. You won't rewrite your own rules in a panic.
- **On-chain proof.** Every action emits the hash of the rule in force.
- **Non-custodial.** Your funds never leave your HyperCore account. The agent is trade-only, enforced by HyperCore itself.

Position scale (one rule per position), portfolio scale (one combined score, weakest position trimmed first).

## Why it needs Elysium

- **Reads.** Staged risk logic needs fresh positions, mark prices and margin inside the EVM. Elysium's read precompile serves HyperCore state per HyperCore block with ~150 to 350 ms freshness; HyperEVM's L1Read is 1 second.
- **Writes on the user's own account.** ElysiumCoreWriter's keeper lane places orders on the user's own HyperCore account through a trade-only agent, and can report outcomes back. HyperEVM's CoreWriter acts on the calling contract's own account.
- **Block time.** 0.12 s blocks make paced slicing practical.

## What already works

- 12 contracts, 1,134 nSLOC, Foundry.
- 110 tests: unit, scenario, fork tests against Elysium testnet (99801) and mainnet (99901).
- 11 invariants at 2,000 runs each, with a reachability test proving hedges and unhedges are exercised.
- Real backends written for the read precompile and ElysiumCoreWriter, tested against stand-ins etched at the candidate addresses.
- Mainnet deploy script: refuses unless the probe finds every dependency; creates a 2-of-3 Safe and a 48h timelock that administer everything. USDC verified on-chain.
- Web app (risk score, position detail, rule form with hedge preview and funding per day, action history) and a landing page. Lighthouse mobile performance 89, accessibility 100.

## What is blocked

The read precompile and the ElysiumCoreWriter predeploy. Kinetiq expects them in an ArbOS upgrade about four weeks after the 9 November 2026 mainnet. `MAINNET_STATUS.md` shows the live probe.

## What we need

| Item | Estimate (USD) | Notes |
| --- | --- | --- |
| Independent audit, 1,134 nSLOC | 25,000 to 45,000 | Estimate, not a quote: two auditors for about two weeks at typical rates for a scope of this size, including a fix review |
| Audit of the two backends after the ABI ships | 5,000 to 10,000 | Short follow-up on `HealthSourceReal` and `OrderSinkReal` once the real ABI replaces the assumptions |
| Keeper infrastructure, 6 months | 3,000 to 6,000 | Two independent keepers, RPC, monitoring |
| Bug bounty pool, initial | 10,000 to 20,000 | Opens with mainnet |
| **Total** | **43,000 to 81,000** | |

Quotes from audit firms will replace the first two lines before any funds are committed.

## What the grant does not fund

No token, no liquidity, no developer capital in the protocol. Vexlon has no pool, vault or LP to fund.

## Milestones

1. Audit scope frozen (`AUDIT_SCOPE.md`), quotes collected.
2. Precompile and ElysiumCoreWriter live; backends finalised against the published ABI; follow-up review.
3. Mainnet deploy through the Safe and timelock; addresses published.
4. Two keepers running; bounty open.
