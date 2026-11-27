import { Vector3 } from 'three';
import { MONO } from './sampling';

export interface Cell {
  center: Vector3;
  size: Vector3;
  /** the way this cell leaves when the monolith fractures */
  dir: Vector3;
  axis: Vector3;
  spin: number;
  seed: number;
}

/** split points along one axis: evenly spaced, inner planes jittered */
function cuts(len: number, n: number): number[] {
  const out = [-len / 2];
  for (let i = 1; i < n; i++) out.push(-len / 2 + (len * i) / n + (Math.random() - 0.5) * (len / n) * 0.5);
  out.push(len / 2);
  return out;
}

/**
 * The monolith: a hard-edged slab cut into 3 x 8 x 2 = 48 cells. Assembled, the cells are the
 * monolith exactly; apart, they are the shards; later each takes a lattice node.
 */
export function monolithCells(): Cell[] {
  const xs = cuts(MONO.w, 3);
  const ys = cuts(MONO.h, 8);
  const zs = cuts(MONO.d, 2);
  const cells: Cell[] = [];
  for (let k = 0; k < 2; k++)
    for (let j = 0; j < 8; j++)
      for (let i = 0; i < 3; i++) {
        const center = new Vector3((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2, (zs[k] + zs[k + 1]) / 2);
        const size = new Vector3(xs[i + 1] - xs[i], ys[j + 1] - ys[j], zs[k + 1] - zs[k]);
        const dir = center.clone().add(new Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.9)).normalize();
        const axis = new Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
        cells.push({ center, size, dir, axis, spin: 0.6 + Math.random() * 1.2, seed: Math.random() * 100 });
      }
  return cells;
}
