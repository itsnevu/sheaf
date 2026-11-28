"use client";

import { useEffect, useRef } from "react";

// Full-page field of small "x" glyphs behind the whole landing. Each glyph's size follows a
// slowly moving scalar field in page space; the field scrolls at half the page speed, so it
// reads as a deep layer (parallax). Glyph sizes ease toward their target every frame, so the
// cursor swell and the drift look smooth. Near [data-calm] elements glyphs shrink to dots
// with a soft edge, keeping text readable. Ink only. Reduced motion: still frames on scroll.

const INK = "#0b0e14";
const CELL = 10;
const CELL_MOBILE = 13;
const DEPTH = 0.5; // field scroll speed relative to the page
const RADIUS = 170;
const RIPPLE_MS = 1200;
const CALM_EDGE = 90;
const BUCKETS = 5;

export function GlyphField() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let w = 0, h = 0, dpr = 1, cell = CELL, cols = 0, rows = 0, raf = 0;
    let cur = new Float32Array(0);
    let mx = -1e4, my = -1e4, sx = -1e4, sy = -1e4;
    let calm: { l: number; t: number; r: number; b: number }[] = [];
    let calmEls: Element[] = [];
    const ripples: { x: number; y: number; t0: number }[] = [];

    const build = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = document.documentElement.clientWidth;
      h = window.innerHeight;
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
      cell = w < 768 ? CELL_MOBILE : CELL;
      cols = Math.ceil(w / cell) + 1;
      rows = Math.ceil(h / cell) + 2;
      cur = new Float32Array(cols * rows);
      calmEls = Array.from(document.querySelectorAll("[data-calm]"));
    };

    const readCalm = () => {
      calm = [];
      for (const el of calmEls) {
        const r = el.getBoundingClientRect();
        if (r.bottom < -CALM_EDGE || r.top > h + CALM_EDGE) continue;
        calm.push({ l: r.left, t: r.top, r: r.right, b: r.bottom });
      }
    };

    // soft elliptical quiet zone around each calm element: no box edges, glyphs only
    // shrink (never vanish), fading back over a long organic falloff
    const calmFactor = (x: number, y: number) => {
      let f = 1;
      for (const k of calm) {
        const cx = (k.l + k.r) / 2, cy = (k.t + k.b) / 2;
        const rx = (k.r - k.l) / 2 + CALM_EDGE, ry = (k.b - k.t) / 2 + CALM_EDGE;
        const nx = (x - cx) / rx, ny = (y - cy) / ry;
        const d = Math.sqrt(nx * nx + ny * ny);
        if (d >= 1.25) continue;
        const g = Math.min(1, Math.max(0, (d - 0.75) / 0.5));
        const s = g * g * (3 - 2 * g);
        f = Math.min(f, 0.02 + 0.98 * s);
      }
      return f;
    };

    // page-space field: rolling dune ridges every ~900px plus drifting banks
    const field = (x: number, Y: number, t: number) => {
      const band = 900;
      const k = Math.floor(Y / band);
      const yy = Y - k * band;
      const ph = k * 1.7;
      const ridge = band * (0.78
        - 0.09 * Math.sin(x * 0.0042 + t * 0.9 + ph)
        - 0.06 * Math.sin(x * 0.0093 - t * 0.6 + 1.3 + ph)
        - 0.035 * Math.sin(x * 0.019 + t * 1.3 + 2.1 + ph));
      const d = yy - ridge;
      const crest = d < 0 ? Math.exp(d / 22) : Math.exp(-d / (band * 0.22));
      const blob = Math.sin(x * 0.0024 - t * 0.5 + ph) * Math.cos(Y * 0.0055 + t * 0.3) + 0.2 * Math.sin(Y * 0.021 + x * 0.004);
      const bank = Math.max(0, blob + 0.15) * 0.85;
      // every cell carries at least a small x, so the page always reads as a woven field
      return 0.14 + 0.86 * Math.min(1, Math.max(crest, bank));
    };

    const draw = (now: number) => {
      if (document.documentElement.clientWidth !== w || window.innerHeight !== h) build();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = INK;
      ctx.fillStyle = INK;
      ctx.lineCap = "round";
      sx += (mx - sx) * 0.18;
      sy += (my - sy) * 0.18;
      const t = still ? 0 : now * 0.00018;
      const scroll = window.scrollY * DEPTH;
      const off = scroll % cell; // glyphs move with the field, not the page
      const row0 = Math.floor(scroll / cell);
      for (let i = ripples.length - 1; i >= 0; i--) if (now - ripples[i].t0 > RIPPLE_MS) ripples.splice(i, 1);
      readCalm();

      const dots = new Path2D();
      const paths = Array.from({ length: BUCKETS }, () => new Path2D());
      const ease = still ? 1 : 0.14;
      for (let ri = 0; ri < rows; ri++) {
        const y = ri * cell + cell / 2 - off;
        const Y = (row0 + ri) * cell; // page-space row, stable while scrolling
        for (let ci = 0; ci < cols; ci++) {
          const x = ci * cell + cell / 2;
          let v = field(x, Y, t);
          const dx = x - sx, dy = y - sy;
          const d2 = dx * dx + dy * dy;
          if (d2 < RADIUS * RADIUS * 4) v += 0.6 * Math.exp(-d2 / (RADIUS * RADIUS));
          for (const r of ripples) {
            const age = now - r.t0;
            const o = Math.sqrt((x - r.x) ** 2 + (y - r.y) ** 2) - age * 0.55;
            if (Math.abs(o) < 34) v += 0.55 * (1 - Math.abs(o) / 34) * (1 - age / RIPPLE_MS);
          }
          if (calm.length) v *= calmFactor(x, y);
          if (v > 1) v = 1;
          // per-glyph easing keyed to the page row so scrolling does not reset it
          const idx = ((row0 + ri) % rows) * cols + ci;
          const e = cur[idx] + (v - cur[idx]) * ease;
          cur[idx] = e;
          if (e < 0.08) {
            dots.rect(x - 0.55, y - 0.55, 1.1, 1.1);
            continue;
          }
          const s = 0.9 + e * cell * 0.36;
          const p = paths[Math.min(BUCKETS - 1, Math.floor(e * BUCKETS))];
          p.moveTo(x - s, y - s);
          p.lineTo(x + s, y + s);
          p.moveTo(x + s, y - s);
          p.lineTo(x - s, y + s);
        }
      }
      ctx.fill(dots);
      for (let b = 0; b < BUCKETS; b++) {
        ctx.lineWidth = 0.75 + (b / (BUCKETS - 1)) * 1.05;
        ctx.stroke(paths[b]);
      }
    };

    let running = false;
    const frame = (now: number) => {
      draw(now);
      raf = requestAnimationFrame(frame);
    };
    const start = () => {
      if (running || document.hidden) return;
      running = true;
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };

    const onMove = (e: PointerEvent) => { mx = e.clientX; my = e.clientY; };
    const onLeave = () => { mx = my = -1e4; };
    const onDown = (e: PointerEvent) => { if (!still) ripples.push({ x: e.clientX, y: e.clientY, t0: performance.now() }); };
    const onScroll = () => { if (still) requestAnimationFrame(draw); };
    let rt = 0;
    const onResize = () => { clearTimeout(rt); rt = window.setTimeout(() => { build(); draw(performance.now()); }, 120); };
    const onVis = () => (document.hidden ? stop() : still ? undefined : start());

    build();
    draw(performance.now());
    if (!still) start();
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    window.addEventListener("pointerdown", onDown, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stop();
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  return <canvas ref={ref} className="glyphfield" aria-hidden="true" />;
}
