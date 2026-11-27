# PERF · home page scroll acts

Measured on production builds (`next build` + `next start`), 27 Nov 2026. Headless Chromium 1248 (ANGLE / D3D11) on the development machine.

## Scene budget (gate, 1440 × 900 and 1280 × 720, DPR 2 emulated)

| Budget | Target | Measured |
|---|---|---|
| Draw calls per frame | < 150 | **4** (particles, shards, lattice, post) |
| DPR | ≤ 1.5 | **1.50** (capped) |
| Frame time | 60 fps | p50 16.7 ms, p95 16.8 ms, p99 16.9 ms (scroll, both directions, fast wheel included) |
| Textures | < 12 MB | 1 render target, capped at 2.2 M px (about 8.8 MB); no image textures |
| Particles | instanced | 36 000 desktop; × 0.4 on mobile or coarse pointers; post pass off below 820 px |
| Blank frames | none | none at 64 positions or during fast wheel scroll |
| Scroll-time layout shift | none | 0.0001 (navbar dock excluded, see DECISIONS 13) |
| 3D bundle | after first paint | dynamic import on idle after `load`; canvas fades in after its first frame |

Low-end fallback: at ≤ 480 px, more than 90 slow frames (> 33 ms) after warm-up swap the canvas for a static gradient plate.

## Lighthouse mobile (simulated 4G, Moto G-class CPU)

| | Performance | Accessibility | LCP | CLS | TBT |
|---|---|---|---|---|---|
| `main` (before) | 78 to 79 | 100 | 5.3 s | 0.009 | 50 to 100 ms |
| `feat/scroll-acts` | 77 | 100 | 5.2 s | 0.002 | 90 to 130 ms |

**Not met: performance ≥ 80 and LCP < 2.5 s.** The site misses both without this work too. LCP render delay (about 4 s) comes from main-thread work in the shared bundles (wallet and query providers load on every page). This change does not make LCP worse (5.3 → 5.2 s); it adds about 40 ms TBT (GSAP + ScrollTrigger in the home chunk). Fixing LCP means deferring the wallet providers on marketing pages, which is outside this change.

The perf HUD lives only in the Zelra branch's dev build; nothing dev-only ships here.
