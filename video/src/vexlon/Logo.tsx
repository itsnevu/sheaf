import { Easing, interpolate, staticFile, useCurrentFrame } from "remotion";
import { C, clamp, HEIGHT, SAFE_TOP, Variant, WIDTH } from "./theme";

const SIZE = 112; // fits the 129.6px safe band; under the 480px cap
const WORD_GAP = 28;
const WORD_W = 330;
const LOCKUP_W = SIZE + WORD_GAP + WORD_W;
const LEFT = (WIDTH - LOCKUP_W) / 2;
const REST_Y = SAFE_TOP + (HEIGHT - SAFE_TOP - SIZE) / 2;
const MASK = `url(${staticFile("logo/vexlon.webp")})`;

const logoY = (f: number) =>
  interpolate(f, [345, 420], [HEIGHT + 20, REST_Y], {
    ...clamp,
    easing: Easing.out(Easing.cubic),
  });

const Mark: React.FC<{ y: number; color: string; opacity: number }> = ({
  y,
  color,
  opacity,
}) => (
  <div
    style={{
      position: "absolute",
      left: LEFT,
      top: y,
      width: SIZE,
      height: SIZE,
      backgroundColor: color,
      opacity,
      maskImage: MASK,
      WebkitMaskImage: MASK,
      maskSize: "contain",
      WebkitMaskSize: "contain",
      maskRepeat: "no-repeat",
      WebkitMaskRepeat: "no-repeat",
      maskPosition: "center",
      WebkitMaskPosition: "center",
    }}
  />
);

/** Beat 4: logo rises into the bottom 12% band. Beat 5: static lockup. */
export const Logo: React.FC<{ variant: Variant }> = ({ variant }) => {
  const f = useCurrentFrame();
  if (f < 345) return null;
  const color = C[variant];
  const y = logoY(f);
  const dy = y - logoY(f - 1);
  const moving = Math.abs(dy) > 0.5;
  const word = interpolate(f, [400, 420], [0, 1], clamp);

  return (
    <div style={{ position: "absolute", inset: 0, overflow: "hidden" }}>
      {moving &&
        [1, 2, 3].map((k) => (
          <Mark key={`blur${k}`} y={y - dy * k * 0.6} color={color} opacity={0.25} />
        ))}
      <Mark y={y} color={color} opacity={1} />
      <div
        style={{
          position: "absolute",
          left: LEFT + SIZE + WORD_GAP,
          top: REST_Y,
          width: WORD_W,
          height: SIZE,
          display: "flex",
          alignItems: "center",
          color,
          opacity: word,
          fontFamily: "Georgia, serif",
          fontSize: 60,
          letterSpacing: "0.28em",
        }}
      >
        VEXLON
      </div>
    </div>
  );
};
