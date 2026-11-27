import { MOTION } from './tokens';

const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt));

/**
 * Drag-to-look: desktop, fine pointer only. A damped orbit nudge that springs back on release.
 * It never touches scroll: wheel, keys and touch gestures pass straight through.
 */
export class Drag {
  yaw = 0;
  pitch = 0;
  private ty = 0;
  private tp = 0;
  private down: { x: number; y: number; on: boolean } | null = null;
  /** cursor lean, -1..1 across the screen */
  private hx = 0;
  private hy = 0;
  private readonly ok = matchMedia('(pointer: fine) and (hover: hover)').matches;

  constructor() {
    if (!this.ok) return;
    window.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('blur', this.onUp);
  }

  private onDown = (e: PointerEvent) => {
    if (e.button !== 0 || e.pointerType !== 'mouse') return;
    if ((e.target as Element).closest('a, button, input, textarea, select, .engraving-nav, header, nav, [role="dialog"]')) return;
    this.down = { x: e.clientX, y: e.clientY, on: false };
  };

  private onMove = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') {
      this.hx = (e.clientX / window.innerWidth) * 2 - 1;
      this.hy = (e.clientY / window.innerHeight) * 2 - 1;
    }
    const d = this.down;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.on && Math.hypot(dx, dy) < 6) return;
    if (!d.on) {
      d.on = true;
      document.documentElement.classList.add('dragging');
      window.getSelection()?.removeAllRanges();
    }
    const m = MOTION.drag.max;
    this.ty = Math.max(-m, Math.min(m, -dx * MOTION.drag.perPx));
    this.tp = Math.max(-m, Math.min(m, -dy * MOTION.drag.perPx));
  };

  private onUp = () => {
    this.down = null;
    this.ty = this.tp = 0;
    document.documentElement.classList.remove('dragging');
  };

  dispose() {
    window.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('blur', this.onUp);
    document.documentElement.classList.remove('dragging');
  }

  update(dt: number) {
    this.yaw = damp(this.yaw, this.ty - this.hx * MOTION.hover.yaw, MOTION.damp.drag, dt);
    this.pitch = damp(this.pitch, this.tp + this.hy * MOTION.hover.pitch, MOTION.damp.drag, dt);
  }
}
