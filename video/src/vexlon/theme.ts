export const WIDTH = 1920;
export const HEIGHT = 1080;
export const FPS = 60;
export const DURATION = 480;

export const C = {
  shadow: "#131310",
  mid: "#6E6A5F",
  paper: "#EDE9DC",
  bone: "#F5F2E8",
  line: "#B9B2A1",
  flash: "#C4552A",
} as const;

export type Variant = "shadow" | "paper";

/** Bottom 12% of the canvas: the logo must stay inside this band. */
export const SAFE_TOP = HEIGHT * 0.88;

export const clamp = {
  extrapolateLeft: "clamp",
  extrapolateRight: "clamp",
} as const;
