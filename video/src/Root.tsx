import { Composition } from "remotion";
import { Launch } from "./vexlon/Launch";
import { DURATION, FPS, HEIGHT, WIDTH } from "./vexlon/theme";

export const RemotionRoot: React.FC = () => (
  <Composition
    id="VexlonLaunch"
    component={Launch}
    width={WIDTH}
    height={HEIGHT}
    fps={FPS}
    durationInFrames={DURATION}
  />
);
