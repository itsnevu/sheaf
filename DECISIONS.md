# DECISIONS · home page scroll acts

Format: context → choice → reason.

1. **Target project.** The scroll redesign was first built on the Zelra site; the owner chose option 2: restore Zelra and apply the work to Raqio. → Zelra `main` reverted to its baseline (`b4260f4`), the work kept on Zelra branch `scroll-redesign`; Raqio work on `feat/scroll-acts`. → Zelra is untouched, nothing was lost.
2. **Stack.** Raqio is Next 14 + React with three, R3F and Lenis already installed. → The tested scene from the Zelra branch was ported as plain three classes (`src/scene`) mounted by one client hook, not rewritten in R3F. → Same behaviour, already gated; R3F would add a second renderer abstraction for no visual gain.
3. **Copy.** Raqio copy is already Raqio. → No copy pass; every line of the 17 sections is unchanged (gate checks it against a recorded baseline). The only new visible text is the particle wordmark `RAQIO` and labels taken from the page's own contract table.
4. **Acts over 17 sections.** Pinning dense sections (contract table, FAQ, block feed) would clip them. → Five acts, each with one held section that fits a screen (hero, products, capabilities, fees, final-cta); the other sections flow over the persistent world, which keeps transforming with act progress. → Continuous journey, nothing clipped, nothing reordered.
5. **Where pinning applies.** Viewports of at least 1024 × 820, motion not reduced (`pinQuery` in `src/motion/tokens.ts`). → Smaller screens and reduced motion get the same sections in normal flow. → At 1280 × 720 the held sections did not fit one screen.
6. **Pin layout on the server.** The pin CSS is rendered from `pinCss()` with the page. → An earlier version added it after hydration and caused layout shift.
7. **Tones.** Paper (light) sections would hide the world. → On the home page, electric sections are transparent, navy is 58 % glass, and paper sections take the navy tone at 62 %, with `--ink-blue` and code colours lifted for contrast. → One continuous world; Lighthouse accessibility stays 100.
8. **Hero engraving.** The 3D scene replaces the right-hand engraving. → Hidden on the home page from first render, not swapped after load; without WebGL the gradient plate shows. → No flash; the engraving was also the slow LCP element.
9. **"Wow" pass (owner feedback).** → Real-time intro on load (the field rushes in and the monolith forms within 2.4 s, no scroll needed, per the igloo case study), cursor lean, 36 k particles, brighter alpha, lighter tints.
10. **Vortex (owner reference: "like Zelra, things turning at the bottom").** → Act 4: particles form a turning funnel the camera circles once, then reassemble into the wordmark.
11. **Post.** One pass: chromatic aberration and the act transitions (dissolve, displacement, scanline). No bloom: the Raqio guide rules out glow.
12. **Fonts.** `optional` and `block` were tried to remove the load-time font swap shift. `optional` showed fallback fonts on a first visit, which is not acceptable for the brand. → `swap` is kept, as it was. The remaining load CLS (0.002 to 0.04) is the site's own font swap; the gate measures scroll-time CLS separately (≈0).
13. **Navbar.** The floating navbar shifts as it docks on scroll (existing behaviour). → Left as is; excluded from the scroll-CLS gate.
14. **Counters.** The fee numbers count with scroll, padded with figure spaces to their final width. → `bps` beside them does not move.
15. **Lenis.** The site's existing `SmoothScroll` stays the only Lenis. It now exposes `onLenis()` so ScrollTrigger updates on its scroll events. Native scroll remains authoritative.
16. **Drag to look.** Desktop fine pointer only, a damped nudge that never captures scroll; it ignores links, buttons and the nav.
17. **Sections folder.** The brief's `src/sections/` is not used. Sections stay in `HomeClient.tsx` (restyle, do not rewrite); `Act` and `Pin` wrappers add structure around them.
