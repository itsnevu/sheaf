"use client";

import { useEffect, useRef } from "react";

// The Elysium mark (a circle of stacked chevrons) rendered as a halftone of ink x glyphs.
// The outer circle is the liquidation line and is always the densest band. As health drops
// the glyphs grow and pack tighter, so danger reads as density, never as colour. Drawn only
// when inputs or size change, and not while off screen.

const INK = "#0b0e14";
// Elysium logomark, viewBox 0 0 364 364, even-odd fill (from the official asset)
const ELYSIUM =
  "M364 182c0 100.516-81.484 182-182 182S0 282.516 0 182 81.484 0 182 0s182 81.484 182 182M181.878 14.911 81.105 73.093l34.443 19.885 66.33-38.295 66.013 38.112 34.443-19.886zm-.158 56.544-51.506 29.737 11.992 6.924 39.513-22.814 39.795 22.976 11.992-6.924zm-19.18 48.399-7.652-4.417 26.832-15.491 27.112 15.653-8.015 4.617-19.472-11.225zM59.56 70.331l-5.94 3.43c-14.761 17.03-26.19 37.029-33.271 58.98l39.212-22.639 60.864 35.14 34.446-19.884zm0 56.546-44.277 25.564q-.3 1.542-.57 3.094l9.601 5.539 35.246-20.349 34.353 19.833 11.934-6.958zm0 38.433 13.057 7.538 8.606-4.973-21.662-12.507-22.565 13.028 8.608 4.972zm244.88-94.98 5.941 3.43c14.761 17.032 26.19 37.03 33.271 58.981l-39.212-22.639-60.864 35.14-34.446-19.884zm0 56.547 44.278 25.564q.299 1.542.57 3.094l-9.602 5.539-35.245-20.349-34.353 19.833-11.934-6.958zm0 38.433-13.056 7.538-8.606-4.973 21.662-12.507 22.565 13.028-8.608 4.972zm-123.074-46.385L76.899 179.239l34.443 19.886 70.024-40.428 70.587 40.754 34.502-19.852zm.016 56.544-55.506 32.046 11.992 6.924 43.513-25.122 44.032 25.421 12.008-6.915zm0 28.491-30.832 17.801 8.61 4.971 22.222-12.83 22.712 13.113 8.621-4.965zm170.426-17.911.014-2.194c0-6.848-.405-13.6-1.193-20.236l-27.052 15.619 27.864 16.084q.308-4.604.367-9.273m-339.616 0-.014-2.194c0-6.848.405-13.601 1.193-20.236l27.052 15.619-27.864 16.084a172 172 0 0 1-.367-9.273m9.11 53.94 37.356-21.567 64.595 37.294 34.438-19.889-99.033-57.177-45.327 26.17a169 169 0 0 0 7.972 35.169m37.373-4.795-32.008 18.479a169 169 0 0 0 5.26 10.812l26.747-15.443 38.062 21.975 11.993-6.924zm0 28.491L38.29 275.454a170 170 0 0 0 4.789 7.177l15.595-9.004 16.768 9.681 8.61-4.97zm284.023-23.696-37.356-21.567-64.594 37.294-34.438-19.889 99.032-57.177 45.328 26.17a169 169 0 0 1-7.972 35.169m-37.372-4.795 32.007 18.479a169 169 0 0 1-5.259 10.812l-26.747-15.443-38.062 21.975-11.994-6.924zm0 28.491 20.384 11.769a170 170 0 0 1-4.789 7.177l-15.595-9.004-16.768 9.681-8.611-4.97zm-123.96-32.663-121.92 70.391a170.7 170.7 0 0 0 28.063 23.569l93.857-54.188 94.537 54.581a170.7 170.7 0 0 0 28.198-23.491zm.016 56.544-79.645 45.983a169 169 0 0 0 13.057 6.31l66.587-38.445 67.117 38.749c4.476-1.907 8.854-4 13.123-6.271zm0 28.491-51.209 29.565a169 169 0 0 0 11.582 3.257l39.627-22.88 39.99 23.09a169 169 0 0 0 11.657-3.213z";

