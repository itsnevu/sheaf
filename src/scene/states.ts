import { ACTS, MOTION, SCENE, type Fx } from '@/motion/tokens';

const ss = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const win = (w: readonly [number, number], s: number) => ss(w[0], w[1], s);

/** everything the scene's objects need at scene time s, as 0..1 weights */
export interface Weights {
  converge: number;
  fracture: number;
  blow: number;
  scatter: number;
  lattice: number;
  collapse: number;
  lines: number;
  word: number;
  vortex: number;
  settle: number;
  /** shards' opacity while the particles arrive */
  solid: number;
}

export function weights(s: number): Weights {
  const converge = win(SCENE.converge, s);
  const fracture = win(SCENE.fracture, s) * (1 - 0.65 * win(SCENE.reform, s));
  const blow = win(SCENE.blowOut, s) * (1 - win(SCENE.hold, s)) + 0.25 * win(SCENE.hold, s) * (1 - win(SCENE.reform, s));
  const scatter = win(SCENE.scatter, s) * (1 - win(SCENE.lattice, s));
  const lattice = win(SCENE.lattice, s);
  const collapse = win(SCENE.collapse, s);
  const draw = win([SCENE.lattice[0] + 0.12, SCENE.lattice[1] + 0.1], s);
  const lines = (draw * (1 - collapse) + win(SCENE.drawOn, s)) * (1 - win(SCENE.dissolveLines, s));
  const word = win(SCENE.word, s);
  const vortex = win(SCENE.vortex, s);
  const settle = ss(SCENE.word[1], SCENE.word[1] + 0.2, s);
  const solid = ss(0.45, 0.95, converge);
  return { converge, fracture, blow, scatter, lattice, collapse, lines, word, settle, solid, vortex };
}

/** the transition shader around each act boundary: which effect, and how far in (0..peak) */
export function transition(s: number): { fx: Fx; mix: number } {
  const { before, after, peak } = MOTION.transition;
  for (let k = 1; k < ACTS.length + 1; k++) {
    const fx = ACTS[k - 1]?.fx ?? null;
    if (!fx) continue;
    if (s > k - before && s < k + after) {
      const m = s <= k ? ss(k - before, k, s) : 1 - ss(k, k + after, s);
      return { fx, mix: m * peak };
    }
  }
  return { fx: null, mix: 0 };
}
