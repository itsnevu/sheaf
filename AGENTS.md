# Vexlon project guidance

- Product: non-custodial risk layer for perp positions. See README.md for architecture, permission limits and the conservative decisions log.
- UI copy and README are English, dark theme, no emoji. Call Vexlon a risk layer or a tool. `npm run check:copy` enforces banned claims and words.
- Contracts live in `contracts/` (Foundry). Only `Slicer` may call `OrderSink`. Every order is reduce-only. Never weaken an invariant test to make it pass; fix the design.
- After changing contracts: `forge test` in `contracts/`, then `npm run abi` at the root.
- `lancefield/` is a separate app and is not part of Vexlon.
