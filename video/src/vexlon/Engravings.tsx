import { Easing, Img, interpolate, staticFile, useCurrentFrame } from "remotion";
import { clamp, HEIGHT, Variant, WIDTH } from "./theme";

const NAMES = ["arch", "column", "scales", "shield"] as const;
const W = 400;
const H = (W * 1024) / 1536;
const GAP = 40;
const ROW = NAMES.length * W + (NAMES.length - 1) * GAP;
const CY = HEIGHT / 2 - 60;

/** Beat 3 (150-330) entry 45 frames apart, beat 4 (330-390) shrink to centre. */
export const Engravings: React.FC<{ variant: Variant }> = ({ variant }) => {
  const f = useCurrentFrame();
  const shrink = interpolate(f, [330, 390], [0, 1], {
    ...clamp,
    easing: Easing.inOut(Easing.cubic),
  });

  return (
    <>
      {NAMES.map((name, i) => {
        const start = 150 + i * 45;
        const enter = interpolate(f, [start, start + 30], [0, 1], {
          ...clamp,
          easing: Easing.out(Easing.cubic),
        });
        const homeX = (WIDTH - ROW) / 2 + i * (W + GAP);
        const homeY = CY - H / 2;
        const x = homeX + (WIDTH / 2 - (homeX + W / 2)) * shrink;
        const y = homeY + (1 - enter) * 36;
        const s = 1 - 0.85 * shrink;
        const o = enter * interpolate(shrink, [0.6, 1], [1, 0], clamp);
        if (o <= 0) return null;
        return (
          <Img
            key={name}
            src={staticFile(`engravings/${name}.svg`)}
            style={{
              position: "absolute",
              left: x,
              top: y,
              width: W,
              height: H,
              opacity: o,
              transform: `scale(${s})`,
              transformOrigin: "center",
              filter: `url(#vexlon-${variant})`,
            }}
          />
        );
      })}
    </>
  );
};
