"use client";

import { useEffect } from "react";

// Scroll parallax for any element with data-parallax="<speed>". The element shifts by
// (its distance from the viewport centre) * speed, on the GPU via translate3d. Positive
// speeds drift slower than the page, negative ones faster. Off under reduced motion.

export function Parallax() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const els = Array.from(document.querySelectorAll<HTMLElement>("[data-parallax]"));
    let raf = 0;
    const update = () => {
      raf = 0;
      const vh = window.innerHeight;
      for (const el of els) {
        const speed = Number(el.dataset.parallax) || 0;
        const r = el.parentElement!.getBoundingClientRect();
        if (r.bottom < -200 || r.top > vh + 200) continue;
        const delta = (r.top + r.height / 2 - vh / 2) * speed;
        el.style.transform = `translate3d(0, ${delta.toFixed(1)}px, 0)`;
      }
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);
  return null;
}
