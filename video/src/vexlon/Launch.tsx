import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { Engravings } from "./Engravings";
import { Filters } from "./Filters";
import { Flash } from "./Flash";
import { Grain, Vignette } from "./Grain";
import { Logo } from "./Logo";
import { Streaks } from "./Streaks";
import { C, clamp } from "./theme";

export const Launch: React.FC = () => {
  const f = useCurrentFrame();
  // Streaks hand over to the ink screen while the flash covers the cut.
  const streaks = interpolate(f, [96, 110], [1, 0], clamp);

  return (
    <AbsoluteFill style={{ backgroundColor: C.shadow }}>
      <Filters />
      {streaks > 0 && (
        <AbsoluteFill style={{ opacity: streaks }}>
          <Streaks />
        </AbsoluteFill>
      )}
      <Engravings variant="paper" />
      <Logo variant="paper" />
      <Flash />
      <Grain />
      <Vignette />
    </AbsoluteFill>
  );
};
