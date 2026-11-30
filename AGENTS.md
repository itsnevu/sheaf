# Vexlon project guidance

- Product: non-custodial risk layer for perp positions. See README.md for architecture, permission limits and the conservative decisions log.
- UI copy and README are English. Two colours only (ink #0B0E14, cream #EFE6D2), dots as the only texture, no emoji. Call Vexlon a risk layer or a tool. `npm run check:copy` enforces banned claims and words.
- Contracts live in `contracts/` (Foundry). Only `Slicer` may call `OrderSink`. Every order is reduce-only except the hedge-opening slice. Mainnet path has no mock; MockCore is a test fixture only; there is no testnet deployment. Never weaken an invariant test to make it pass; fix the design.
- After changing contracts: `forge test` in `contracts/`, then `npm run abi` at the root.
- `lancefield/` is a separate app and is not part of Vexlon.
