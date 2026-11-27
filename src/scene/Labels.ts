import { Vector3, type PerspectiveCamera } from 'three';
import { MOTION } from '@/motion/tokens';

export interface LabelDef {
  /** text, taken from copy already on the page */
  text: string;
  /** the world point it is pinned to, now */
  anchor: (out: Vector3) => Vector3;
  /** 0..1 visibility at scene time s */
  vis: (s: number) => number;
}

const v = new Vector3();
const EDGE = 12;

/**
 * Labels that stay attached to things in the world: projected to the screen every frame, placed with
 * a transform, clamped to the viewport, hidden behind the camera. Decorative (aria-hidden): the same
 * words are in the page.
 */
export class Labels {
  private readonly items: { def: LabelDef; el: HTMLElement; o: number; w: number }[] = [];

  constructor(private readonly root: HTMLElement, defs: LabelDef[]) {
    for (const def of defs) {
      const el = document.createElement('div');
      el.className = 'note mono';
      el.textContent = def.text;
      root.append(el);
      this.items.push({ def, el, o: 0, w: 0 });
    }
  }

  update(cam: PerspectiveCamera, s: number, dt: number, w: number, h: number, ox: number, oy: number) {
    for (const it of this.items) {
      it.def.anchor(v).project(cam);
      const behind = v.z > 1 || v.z < -1;
      const target = behind ? 0 : it.def.vis(s);
      it.o += (target - it.o) * (1 - Math.exp(-MOTION.damp.labels * dt));
      if (it.o < 0.01) {
        if (it.el.style.opacity !== '0') it.el.style.opacity = '0';
        continue;
      }
      if (!it.w) it.w = it.el.offsetWidth;
      const x = Math.min(w - it.w - EDGE, Math.max(EDGE, (v.x * 0.5 + 0.5) * w + ox));
      const y = Math.min(h - 24 - EDGE, Math.max(EDGE + 60, (-v.y * 0.5 + 0.5) * h + oy));
      it.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      it.el.style.opacity = it.o.toFixed(3);
    }
  }

  dispose() {
    this.root.replaceChildren();
  }
}
