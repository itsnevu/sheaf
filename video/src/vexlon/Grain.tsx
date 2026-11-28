import { AbsoluteFill, random, useCurrentFrame } from "remotion";

/** Monochrome grain, deterministic: seed comes from random(frame). */
export const Grain: React.FC = () => {
  const f = useCurrentFrame();
  const seed = Math.floor(random(f) * 10000);
  return (
    <AbsoluteFill style={{ opacity: 0.07, pointerEvents: "none" }}>
      <svg width="100%" height="100%">
        <filter id="vexlon-grain">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves={2} seed={seed} />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width="100%" height="100%" filter="url(#vexlon-grain)" />
      </svg>
    </AbsoluteFill>
  );
};

/** 8% edge darkening. */
export const Vignette: React.FC = () => (
  <AbsoluteFill
    style={{
      pointerEvents: "none",
      background: "radial-gradient(ellipse at center, transparent 55%, rgba(19,19,16,0.08) 100%)",
    }}
  />
);
