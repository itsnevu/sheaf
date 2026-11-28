"use client";

import { useEffect, useRef } from "react";

// Full-page field of small "x" glyphs behind the whole landing. Each glyph's size follows a
// slowly moving scalar field in page space; the field scrolls at half the page speed, so it
// reads as a deep layer (parallax). Glyph sizes ease toward their target every frame, so the
// cursor swell and the drift look smooth. Near [data-calm] elements glyphs shrink to dots
// with a soft edge, keeping text readable. Ink only. Reduced motion: still frames on scroll.

const INK = "#0b0e14";
const CELL = 12;
const CELL_MOBILE = 13;
const DEPTH = 0.5; // field scroll speed relative to the page
const RADIUS = 170;
const RIPPLE_MS = 1200;
const CALM_EDGE = 110;
const BUCKETS = 5;
// Hyperliquid's mark (two joined lobes), from the official logo; bounds x 2..153, y 52..155
const HL_MARK = "M152.75393,98.33694c0,49.53839-30.41458,65.4366-46.54323,51.38164-13.13338-11.52047-17.05043-35.94411-36.86579-38.47859-25.11487-2.99537-27.419,30.41426-44.00855,30.41426-19.35459,0-23.04117-27.87978-23.04117-42.39574,0-14.74629,4.14741-34.7921,20.50659-34.7921,19.12413,0,20.27625,28.80147,44.23899,27.18856,23.7324-1.61291,24.19319-31.56639,39.86116-44.23897,13.59385-11.29016,45.852.69123,45.852,50.92094Z";