export function Rings({ health, label = true }: { health: number; inner?: number; label?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = box.current, c = cv.current;
    const ctx = c?.getContext("2d");
    if (!el || !c || !ctx) return;
    let onScreen = true;

    const draw = () => {
      if (!onScreen) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const size = Math.min(el.clientWidth, el.clientHeight || el.clientWidth); // always a true circle
      c.width = Math.round(size * dpr);
      c.height = Math.round(size * dpr);
      c.style.width = `${size}px`;
      c.style.height = `${size}px`;
      c.style.left = `${(el.clientWidth - size) / 2}px`;
      c.style.top = `${((el.clientHeight || size) - size) / 2}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      const hp = Math.max(0.05, Math.min(1, health / 100));
      const risk = 1 - hp; // 0 calm .. 1 critical
      const gap = 7 - 2 * risk; // x glyphs need a little more room than dots // dots pack tighter as risk grows
      const pad = size * 0.14; // room for shards to spread without clipping
      const s = size - pad * 2;

      // rasterise the mark once at dot-grid resolution
      const n = Math.ceil(s / gap);
      const m = document.createElement("canvas");
      m.width = n;
      m.height = n;
      const mc = m.getContext("2d")!;
      mc.scale(n / 364, n / 364);
      mc.fillStyle = "#000";
      mc.fill(new Path2D(ELYSIUM), "evenodd");
      const px = mc.getImageData(0, 0, n, n).data;

      ctx.strokeStyle = INK;
      ctx.lineCap = "round";
      const thin = new Path2D();
      const bold = new Path2D();
      const cx = size / 2, cy = size / 2, R = s / 2;
      // shatter: from ~55% risk the mark cracks into shards that drift apart
      const k0 = Math.min(1, Math.max(0, (risk - 0.5) / 0.45));
      const shatter = k0 * k0 * (3 - 2 * k0);
      const SHARDS = 7;
      const ox = cx + R * 0.12, oy = cy - R * 0.08; // crack origin, off centre
      const shardDir = Array.from({ length: SHARDS }, (_, k) => {
        const mid = ((k + 0.5) / SHARDS) * Math.PI * 2 - Math.PI;
        const push = 0.55 + 0.45 * Math.abs(Math.sin(k * 12.9898) * 43758.5453 % 1);
        return [Math.cos(mid) * push, Math.sin(mid) * push] as const;
      });
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const a = px[(j * n + i) * 4 + 3] / 255;
          if (a < 0.35) continue;
          const x = pad + (i + 0.5) * gap + ((j % 2) * gap) / 2;
          const y = pad + (j + 0.5) * gap;
          const rr = Math.hypot(x - cx, y - cy) / R; // 1 at the liquidation circle
          let gx = x, gy = y;
          if (shatter > 0) {
            const ddx = x - ox, ddy = y - oy;
            const dist = Math.hypot(ddx, ddy);
            // jagged crack lines: the sector boundary wobbles with distance
            const ang = Math.atan2(ddy, ddx) + 0.22 * Math.sin(dist * 0.06) + 0.1 * Math.sin(dist * 0.17);
            const f = ((ang + Math.PI) / (Math.PI * 2)) * SHARDS;
            const k = ((Math.floor(f) % SHARDS) + SHARDS) % SHARDS;
            const edge = Math.min(f - Math.floor(f), 1 - (f - Math.floor(f)));
            if (edge < 0.05 + 0.1 * shatter && dist > R * 0.05) continue; // the crack opens
            const move = shatter * R * (0.05 + 0.14 * (dist / R));
            gx += shardDir[k][0] * move;
            gy += shardDir[k][1] * move;
            // per-glyph scatter, and a share of glyphs thrown far out as debris
            const h1 = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
            const h2 = Math.sin(i * 269.5 + j * 183.3) * 43758.5453;
            const r1 = h1 - Math.floor(h1), r2 = h2 - Math.floor(h2);
            const jitter = shatter * shatter * shatter * R * 0.05;
            gx += (r1 - 0.5) * 2 * jitter;
            gy += (r2 - 0.5) * 2 * jitter;
            if (r1 < 0.16 * shatter * shatter) {
              const fly = shatter * R * (0.12 + 0.22 * r2);
              const a2 = Math.atan2(gy - oy, gx - ox) + (r2 - 0.5) * 0.9;
              gx += Math.cos(a2) * fly;
              gy += Math.sin(a2) * fly;
            }
          }
          const ring = rr > 0.9 ? 1 : 0;
          const r = (1.1 + 1.0 * risk + 0.5 * ring) * Math.min(1, a + 0.2); // half-size of the x
          const p = risk > 0.5 || ring ? bold : thin;
          p.moveTo(gx - r, gy - r);
          p.lineTo(gx + r, gy + r);
          p.moveTo(gx + r, gy - r);
          p.lineTo(gx - r, gy + r);
        }
      }
      ctx.lineWidth = 0.9 + 0.5 * risk;
      ctx.stroke(thin);
      ctx.lineWidth = 1.4 + 0.5 * risk;
      ctx.stroke(bold);
    };

    const ro = new ResizeObserver(draw);
    ro.observe(el);
    const io = new IntersectionObserver(([e]) => {
      onScreen = e.isIntersecting;
      if (onScreen) draw();
    });
    io.observe(el);
    draw();
    return () => {
      ro.disconnect();
      io.disconnect();
    };
  }, [health]);

  return (
    <div ref={box} style={{ position: "absolute", inset: 0 }} aria-hidden="true">
      <canvas ref={cv} className="stage-canvas" />
      {label ? <span className="liq-label">liquidation</span> : null}
    </div>
  );
}
