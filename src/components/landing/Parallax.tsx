"use client";

import { useEffect } from "react";

// Scroll parallax for any element with data-parallax="<speed>". The element shifts by
// (its distance from the viewport centre) * speed, on the GPU via translate3d. Positive
// speeds drift slower than the page, negative ones faster. Off under reduced motion.

export function Parallax() {
  // fade-in on scroll for [data-reveal]; children of a [data-reveal-group] are staggered
  useEffect(() => {
    const root = document.documentElement;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    root.classList.add("reveal-on");
    document.querySelectorAll("[data-reveal-group]").forEach((g) => {
      Array.from(g.children).forEach((c, i) => {
        (c as HTMLElement).dataset.reveal = "";
        (c as HTMLElement).style.setProperty("--i", String(i));
      });
    });
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add("in");
            io.unobserve(e.target);
          }
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.12 },
    );
    document.querySelectorAll("[data-reveal]").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const els = Array.from(document.querySelectorAll<HTMLElement>("[data-parallax]"));
    let raf = 0;
    const update = () => {
      raf = 0;
      const vh = window.innerHeight;
      // read every rect first, then write: mixing them forced a layout per element
      const rects = els.map((el) => el.parentElement!.getBoundingClientRect());
      els.forEach((el, i) => {
        const r = rects[i];
        if (r.bottom < -200 || r.top > vh + 200) return;
        const speed = Number(el.dataset.parallax) || 0;
        const delta = (r.top + r.height / 2 - vh / 2) * speed;
        el.style.transform = `translate3d(0, ${delta.toFixed(1)}px, 0)`;
      });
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
