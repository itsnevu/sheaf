"use client";

import { useEffect, useRef } from "react";

// One canvas behind the whole page. Every dot has an origin and a current position.
//   idle:   slow noise drift, amplitude 1.5px
//   cursor: dots within 140px are pushed away (max 18px) and spring back
//   forms:  inside a [data-dotform] box, on hover/focus dots tighten to a 7px grid and grow
//           to 2.4px over 220ms (ease-out); the box edge is always drawn in dots
//   click:  one radial wave, fading over 600ms
// Text is never drawn here. Reduced motion or a failed canvas: no canvas at all, a static
// CSS dot pattern instead (html.dots-static).

const INK = "#0b0e14";
const SPACING = 14;
const SPACING_MOBILE = 20;
const DOT = 1.6;
const DOT_FORM = 2.4;
const FORM_GRID = 7;
const RADIUS = 140;
const PUSH = 18;
const NOISE = 1.5;
const WAVE_MS = 600;
const EASE_MS = 220;
const MAX_DESKTOP = 12000;
const MAX_MOBILE = 4000;

type Form = { el: Element; t: number; target: number; r: DOMRect | null };

export function DotField() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (reduce || !canvas || !ctx) {
      root.classList.add("dots-static");
      return;
    }
    root.classList.remove("dots-static");

    let w = 0, h = 0, dpr = 1, n = 0;
    let ox = new Float32Array(0), oy = new Float32Array(0), x = ox, y = ox, vx = ox, vy = ox, ph = ox;
    let mx = -1e4, my = -1e4;
    const waves: { x: number; y: number; t0: number }[] = [];
    const forms = new Map<Element, Form>();
    const visible = new Set<Element>();
    let raf = 0;
    let running = false;
    let last = performance.now();

    const build = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = document.documentElement.clientWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`; // CSS size must equal the drawing size, or rects drift
      canvas.style.height = `${h}px`;
      const mobile = w < 768;
      const cap = mobile ? MAX_MOBILE : MAX_DESKTOP;
      let s = mobile ? SPACING_MOBILE : SPACING;
      while (Math.ceil(w / s) * Math.ceil(h / s) > cap) s += 1;
      const cols = Math.ceil(w / s) + 1, rows = Math.ceil(h / s) + 1;
      n = cols * rows;
      ox = new Float32Array(n); oy = new Float32Array(n);
      x = new Float32Array(n); y = new Float32Array(n);
      vx = new Float32Array(n); vy = new Float32Array(n); ph = new Float32Array(n);
      let i = 0;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        ox[i] = x[i] = c * s + s / 2;
        oy[i] = y[i] = r * s + s / 2;
        ph[i] = Math.sin(i * 12.9898) * 43758.5453 % 6.283;
        i++;
      }
    };

    // forms: track the ones on screen; hover and keyboard focus both tighten
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) e.isIntersecting ? visible.add(e.target) : visible.delete(e.target);
    });
    const on = (el: Element, v: number) => () => { const f = forms.get(el); if (f) f.target = v; };
    const attach = () => {
      document.querySelectorAll("[data-dotform]").forEach((el) => {
        if (forms.has(el)) return;
        forms.set(el, { el, t: 0, target: 0, r: null });
        io.observe(el);
        el.addEventListener("pointerenter", on(el, 1));
        el.addEventListener("pointerleave", on(el, 0));
        el.addEventListener("focusin", on(el, 1));
        el.addEventListener("focusout", on(el, 0));
      });
    };

    const onMove = (e: PointerEvent) => { mx = e.clientX; my = e.clientY; };
    const onLeave = () => { mx = my = -1e4; };
    const onDown = (e: PointerEvent) => { waves.push({ x: e.clientX, y: e.clientY, t0: performance.now() }); };
    let resizeT = 0;
    const onResize = () => { clearTimeout(resizeT); resizeT = window.setTimeout(build, 120); };
    const onVis = () => (document.hidden ? stop() : start());

    const frame = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = INK;

      // ease form progress toward its target (ease-out over EASE_MS)
      const active: Form[] = [];
      for (const el of visible) {
        const f = forms.get(el);
        if (!f) continue;
        const k = 1 - Math.pow(1 - Math.min(1, dt / EASE_MS), 3);
        f.t += (f.target - f.t) * Math.max(k, 0.08);
        if (Math.abs(f.target - f.t) < 0.002) f.t = f.target;
        f.r = el.getBoundingClientRect();
        active.push(f);
      }
      for (let i = waves.length - 1; i >= 0; i--) if (now - waves[i].t0 > WAVE_MS) waves.splice(i, 1);

      const tn = now * 0.00025;
      for (let i = 0; i < n; i++) {
        let tx = ox[i] + Math.sin(ph[i] + tn) * NOISE;
        let ty = oy[i] + Math.cos(ph[i] * 1.3 + tn * 0.8) * NOISE;
        let size = DOT;

        for (let j = 0; j < active.length; j++) {
          const f = active[j], r = f.r!;
          if (f.t > 0 && ox[i] >= r.left && ox[i] <= r.right && oy[i] >= r.top && oy[i] <= r.bottom) {
            const sx = r.left + Math.round((ox[i] - r.left) / FORM_GRID) * FORM_GRID;
            const sy = r.top + Math.round((oy[i] - r.top) / FORM_GRID) * FORM_GRID;
            tx += (sx - tx) * f.t;
            ty += (sy - ty) * f.t;
            size = DOT + (DOT_FORM - DOT) * f.t;
            break;
          }
        }

        const dx = ox[i] - mx, dy = oy[i] - my;
        const d2 = dx * dx + dy * dy;
        if (d2 < RADIUS * RADIUS) {
          const d = Math.sqrt(d2) || 1;
          const p = (1 - d / RADIUS) * PUSH;
          tx += (dx / d) * p;
          ty += (dy / d) * p;
        }
        for (let k = 0; k < waves.length; k++) {
          const wv = waves[k];
          const age = now - wv.t0;
          const ring = age * 0.9;
          const ddx = ox[i] - wv.x, ddy = oy[i] - wv.y;
          const dd = Math.sqrt(ddx * ddx + ddy * ddy) || 1;
          const off = Math.abs(dd - ring);
          if (off < 26) {
            const a = (1 - off / 26) * 7 * (1 - age / WAVE_MS);
            tx += (ddx / dd) * a;
            ty += (ddy / dd) * a;
          }
        }

        vx[i] = (vx[i] + (tx - x[i]) * 0.14) * 0.72;
        vy[i] = (vy[i] + (ty - y[i]) * 0.14) * 0.72;
        x[i] += vx[i];
        y[i] += vy[i];
        if (x[i] < -4 || x[i] > w + 4 || y[i] < -4 || y[i] > h + 4) continue;
        ctx.fillRect(x[i] - size / 2, y[i] - size / 2, size, size);
      }

      // forms: fill the 7px nodes the coarse grid does not cover, and draw the edge in dots
      for (let j = 0; j < active.length; j++) {
        const f = active[j], r = f.r!;
        if (r.bottom < 0 || r.top > h) continue;
        const sEdge = DOT + (DOT_FORM - DOT) * f.t;
        for (let ex = r.left; ex <= r.right; ex += FORM_GRID) {
          ctx.fillRect(ex - sEdge / 2, r.top - sEdge / 2, sEdge, sEdge);
          ctx.fillRect(ex - sEdge / 2, r.bottom - sEdge / 2, sEdge, sEdge);
        }
        for (let ey = r.top + FORM_GRID; ey < r.bottom; ey += FORM_GRID) {
          ctx.fillRect(r.left - sEdge / 2, ey - sEdge / 2, sEdge, sEdge);
          ctx.fillRect(r.right - sEdge / 2, ey - sEdge / 2, sEdge, sEdge);
        }
        if (f.t > 0.02) {
          const s = DOT_FORM * f.t;
          for (let fy = r.top + FORM_GRID; fy < r.bottom - 2; fy += FORM_GRID) {
            if (fy < -4 || fy > h + 4) continue;
            for (let fx = r.left + FORM_GRID; fx < r.right - 2; fx += FORM_GRID) {
              if (((fx - r.left) / FORM_GRID + (fy - r.top) / FORM_GRID) % 2 === 0) continue;
              ctx.fillRect(fx - s / 2, fy - s / 2, s, s);
            }
          }
        }
      }

      raf = requestAnimationFrame(frame);
    };

    const start = () => {
      if (running || document.hidden) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };

    try {
      build();
      attach();
      const mo = new MutationObserver(attach);
      mo.observe(document.body, { childList: true, subtree: true });
      window.addEventListener("pointermove", onMove, { passive: true });
      window.addEventListener("pointerleave", onLeave);
      window.addEventListener("pointerdown", onDown, { passive: true });
      window.addEventListener("resize", onResize);
      document.addEventListener("visibilitychange", onVis);
      start();
      return () => {
        stop();
        mo.disconnect();
        io.disconnect();
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerleave", onLeave);
        window.removeEventListener("pointerdown", onDown);
        window.removeEventListener("resize", onResize);
        document.removeEventListener("visibilitychange", onVis);
      };
    } catch {
      root.classList.add("dots-static");
    }
  }, []);

  return <canvas ref={ref} className="dotfield" aria-hidden="true" />;
}
