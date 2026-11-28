import { AbsoluteFill, interpolate, random, useCurrentFrame } from "remotion";
import { C, clamp } from "./theme";

const STREAKS = Array.from({ length: 46 }, (_, i) => ({
  x: random(`sx${i}`) * 2600 - 400,
  y: random(`sy${i}`) * 1400 - 160,
  len: 180 + random(`sl${i}`) * 520,
  w: 1 + random(`sw${i}`) * 3,
  speed: 14 + random(`sv${i}`) * 26,
  tone: random(`st${i}`) > 0.5 ? C.paper : C.line,
}));

const BOKEH = Array.from({ length: 22 }, (_, i) => ({
  x: random(`bx${i}`) * 1920,
  y: random(`by${i}`) * 1080,
  r: 30 + random(`br${i}`) * 110,
  drift: 2 + random(`bd${i}`) * 5,
}));

/** Beat 1 (0-90): diagonal light streaks and bokeh rising from dark. */
export const Streaks: React.FC = () => {
  const f = useCurrentFrame();
  const light = interpolate(f, [0, 90], [0.05, 1], clamp);
  const bg = interpolate(f, [0, 90], [0, 0.35], clamp);

  return (
    <AbsoluteFill style={{ backgroundColor: C.shadow }}>
      <AbsoluteFill style={{ backgroundColor: C.mid, opacity: bg }} />
      {BOKEH.map((b, i) => (
        <div
          key={`b${i}`}
          style={{
            position: "absolute",
            left: b.x - b.r + f * b.drift,
            top: b.y - b.r - f * b.drift * 0.5,
            width: b.r * 2,
            height: b.r * 2,
            borderRadius: "50%",
            background: `radial-gradient(circle, ${C.bone} 0%, transparent 70%)`,
            opacity: 0.22 * light,
            filter: "blur(18px)",
          }}
        />
      ))}
      <AbsoluteFill style={{ transform: "rotate(-28deg) scale(1.4)" }}>
        {STREAKS.map((s, i) => (
          <div
            key={`s${i}`}
            style={{
              position: "absolute",
              left: s.x + f * s.speed - 600,
              top: s.y,
              width: s.len,
              height: s.w,
              borderRadius: s.w,
              background: `linear-gradient(90deg, transparent, ${s.tone}, transparent)`,
              opacity: 0.85 * light,
              filter: "blur(1.5px)",
            }}
          />
        ))}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
