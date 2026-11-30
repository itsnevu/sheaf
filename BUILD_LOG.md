# Build log

Newest first. Dates are UTC.

## 2026-11-30: internal review fixes

- Open-ended exits now go out at mark +/- 5% instead of 1 or uint64 max (rejected by HyperCore).
- Vaults pin their order backend; an admin backend swap needs each owner's `acceptBackend`. The rules page shows the pending change.
- Hedge refused on a market where the vault holds its own position; unhedge capped at the open hedge-side size.
- Markets limited to HyperCore's main perp list (index < 10000); builder-deployed perps are refused.
- Findings and status in AUDIT_SCOPE.md. 112 tests pass.

## 2026-11-30: move to HyperEVM mainnet, per-user vaults

- **Chain.** Target moved from Elysium (99901) to HyperEVM mainnet (999); testnet from 99801 to 998. Elysium's read precompile and ElysiumCoreWriter were still absent, while every dependency is live on HyperEVM.
- **Order path.** HyperEVM's CoreWriter acts only on the caller's own HyperCore account, so the agent model does not carry over. New `VexlonVault` (one per user, from `VaultFactory`) owns the user's HyperCore account. `OrderSinkReal` now only accepts factory vaults and calls the vault's `placeOrder`, which builds an IOC limit order itself. `Slicer`, `Rules`, `Permission`, `FeeEscrow`, `RiskScore`, `MarketRegistry` and the routers are unchanged; the vault address is the user.
- **Probe.** `probe.sh` on 999: USDC `0xb88339CB7199b77E23DB6E890353E22632Ba630f` (USDC, 6 decimals), Safe 1.3.0, all four read precompiles and CoreWriter live. Verdict READY. Precompiles are native (no bytecode), so preflight and probe now check that a call returns data instead of checking code.
- **Fork tests.** A local Foundry fork cannot execute Hyperliquid's native precompiles, so the mainnet fork test etches stand-ins at their addresses; USDC, Safe and CoreWriter are the live contracts.
- **Deploy.** The suite needs about 12M gas, above HyperEVM's 2M small blocks: the deployer must switch to big blocks first.
- **UI.** Every user action goes through `vault.exec` when a `VaultFactory` is deployed; rules page gains a create-vault step. Elysium branding removed from the brand strip and footer.
- **Totals.** 121 tests pass, 0 skipped. 11 invariants at 2,000 runs.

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