export function GlyphField() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let w = 0, h = 0, dpr = 1, cell = CELL, cols = 0, rows = 0, raf = 0;
    let cur = new Float32Array(0);
    let kind = new Uint8Array(0); // 0 x, 1 /, 2 \, 3 +, 4 #; fixed per cell
    let mx = -1e4, my = -1e4, sx = -1e4, sy = -1e4;
    let calm: { l: number; t: number; r: number; b: number }[] = [];
    let calmEls: Element[] = [];
    // one page band holds one large soft-edged mark; bands alternate mirrored
    let band = 1000, bandRows = 1, mask = new Float32Array(0);
    // the hero is a clearing shaped like Hyperliquid's mark: dense glyphs outside, none inside
    let heroH = 0, heroRows = 0, heroMask = new Float32Array(0);
    const ripples: { x: number; y: number; t0: number }[] = [];

    const build = () => {
      dpr = 1; // background layer: 1x is plenty and keeps rasterising cheap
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
      kind = new Uint8Array(cols * rows);
      for (let i = 0; i < cols * rows; i++) {
        const hh = Math.sin(i * 12.9898 + 4.1) * 43758.5453;
        const pk = hh - Math.floor(hh);
        kind[i] = pk < 0.05 ? 1 : pk < 0.08 ? 2 : pk < 0.1 ? 3 : pk < 0.12 ? 4 : 0;
      }
      calmEls = Array.from(document.querySelectorAll("[data-calm]"));
      band = Math.max(820, Math.round(h * 1.05));
      bandRows = Math.ceil(band / cell);
      const m = document.createElement("canvas");
      m.width = cols;
      m.height = bandRows;
      const mc = m.getContext("2d")!;
      const markW = 151, markH = 103;
      const scale = Math.min((cols * 0.6) / markW, (bandRows * 0.6) / markH);
      mc.filter = `blur(${Math.max(1.5, cols / 90)}px)`; // soft edges = smooth size gradient
      // low in the band, in the open space under the content
      mc.translate((cols - markW * scale) / 2 - 2 * scale, bandRows * 0.97 - markH * scale - 52 * scale);
      mc.scale(scale, scale);
      mc.fillStyle = "#000";
      mc.fill(new Path2D(HL_MARK));
      const px = mc.getImageData(0, 0, cols, bandRows).data;
      mask = new Float32Array(cols * bandRows);
      for (let i = 0; i < mask.length; i++) mask[i] = px[i * 4 + 3] / 255;

      const heroEl = document.querySelector<HTMLElement>(".hero-band");
      heroH = heroEl ? heroEl.offsetTop + heroEl.offsetHeight : 0;
      heroRows = Math.ceil(heroH / cell);
      heroMask = new Float32Array(cols * heroRows);
      if (heroRows > 0) {
        const hm = document.createElement("canvas");
        hm.width = cols;
        hm.height = heroRows;
        const hc = hm.getContext("2d")!;
        const content = heroEl!.querySelector(".hero") as HTMLElement | null;
        const cr = content?.getBoundingClientRect();
        const left = cr ? cr.left / cell : cols * 0.08;
        const width = cr ? cr.width / cell : cols * 0.84;
        const top = cr ? (cr.top + window.scrollY) / cell : heroRows * 0.12;
        const height = cr ? cr.height / cell : heroRows * 0.76;
        // fit the mark around the content with a margin, mirrored so the big lobe holds the copy
        const sc = Math.min((width * 1.3) / markW, (height * 1.32) / markH);
        hc.filter = `blur(${Math.max(1.2, cols / 140)}px)`;
        hc.translate(left + width * 0.47 + (markW * sc) / 2 + 2 * sc, top + height / 2 - (markH * sc) / 2 - 52 * sc);
        hc.scale(-sc, sc);
        hc.fillStyle = "#000";
        hc.fill(new Path2D(HL_MARK));
        const hp = hc.getImageData(0, 0, cols, heroRows).data;
        for (let i = 0; i < heroMask.length; i++) heroMask[i] = hp[i * 4 + 3] / 255;
      }
    };

    // calm rects are measured in page space only now and then (never every frame, which
    // forced a layout each frame), then shifted by the scroll position
    let calmPage: { l: number; t: number; r: number; b: number }[] = [];
    let calmAt = -1e9;
    const measureCalm = () => {
      const sy0 = window.scrollY;
      calmPage = calmEls.map((el) => {
        const r = el.getBoundingClientRect();
        return { l: r.left, t: r.top + sy0, r: r.right, b: r.bottom + sy0 };
      });
    };
    const readCalm = (now: number) => {
      if (now - calmAt > 400) { measureCalm(); calmAt = now; }
      const sy0 = window.scrollY;
      calm = [];
      for (const k of calmPage) {
        const t0 = k.t - sy0, b0 = k.b - sy0;
        if (b0 < -CALM_EDGE * 1.4 || t0 > h + CALM_EDGE * 1.4) continue;
        calm.push({ l: k.l, t: t0, r: k.r, b: b0 });
      }
    };

    // quiet zone that covers the whole text block (corners included), then fades out over
    // a long edge whose distance wobbles slightly, so the boundary never reads as a box
    const calmFactor = (x: number, y: number) => {
      let f = 1;
      for (const k of calm) {
        const dx = Math.max(k.l - x, 0, x - k.r);
        const dy = Math.max(k.t - y, 0, y - k.b);
        if (dx > CALM_EDGE * 1.4 || dy > CALM_EDGE * 1.4) continue;
        const wobble = 14 * Math.sin(x * 0.045 + y * 0.03) + 10 * Math.sin(y * 0.07 - x * 0.02);
        const d = Math.sqrt(dx * dx + dy * dy) - 10 + wobble;
        const g = Math.min(1, Math.max(0, d / CALM_EDGE));
        f = Math.min(f, g * g * (3 - 2 * g));
      }
      return f;
    };

    // page-space field: the Hyperliquid mark per band, breathing slowly, on a light base
    const field = (ci: number, Y: number, x: number, t: number) => {
      if (Y < heroH) {
        const hr = Math.floor(Y / cell);
        const inside = heroMask[hr * cols + ci] || 0;
        if (inside > 0.55) return -1; // the clearing: nothing drawn at all
        // waves travelling across the field, always moving, no hover needed
        // one or two broad, slow swells instead of many tight waves
        const swell = 0.5 + 0.5 * Math.sin(x * 0.0032 + Y * 0.0021 - t * 1.1 + Math.sin(Y * 0.0017 + t * 0.4));
        const edge = 1 - inside / 0.55; // glyphs shrink toward the clearing's edge
        return (0.38 + 0.32 * swell) * edge;
      }
      Y -= heroH;
      const k = Math.floor(Y / band);
      let r = Math.floor((Y - k * band) / cell);
      if (r >= bandRows) r = bandRows - 1;
      const drift = Math.round(Math.sin(t * 0.8 + k) * cols * 0.08);
      let c2 = (k % 2 ? cols - 1 - ci : ci) - drift; // mirror every other band, drifting
      if (c2 < 0 || c2 >= cols) c2 = -1;
      const m = c2 < 0 ? 0 : mask[r * cols + c2] || 0;
      const swell = 0.5 + 0.5 * Math.sin(x * 0.0028 + Y * 0.0019 - t * 0.9);
      return 0.13 + 0.05 * swell + 0.58 * m * (0.94 + 0.06 * swell);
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
      const t = still ? 0 : now * 0.00042;
      const scroll = window.scrollY * DEPTH;
      const off = scroll % cell; // glyphs move with the field, not the page
      const row0 = Math.floor(scroll / cell);
      for (let i = ripples.length - 1; i >= 0; i--) if (now - ripples[i].t0 > RIPPLE_MS) ripples.splice(i, 1);
      readCalm(now);

      const dots = new Path2D();
      const paths = Array.from({ length: BUCKETS }, () => new Path2D());
      const ease = still ? 1 : 0.14;
      for (let ri = 0; ri < rows; ri++) {
        const y = ri * cell + cell / 2 - off;
        const Y = (row0 + ri) * cell; // page-space row, stable while scrolling
        for (let ci = 0; ci < cols; ci++) {
          const x = ci * cell + cell / 2;
          let v = field(ci, Y, x, t);
          if (v < 0) {
            cur[((row0 + ri) % rows) * cols + ci] = 0;
            continue;
          }
          const dx = x - sx, dy = y - sy;
          const d2 = dx * dx + dy * dy;
          if (d2 < RADIUS * RADIUS * 4) v += 0.3 * Math.exp(-d2 / (RADIUS * RADIUS));
          for (const r of ripples) {
            const age = now - r.t0;
            const o = Math.sqrt((x - r.x) ** 2 + (y - r.y) ** 2) - age * 0.55;
            if (Math.abs(o) < 34) v += 0.55 * (1 - Math.abs(o) / 34) * (1 - age / RIPPLE_MS);
          }
          let quiet = 1;
          if (calm.length) {
            quiet = calmFactor(x, y);
            v *= quiet;
          }
          if (v > 1) v = 1;
          // per-glyph easing keyed to the page row so scrolling does not reset it
          const idx = ((row0 + ri) % rows) * cols + ci;
          const e = cur[idx] + (v - cur[idx]) * ease;
          cur[idx] = e;
          if (quiet < 0.05) continue; // nothing at all behind the text itself
          if (e < 0.08) {
            dots.rect(x - 0.55, y - 0.55, 1.1, 1.1);
            continue;
          }
          const s = 0.9 + e * cell * 0.3;
          const p = paths[Math.min(BUCKETS - 1, Math.floor(e * BUCKETS))];
          // about one in eight cells wear a /, \, + or # instead of an x; the picks stay fixed (no flicker)
          const k = kind[idx];
          if (k === 1) {
            // "/"
            p.moveTo(x - s * 0.8, y + s);
            p.lineTo(x + s * 0.8, y - s);
          } else if (k === 2) {
            // "\\"
            p.moveTo(x - s * 0.8, y - s);
            p.lineTo(x + s * 0.8, y + s);
          } else if (k === 3) {
            // "+"
            p.moveTo(x - s, y);
            p.lineTo(x + s, y);
            p.moveTo(x, y - s);
            p.lineTo(x, y + s);
          } else if (k === 4) {
            // "#"
            const q = s * 0.5;
            p.moveTo(x - q, y - s);
            p.lineTo(x - q * 1.3, y + s);
            p.moveTo(x + q * 1.3, y - s);
            p.lineTo(x + q, y + s);
            p.moveTo(x - s, y - q);
            p.lineTo(x + s, y - q);
            p.moveTo(x - s, y + q);
            p.lineTo(x + s, y + q);
          } else {
            p.moveTo(x - s, y - s);
            p.lineTo(x + s, y + s);
            p.moveTo(x + s, y - s);
            p.lineTo(x - s, y + s);
          }
        }
      }
      ctx.fill(dots);
      for (let b = 0; b < BUCKETS; b++) {
        ctx.lineWidth = 0.75 + (b / (BUCKETS - 1)) * 1.05;
        ctx.stroke(paths[b]);
      }
    };

    let running = false;
    // the field drifts slowly, so 30 fps looks the same and halves the work
    let lastDraw = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (now - lastDraw < 31) return;
      lastDraw = now;
      draw(now);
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
    const onResize = () => { clearTimeout(rt); rt = window.setTimeout(() => { build(); calmAt = -1e9; draw(performance.now()); }, 120); };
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
