/**
 * The only place scroll timing lives: acts, pin lengths, scrub, stagger, damping, scene windows.
 * `s` is scene time: act index + that act's progress, so 0..ACTS.length.
 */
export type Fx = "dissolve" | "displace" | "scanline" | null;

export interface PinDef {
  /** the section (by id) held on screen while its pin plays */
  section: string;
  /** pinned scroll length in vh (desktop) */
  vh: number;
  /** what moves inside it (selectors, scoped to the section) */
  words?: string;
  items?: string;
  cards?: string;
  counters?: string;
}

export interface ActDef {
  id: string;
  /** every section of the act, by id, in page order */
  sections: string[];
  pin: PinDef;
  /** shader transition played on the way out */
  fx: Fx;
}

const TEXT = ".eyebrow, .lede, .hero-meta, .hero-ca, .button-row, .section-intro > p, .micro";

export const ACTS: ActDef[] = [
  { id: "hero", sections: ["hero"], fx: "dissolve", pin: { section: "hero", vh: 180, words: "h1", items: TEXT } },
  {
    id: "thesis", sections: ["showcase", "products", "contracts"], fx: "displace",
    pin: { section: "products", vh: 160, words: "h2", items: TEXT, cards: ".product-card-item" },
  },
  {
    id: "product", sections: ["trust", "capabilities", "product"], fx: "dissolve",
    pin: { section: "capabilities", vh: 240, words: "h2", items: ".section-intro > *", cards: ".feature-card" },
  },
  {
    id: "proof", sections: ["connect", "requirements", "fees", "roadmap", "faq"], fx: "scanline",
    pin: { section: "fees", vh: 180, words: "h2", items: ".section-intro > p", cards: ".fee-grid > article", counters: ".fee-value" },
  },
  {
    id: "cta", sections: ["flow", "ecosystem", "tokenomics", "blocks", "final-cta"], fx: null,
    pin: { section: "final-cta", vh: 150, words: "h2", items: ".button-row, .micro" },
  },
];

export const MOTION = {
  scrub: 0.8,
  /** share of the pin over which its items reveal, and the stagger between them */
  revealShare: 0.4,
  stagger: 0.06,
  /** pinned copy leaves over the last part of its pin (not the last act's) */
  leaveShare: 0.14,
  wordShare: 0.3,
  /** hero words leave through their masks over this part of the hero's pin */
  heroOut: [0.72, 0.98] as [number, number],
  transition: { before: 0.2, after: 0.1, peak: 0.45 },
  ca: { rest: 0.001, peak: 0.0045 },
  damp: { scene: 3.2, drag: 2.6, labels: 10 },
  drag: { max: 0.24, perPx: 0.0016 },
  /** the world leans toward the cursor (radians at the screen edge) */
  hover: { yaw: 0.09, pitch: 0.05 },
} as const;

export const DEVICE = {
  /** pins only where a stage fits: at least this wide and tall, motion not reduced */
  pinMinWidth: 1024,
  pinMinHeight: 820,
  /** below this the scene runs lighter: fewer particles, no post pass */
  mobileMax: 820,
  mobilePinScale: 0.5,
  mobileParticles: 0.4,
  /** at or below this width a phone that cannot hold 30 fps gets a static plate */
  plateMax: 480,
  dprMax: 1.5,
  slowFrameMs: 33,
  slowFrames: 90,
  warmupFrames: 120,
} as const;

export const SCENE = {
  particles: { desktop: 36000 },
  /** on load, before any scroll: the field rushes in and the monolith starts to form (s, seconds) */
  intro: { to: 0.55, seconds: 2.4 },
  converge: [0.04, 0.85] as [number, number],
  fracture: [1.02, 1.3] as [number, number],
  blowOut: [1.42, 1.5] as [number, number],
  hold: [1.52, 1.62] as [number, number],
  reform: [1.68, 1.86] as [number, number],
  scatter: [1.88, 2.06] as [number, number],
  lattice: [2.02, 2.4] as [number, number],
  collapse: [3.0, 3.3] as [number, number],
  drawOn: [3.25, 3.85] as [number, number],
  dissolveLines: [4.0, 4.3] as [number, number],
  /** act 4: the particles become a turning vortex the camera circles, then the wordmark */
  vortex: [4.02, 4.28] as [number, number],
  vortexSpin: 0.55,
  word: [4.6, 4.92] as [number, number],
  latticeSpin: 0.9,
} as const;

export const pinQuery = `(min-width: ${DEVICE.pinMinWidth}px) and (min-height: ${DEVICE.pinMinHeight}px) and (prefers-reduced-motion: no-preference)`;

/** how a held section sits in its stage (only where pinning is allowed; see src/styles/acts.css for the rest) */
const PINNED = [
  "[data-pin-stage]>section{height:100%;min-height:0;display:flex;flex-direction:column;justify-content:center;padding-block:96px 48px}",
  "[data-pin-stage]::before{content:'';position:absolute;inset:0;pointer-events:none;z-index:0;background:linear-gradient(90deg,rgb(var(--electric-rgb)/.9) 0%,rgb(var(--electric-rgb)/.6) 42%,transparent 72%)}",
  "[data-pin-stage]>section{position:relative;z-index:1}",
  "[data-pin-stage] .section-intro{margin-bottom:28px}[data-pin-stage] .display-2{font-size:clamp(44px,5.4vw,84px)}",
  "[data-pin-stage] .product-card-item{padding:18px;gap:12px}",
  "#capabilities .feature-image{display:none}#capabilities .feature-card p{font-size:14px}",
].join("");

/** pin lengths as CSS, rendered on the server so the layout is final before any script runs */
export function pinCss(): string {
  const lens = ACTS.map((a) => `[data-pin-track="${a.pin.section}"]{--pin:${a.pin.vh}vh}`).join("");
  return `${lens}@media ${pinQuery}{[data-pin-track]{height:calc(var(--pin) + 100vh)}[data-pin-track]>[data-pin-stage]{position:sticky;top:0;height:100vh;overflow:hidden}${PINNED}}`;
}
