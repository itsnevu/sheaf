/**
 * The camera's path through scene time s (act index + act progress). Positions are in world units;
 * the monolith / lattice / wordmark sit at the origin. Interpolated as a Catmull-Rom curve.
 */
export interface CamKey {
  s: number;
  pos: [number, number, number];
  tgt: [number, number, number];
  fov: number;
  roll: number;
}

export const CAMERA: CamKey[] = [
  // 0 hero: push through the field to the monolith
  { s: 0, pos: [0, 0.4, 44], tgt: [0, 0, 0], fov: 40, roll: 0.07 },
  { s: 0.85, pos: [0, 0.3, 14], tgt: [0, 0, 0], fov: 36, roll: 0 },
  // 1 thesis: orbit 0 -> 70 deg, r 13.5 -> 15
  { s: 1, pos: [0.4, 0.4, 13.5], tgt: [0, 0, 0], fov: 36, roll: 0 },
  { s: 1.5, pos: [8.0, 0.8, 11.5], tgt: [0, 0.1, 0], fov: 36, roll: 0 },
  { s: 2, pos: [14.1, 1.0, 5.1], tgt: [0, 0.2, 0], fov: 36, roll: 0 },
  // 2 product: push in on the rotating lattice
  { s: 2.5, pos: [7.5, 1.8, 13], tgt: [0, 0, 0], fov: 38, roll: 0 },
  { s: 3, pos: [0, 2, 14.5], tgt: [0, 0, 0], fov: 38, roll: 0 },
  // 3 proof: wide, tilted down 25 deg
  { s: 3.6, pos: [0, 6.4, 14], tgt: [0, 0, 0], fov: 40, roll: 0 },
  { s: 4, pos: [0, 5.8, 14.5], tgt: [0, 0, 0], fov: 40, roll: 0 },
  // 4 cta: down into the vortex and once around it, then front-on for the wordmark
  { s: 4.2, pos: [10, 2.6, 10], tgt: [0, 0, 0], fov: 40, roll: 0 },
  { s: 4.35, pos: [13, 1.4, -4], tgt: [0, 0, 0], fov: 40, roll: 0.03 },
  { s: 4.5, pos: [-2, 0.8, -13], tgt: [0, 0, 0], fov: 40, roll: 0.05 },
  { s: 4.65, pos: [-12, 1.6, 2], tgt: [0, 0, 0], fov: 40, roll: 0.02 },
  { s: 4.82, pos: [0, 1.2, 14], tgt: [0, 0, 0], fov: 38, roll: 0 },
  { s: 5, pos: [0, 0.2, 13.5], tgt: [0, 0, 0], fov: 38, roll: 0 },
];
