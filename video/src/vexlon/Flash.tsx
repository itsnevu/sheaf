import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { C, clamp } from "./theme";

/** Beat 2: full-frame flash held 6 frames from 90, then decays out by 150. */
export const Flash: React.FC = () => {
  const f = useCurrentFrame();
  const o = interpolate(f, [89, 90, 96, 150], [0, 1, 1, 0], clamp);
  if (o <= 0) return null;
  return <AbsoluteFill style={{ backgroundColor: C.flash, opacity: o }} />;
};
