"use client";

import { useEffect, useRef } from "react";

// A field of small "x" glyphs on a grid. Each glyph's size follows a slowly moving scalar
// field: where the field is strong the x is bold, where it is weak it shrinks to a dot.
// The field is a ridge line (rolling peaks) with density falling away below it, plus soft
// drifting banks, so the glyphs read as dunes and waves. The cursor swells glyphs nearby;
// a click sends one ring outward. Ink only. Reduced motion: one still frame.

const INK = "#0b0e14";
const CELL = 14;
const CELL_MOBILE = 16;
const MIN = 0.12; // below this a glyph is a dot
const RADIUS = 150;
const RIPPLE_MS = 1100;

export function WaveField() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let w = 0, h = 0, dpr = 1, cell = CELL, raf = 0, running = false, onScreen = true;
    let mx = -1e4, my = -1e4, sx = -1e4, sy = -1e4;
    const ripples: { x: number; y: number; t0: number }[] = [];
    // elements marked [data-calm] inside the band keep their surroundings quiet: glyphs
    // shrink to dots near them, with a soft edge instead of a hard box
    let calm: { l: number; t: number; r: number; b: number }[] = [];
    const CALM_EDGE = 70;

    const build = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      const box = c.getBoundingClientRect();
      w = Math.ceil(box.width);
      h = Math.ceil(box.height);
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      cell = w < 768 ? CELL_MOBILE : CELL;
      calm = Array.from(c.parentElement!.querySelectorAll("[data-calm]")).map((el) => {
        const r = el.getBoundingClientRect();
        return { l: r.left - box.left, t: r.top - box.top, r: r.right - box.left, b: r.bottom - box.top };
      });
    };

    const calmFactor = (x: number, y: number) => {
      let f = 1;
      for (const k of calm) {
        const dx = Math.max(k.l - x, 0, x - k.r);
        const dy = Math.max(k.t - y, 0, y - k.b);
        const d = Math.sqrt(dx * dx + dy * dy);
        const g = Math.min(1, d / CALM_EDGE);
        f = Math.min(f, g * g * (3 - 2 * g));
      }
      return f;
    };

    // rolling ridge: a few slow sines give peaks of different heights, like dunes
    const ridge = (x: number, t: number) =>
      h * (0.83
        - 0.07 * Math.sin(x * 0.0042 + t * 0.9)
        - 0.05 * Math.sin(x * 0.0093 - t * 0.6 + 1.3)
        - 0.035 * Math.sin(x * 0.019 + t * 1.3 + 2.1));

    const field = (x: number, y: number, t: number, rx: number) => {
      // sharp crest above the ridge, long soft falloff below it
      const d = y - rx;
      const crest = d < 0 ? Math.exp(d / 16) : Math.exp(-d / (h * 0.32));
      // drifting banks in the upper part, fading toward the ridge
      // banks: only where a slow blob is positive, so open sky stays open
      const blob = Math.sin(x * 0.0024 - t * 0.5 + 0.8) * Math.cos(y * 0.006 + t * 0.3) + 0.15 * Math.sin(y * 0.03 + x * 0.004);
      const bank = Math.max(0, blob - 0.05) * 1.25;
      const upper = Math.max(0, 1 - y / Math.max(1, rx)) * bank;
      return Math.max(crest * 0.95, upper);
    };

    const draw = (now: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = INK;
      ctx.fillStyle = INK;
      ctx.lineCap = "round";
      sx += (mx - sx) * 0.15;
      sy += (my - sy) * 0.15;
      const t = still ? 0 : now * 0.00022;
      for (let i = ripples.length - 1; i >= 0; i--) if (now - ripples[i].t0 > RIPPLE_MS) ripples.splice(i, 1);

      const cols = Math.ceil(w / cell) + 1;
      const rows = Math.ceil(h / cell) + 1;
      const dots = new Path2D();
      const thin = new Path2D();
      const bold = new Path2D();
      for (let ci = 0; ci < cols; ci++) {
        const x = ci * cell + cell / 2;
        const rx = ridge(x, t);
        for (let ri = 0; ri < rows; ri++) {
          const y = ri * cell + cell / 2;
          let v = field(x, y, t, rx) * (calm.length ? calmFactor(x, y) : 1);
          const dx = x - sx, dy = y - sy;
          const d2 = dx * dx + dy * dy;
          if (d2 < RADIUS * RADIUS * 4) v += 0.55 * Math.exp(-d2 / (RADIUS * RADIUS));
          for (const r of ripples) {
            const age = now - r.t0;
            const off = Math.sqrt((x - r.x) ** 2 + (y - r.y) ** 2) - age * 0.6;
            if (Math.abs(off) < 30) v += 0.5 * (1 - Math.abs(off) / 30) * (1 - age / RIPPLE_MS);
          }
          if (v > 1) v = 1;
          if (v < MIN) {
            dots.rect(x - 0.6, y - 0.6, 1.2, 1.2);
            continue;
          }
          const s = 1.2 + v * (cell * 0.3); // half-size of the x
          const p = v > 0.6 ? bold : thin;
          p.moveTo(x - s, y - s);
          p.lineTo(x + s, y + s);
          p.moveTo(x + s, y - s);
          p.lineTo(x - s, y + s);
        }
      }
      ctx.fill(dots);
      ctx.lineWidth = 1;
      ctx.stroke(thin);
      ctx.lineWidth = 1.6;
      ctx.stroke(bold);
    };

    const frame = (now: number) => {
      draw(now);
      raf = requestAnimationFrame(frame);
    };
    const start = () => {
      if (still || running || document.hidden || !onScreen) return;
      running = true;
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };

    const local = (e: PointerEvent) => {
      const r = c.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top] as const;
    };
    const onMove = (e: PointerEvent) => { [mx, my] = local(e); };
    const onLeave = () => { mx = my = -1e4; };
    const onDown = (e: PointerEvent) => { if (!still) { const [x, y] = local(e); ripples.push({ x, y, t0: performance.now() }); } };
    let rt = 0;
    const onResize = () => { clearTimeout(rt); rt = window.setTimeout(() => { build(); draw(performance.now()); }, 100); };
    const onVis = () => (document.hidden || !onScreen ? stop() : start());
    const io = new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; onVis(); });
    const ro = new ResizeObserver(onResize);

    build();
    draw(performance.now());
    io.observe(c);
    ro.observe(c.parentElement!);
    start();
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    window.addEventListener("pointerdown", onDown, { passive: true });
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stop();
      io.disconnect();
      ro.disconnect();
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("pointerdown", onDown);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  return <canvas ref={ref} className="wavefield" aria-hidden="true" />;
}
