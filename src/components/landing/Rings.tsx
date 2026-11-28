"use client";

import { useEffect, useRef } from "react";
import { ELYSIUM_MARK } from "@/lib/elysiumMark";

// The Elysium mark (a circle of stacked chevrons) drawn in ink x glyphs, always moving.
// Healthy: the mark is whole and a pulse travels out from its centre. As health drops the
// glyphs pack tighter; past roughly half way the mark cracks along jagged lines, the shards
// fly apart and keep drifting outward, glyphs shake and debris scatters far beyond the
// circle. The canvas is larger than its box so nothing is clipped. Danger reads as density
// and disorder, never colour. Reduced motion: one still frame.

const INK = "#0b0e14";
const BLEED = 1.8; // canvas size relative to the box, room for the spread

type Glyph = {
  x: number;
  y: number;
  r: number;
  bold: boolean;
  ph: number;
  dist: number;
  ang: number;
  shard: number;
  debris: number;
};

export function Rings({ health, label = true }: { health: number; inner?: number; label?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = box.current, c = cv.current;
    const ctx = c?.getContext("2d");
    if (!el || !c || !ctx) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let onScreen = true, running = false, raf = 0;
    let full = 0, dpr = 1, risk = 0, shatter = 0, R = 1;
    let glyphs: Glyph[] = [];
    let shardDir: (readonly [number, number])[] = [];
    // cursor in canvas space, eased so the effect glides after the pointer
    let mx = -1e4, my = -1e4, sx = -1e4, sy = -1e4;

    // base layout, recomputed only when health or size changes
    const build = () => {
      dpr = Math.min(1.25, window.devicePixelRatio || 1);
      const base = Math.min(el.clientWidth, el.clientHeight || el.clientWidth); // always a true circle
      full = Math.round(base * BLEED);
      c.width = Math.round(full * dpr);
      c.height = Math.round(full * dpr);
      c.style.width = `${full}px`;
      c.style.height = `${full}px`;
      c.style.left = `${(el.clientWidth - full) / 2}px`;
      c.style.top = `${((el.clientHeight || base) - full) / 2}px`;

      const hp = Math.max(0.05, Math.min(1, health / 100));
      risk = 1 - hp; // 0 calm .. 1 critical
      const gap = 7 - 2 * risk; // glyphs pack tighter as risk grows
      const s = base * 0.9; // the mark itself
      const off = (full - s) / 2;
      const n = Math.ceil(s / gap);
      const m = document.createElement("canvas");
      m.width = n;
      m.height = n;
      const mc = m.getContext("2d")!;
      mc.scale(n / 364, n / 364);
      mc.fillStyle = "#000";
      mc.fill(new Path2D(ELYSIUM_MARK), "evenodd");
      const px = mc.getImageData(0, 0, n, n).data;

      const cx = full / 2, cy = full / 2;
      R = s / 2;
      const k0 = Math.min(1, Math.max(0, (risk - 0.45) / 0.45));
      shatter = k0 * k0 * (3 - 2 * k0);
      const SHARDS = 8;
      const ox = cx + R * 0.1, oy = cy - R * 0.06; // crack origin, off centre
      shardDir = Array.from({ length: SHARDS }, (_, k) => {
        const mid = ((k + 0.5) / SHARDS) * Math.PI * 2 - Math.PI;
        const h = Math.sin(k * 12.9898) * 43758.5453;
        const push = 0.6 + 0.4 * (h - Math.floor(h));
        return [Math.cos(mid) * push, Math.sin(mid) * push] as const;
      });

      glyphs = [];
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const a = px[(j * n + i) * 4 + 3] / 255;
          if (a < 0.35) continue;
          const x = off + (i + 0.5) * gap + ((j % 2) * gap) / 2;
          const y = off + (j + 0.5) * gap;
          const rr = Math.hypot(x - cx, y - cy) / R; // 1 at the liquidation circle
          const h1 = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
          const h2 = Math.sin(i * 269.5 + j * 183.3) * 43758.5453;
          const r1 = h1 - Math.floor(h1), r2 = h2 - Math.floor(h2);
          const dist = Math.hypot(x - ox, y - oy);
          let gx = x, gy = y, shard = -1, debris = 0;
          let ang = Math.atan2(y - oy, x - ox);
          if (shatter > 0) {
            // jagged crack lines: the sector boundary wobbles with distance
            const wob = ang + 0.25 * Math.sin(dist * 0.06) + 0.12 * Math.sin(dist * 0.17);
            const f = ((wob + Math.PI) / (Math.PI * 2)) * SHARDS;
            const k = ((Math.floor(f) % SHARDS) + SHARDS) % SHARDS;
            const edge = Math.min(f - Math.floor(f), 1 - (f - Math.floor(f)));
            if (edge < 0.04 + 0.14 * shatter && dist > R * 0.05) continue; // the crack opens
            shard = k;
            // shards fly far apart, outer pieces furthest
            const move = shatter * R * (0.12 + 0.45 * (dist / R));
            gx += shardDir[k][0] * move;
            gy += shardDir[k][1] * move;
            // glyphs loosen inside each shard
            const jitter = shatter * shatter * R * 0.09;
            gx += (r1 - 0.5) * 2 * jitter;
            gy += (r2 - 0.5) * 2 * jitter;
            // a growing share is thrown out as debris
            if (r1 < 0.3 * shatter * shatter) {
              debris = 1;
              const fly = shatter * R * (0.35 + 0.75 * r2);
              ang = Math.atan2(gy - oy, gx - ox) + (r2 - 0.5) * 1.1;
              gx += Math.cos(ang) * fly;
              gy += Math.sin(ang) * fly;
            }
          }
          const ring = rr > 0.9 ? 1 : 0;
          glyphs.push({
            x: gx,
            y: gy,
            r: (1.1 + 1.0 * risk + 0.5 * ring) * Math.min(1, a + 0.2) * (debris ? 0.85 : 1),
            bold: risk > 0.5 || ring === 1,
            ph: r2 * Math.PI * 2,
            dist,
            ang,
            shard,
            debris,
          });
        }
      }
    };

    // every frame: a pulse runs out from the centre; shards keep drifting outward and
    // bobbing; debris keeps flying away and wrapping back, so the break never stands still
    const draw = (now: number) => {
      const t = still ? 0 : now * 0.001;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, full, full);
      ctx.strokeStyle = INK;
      ctx.lineCap = "round";
      const thin = new Path2D();
      const bold = new Path2D();
      sx += (mx - sx) * 0.2;
      sy += (my - sy) * 0.2;
      const speed = 1.6 + 2.6 * risk; // the pulse quickens as liquidation nears
      for (const g of glyphs) {
        const pulse = 0.5 + 0.5 * Math.sin(g.dist * 0.035 - t * speed);
        let r = g.r * (0.55 + 0.9 * pulse);
        // a gentle swell flows across the mark even when healthy
        let x = g.x + Math.sin(t * 1.3 + g.y * 0.045 + g.ph * 0.3) * 1.8;
        let y = g.y + Math.cos(t * 1.1 + g.x * 0.045) * 1.8;
        if (g.shard >= 0) {
          const d = shardDir[g.shard];
          const breathe = 0.5 + 0.5 * Math.sin(t * 0.8 + g.shard * 1.3);
          const drift = shatter * R * 0.12 * breathe; // shards keep pushing out and settling
          x += d[0] * drift + Math.sin(t * 1.1 + g.shard * 1.7) * shatter * R * 0.03;
          y += d[1] * drift + Math.cos(t * 1.3 + g.shard * 2.3) * shatter * R * 0.03;
          const jt = shatter * shatter * 2.2;
          x += Math.sin(t * 7 + g.ph) * jt;
          y += Math.cos(t * 6 + g.ph) * jt;
        }
        if (g.debris) {
          // debris flies outward in a loop: out, fade small, back in
          const cycle = (t * 0.22 + g.ph / (Math.PI * 2)) % 1;
          const out = shatter * R * 0.55 * cycle;
          x += Math.cos(g.ang) * out + Math.sin(t * 1.4 + g.ph) * shatter * R * 0.04;
          y += Math.sin(g.ang) * out + Math.cos(t * 1.2 + g.ph) * shatter * R * 0.04;
          r *= 1 - 0.7 * cycle;
          if (r < 0.4) continue;
        }
        // cursor: glyphs part around the pointer like a ripple and swell at its edge
        const cdx = x - sx, cdy = y - sy;
        const cd2 = cdx * cdx + cdy * cdy;
        if (cd2 < 12000) {
          const cd = Math.sqrt(cd2) || 1;
          const f = Math.exp(-cd2 / 3200);
          const ripple = 0.5 + 0.5 * Math.sin(cd * 0.12 - t * 6);
          x += (cdx / cd) * f * (16 + 6 * ripple);
          y += (cdy / cd) * f * (16 + 6 * ripple);
          r *= 1 + 0.9 * f;
        }
        const p = g.bold ? bold : thin;
        p.moveTo(x - r, y - r);
        p.lineTo(x + r, y + r);
        p.moveTo(x + r, y - r);
        p.lineTo(x - r, y + r);
      }
      ctx.lineWidth = 0.9 + 0.5 * risk;
      ctx.stroke(thin);
      ctx.lineWidth = 1.4 + 0.5 * risk;
      ctx.stroke(bold);
    };

    let lastDraw = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (now - lastDraw < 31) return; // 30 fps is smooth for this motion at half the cost
      lastDraw = now;
      draw(now);
    };
    const start = () => {
      if (still || running || !onScreen || document.hidden) return;
      running = true;
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };

    build();
    draw(performance.now());
    start();
    const ro = new ResizeObserver(() => {
      build();
      draw(performance.now());
    });
    ro.observe(el);
    const io = new IntersectionObserver(([e]) => {
      onScreen = e.isIntersecting;
      if (onScreen) start();
      else stop();
    });
    io.observe(el);
    const onMove = (e: PointerEvent) => {
      const b = c.getBoundingClientRect();
      mx = e.clientX - b.left;
      my = e.clientY - b.top;
      if (sx < -1e3) { sx = mx; sy = my; }
    };
    const onLeave = () => { mx = my = sx = sy = -1e4; };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    const onVis = () => (document.hidden ? stop() : start());
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stop();
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
    };
  }, [health]);

  return (
    <div ref={box} style={{ position: "absolute", inset: 0 }} aria-hidden="true">
      <canvas ref={cv} className="stage-canvas" />
      {label ? <span className="liq-label">liquidation</span> : null}
    </div>
  );
}
