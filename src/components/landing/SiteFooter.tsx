"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

// Footer: a giant VEXLON wordmark built from the same x-glyph field as the page. The word
// is rendered once into an offscreen mask; every grid cell samples it, so glyphs swell
// inside the letters and stay tiny outside. The cursor swells glyphs nearby. Ink only.

const INK = "#0b0e14";
const WORD = "VEXLON";

export function SiteFooter() {
  const box = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = box.current, c = cv.current;
    const ctx = c?.getContext("2d");
    if (!el || !c || !ctx) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0, h = 0, dpr = 1, cell = 9, cols = 0, rows = 0, raf = 0, running = false, onScreen = false;
    let mask = new Float32Array(0), cur = new Float32Array(0);
    let mx = -1e4, my = -1e4, sx = -1e4, sy = -1e4;

    const build = () => {
      dpr = Math.min(1.25, window.devicePixelRatio || 1);
      w = el.clientWidth;
      h = Math.round(w * 0.27);
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
      cell = w < 700 ? 6 : 9;
      cols = Math.ceil(w / cell);
      rows = Math.ceil(h / cell);
      // offscreen mask in the page's display serif
      const m = document.createElement("canvas");
      m.width = cols;
      m.height = rows;
      const mc = m.getContext("2d")!;
      const family = getComputedStyle(document.body).getPropertyValue("--font-serif").trim() || "Georgia";
      let size = rows * 1.15;
      mc.font = `400 ${size}px ${family}, Georgia, serif`;
      const tw = mc.measureText(WORD).width;
      size *= Math.min(1, (cols * 0.98) / tw);
      mc.font = `400 ${size}px ${family}, Georgia, serif`;
      mc.textAlign = "center";
      mc.textBaseline = "alphabetic";
      mc.fillStyle = "#000";
      mc.fillText(WORD, cols / 2, rows * 0.86);
      const px = mc.getImageData(0, 0, cols, rows).data;
      mask = new Float32Array(cols * rows);
      for (let i = 0; i < cols * rows; i++) mask[i] = px[i * 4 + 3] / 255;
      cur = new Float32Array(cols * rows);
    };

    const draw = (now: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = INK;
      ctx.fillStyle = INK;
      ctx.lineCap = "round";
      sx += (mx - sx) * 0.18;
      sy += (my - sy) * 0.18;
      const t = now * 0.0006;
      const thin = new Path2D();
      const bold = new Path2D();
      for (let ry = 0; ry < rows; ry++) {
        for (let rx = 0; rx < cols; rx++) {
          const i = ry * cols + rx;
          const x = rx * cell + cell / 2, y = ry * cell + cell / 2;
          let v = mask[i] * (0.82 + 0.18 * Math.sin(x * 0.02 + t + y * 0.015));
          const dx = x - sx, dy = y - sy;
          const d2 = dx * dx + dy * dy;
          if (d2 < 40000) v += 0.45 * Math.exp(-d2 / 9000) * (0.4 + mask[i]);
          if (v > 1) v = 1;
          const e = (cur[i] += (v - cur[i]) * (still ? 1 : 0.16));
          if (e < 0.12) continue; // nothing outside the letters, so the word has no box around it
          const s = 0.8 + e * cell * 0.4;
          const p = e > 0.6 ? bold : thin;
          p.moveTo(x - s, y - s);
          p.lineTo(x + s, y + s);
          p.moveTo(x + s, y - s);
          p.lineTo(x - s, y + s);
        }
      }
      ctx.lineWidth = 0.9;
      ctx.stroke(thin);
      ctx.lineWidth = 1.6;
      ctx.stroke(bold);
    };

    let lastDraw = 0;
    const frame = (now: number) => { raf = requestAnimationFrame(frame); if (now - lastDraw < 31) return; lastDraw = now; draw(now); };
    const start = () => { if (still || running || !onScreen || document.hidden) return; running = true; raf = requestAnimationFrame(frame); };
    const stop = () => { running = false; cancelAnimationFrame(raf); };
    const onMove = (e: PointerEvent) => { const r = c.getBoundingClientRect(); mx = e.clientX - r.left; my = e.clientY - r.top; };
    const onLeave = () => { mx = my = -1e4; };
    const io = new IntersectionObserver(([en]) => { onScreen = en.isIntersecting; if (onScreen) start(); else stop(); });
    const ro = new ResizeObserver(() => { build(); draw(performance.now()); });
    const onVis = () => (document.hidden ? stop() : start());

    document.fonts.ready.then(() => { build(); draw(performance.now()); io.observe(c); ro.observe(el); });
    c.addEventListener("pointermove", onMove);
    c.addEventListener("pointerleave", onLeave);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stop();
      io.disconnect();
      ro.disconnect();
      c.removeEventListener("pointermove", onMove);
      c.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  return (
    <footer className="site-footer">
      <div className="wrap" ref={box}>
        <h2 className="sr-only">Vexlon</h2>
        <canvas ref={cv} className="footer-word" aria-hidden="true" data-calm />
        <div className="footer-row" data-calm>
          <span>A risk layer for Hyperliquid perps, built on HyperEVM.</span>
          <nav aria-label="Footer">
            <Link href="/docs">Docs</Link>
            <Link href="/dashboard">Open app</Link>
            <a href="https://x.com/Vexlonxyz" target="_blank" rel="noopener noreferrer">X</a>
          </nav>
        </div>
      </div>
    </footer>
  );
}
