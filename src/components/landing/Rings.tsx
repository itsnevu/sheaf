"use client";

import { useEffect, useRef } from "react";

// Concentric halftone rings, always ink on cream. The outermost ring is liquidation and is
// the densest. As health drops the inner rings crowd outward toward it and get denser:
// danger is shown by dot density, never by colour. Drawn only when inputs or size change,
// and not at all while off screen.

const INK = "#0b0e14";

export function Rings({ health, inner = 0.3, label = true }: { health: number; inner?: number; label?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = box.current, c = cv.current;
    const ctx = c?.getContext("2d");
    if (!el || !c || !ctx) return;
    let onScreen = true;
    let size = 0;

    const draw = () => {
      if (!onScreen) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      size = el.clientWidth;
      c.width = Math.round(size * dpr);
      c.height = Math.round(size * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      ctx.fillStyle = INK;
      const cx = size / 2, cy = size / 2;
      const R = size * 0.47; // liquidation ring
      const r0 = size * inner;
      const hp = Math.max(0.05, Math.min(1, health / 100));
      const rings = 7;
      for (let i = 0; i <= rings; i++) {
        const f = i / rings; // 0 inner .. 1 liquidation
        // as health drops, the open band compresses toward the liquidation ring
        const rad = i === rings ? R : R - (R - r0) * (1 - f) * hp;
        const crowd = 1 - hp; // 0 calm .. 1 critical
        const gap = Math.max(2.6, (11 - 8 * f) * (1 - 0.55 * crowd)); // denser outward and as risk grows
        const dot = i === rings ? 2.4 : 1.3 + 1.1 * f + 0.6 * crowd;
        const count = Math.max(12, Math.floor((2 * Math.PI * rad) / gap));
        for (let k = 0; k < count; k++) {
          const a = (k / count) * Math.PI * 2 + (i % 2) * (Math.PI / count);
          ctx.beginPath();
          ctx.arc(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, dot / 2, 0, Math.PI * 2);
          ctx.fill();
        }
        if (i === rings) {
          // a second, offset row makes the liquidation ring the densest band
          for (let k = 0; k < count; k++) {
            const a = (k / count) * Math.PI * 2 + Math.PI / count;
            ctx.beginPath();
            ctx.arc(cx + Math.cos(a) * (rad - 4), cy + Math.sin(a) * (rad - 4), 1.1, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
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
  }, [health, inner]);

  return (
    <div ref={box} style={{ position: "absolute", inset: 0 }} aria-hidden="true">
      <canvas ref={cv} className="stage-canvas" />
      {label ? <span className="liq-label">liquidation</span> : null}
    </div>
  );
}
