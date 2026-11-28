# Build log

Newest first. Dates are UTC.

## 2026-11-29: real backends, admin, hedge, portfolio, landing

- **Reads and writes.** `HealthSourceReal` (HyperCore read precompile, L1Read layout) and `OrderSinkReal` (ElysiumCoreWriter, IOC limit orders on the user's own account) now sit behind the permanent `HealthSource` and `OrderSink` routers. `MockCore` is a test and testnet fixture only.
- **USDC.** `0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65`, from Kinetiq's contract addresses page, verified on-chain: symbol `USDC`, 6 decimals. The mainnet deploy checks this again and fails on a mismatch.
- **Admin.** Safe 1.3.0 is deployed on 99901, so the mainnet deploy creates a fresh 2-of-3 Safe. The Safe owns a 48h `VexlonTimelock`, which administers every contract.
- **Hedge.** New rung between trim and flatten. Capped at 70% of the main leg. Auto-unhedge is installed in the same step and closes the leg when risk passes, on disarm, when the main leg is closed, or at a deadline. The user can always close it. Arming is blocked in the UI when free margin cannot carry the hedge.
- **Portfolio.** `RiskScore.portfolio` and `ranked`: one combined score, open positions weakest first. `Slicer.portfolioTrim` hits the top eligible position.
- **Probe.** `contracts/script/probe.sh` writes `MAINNET_STATUS.md`. Result: USDC and Safe live; read precompile and ElysiumCoreWriter absent. `DeployMainnet.s.sol` refuses to run.
- **Found and fixed during testing.**
  - The invariant campaign never reached a hedge at first: on the simulated core, margin in use is 10% of notional and maintenance is 2.5%, so free margin only exists above about 7.5% distance. Hedge invariants were passing vacuously. Added a reachability test and a crash action in the handler; hedges and unhedges are now exercised. No assertion was loosened.
  - Keeper skipped unhedging when a rule was disarmed (it checked "armed" first). Fixed: a due unhedge is checked first.
  - Mainnet public RPC at a third-party host had no `eth_getStorageAt`; fork tests use Kinetiq's `rpc.elysium.kinetiq.xyz`.
- **Landing.** Two colours, dots only. Canvas dot engine behind the DOM: noise, cursor push with spring, `data-dotform` surfaces tightening to a 7px grid, click wave. Halftone rings around the bust; live health demo wired to the contract ladder. Reduced motion: no canvas, static dots. Lighthouse mobile: performance 89, accessibility 100, best practices 100.
- **Totals.** 110 tests pass, 1 skipped by design (live precompile read). 11 invariants at 2,000 runs.

## 2026-11-29: English, mainnet check

- UI, README and contract comments switched to English. Routes renamed.
- First mainnet probe found no precompile or CoreWriter; mainnet deploy deferred.

## 2026-11-29: Vexlon replaces the previous project

- Previous project removed from the branch. Vexlon contracts, tests, invariants, UI and keeper built from scratch.
- Scope narrowed mid-build to alert, trim, flatten (hedge and portfolio came back later the same day).
