"use client";

import { useEffect, useRef, type ReactNode } from "react";
import Lenis from "lenis";

let current: Lenis | null = null;
const listeners = new Set<(l: Lenis | null) => void>();
/** the page's Lenis (null under reduced motion); scroll-linked code subscribes to stay in step */
export function onLenis(fn: (l: Lenis | null) => void) {
  listeners.add(fn);
  fn(current);
  return () => { listeners.delete(fn); };
}

export default function SmoothScroll({ children }: { children: ReactNode }) {
  const lenisRef = useRef<Lenis | null>(null);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const lenis = new Lenis({
      duration: 1.2,
      easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
    });
    lenisRef.current = lenis;
    current = lenis;
    listeners.forEach((fn) => fn(lenis));

    let raf: number;
    function tick(time: number) {
      lenis.raf(time);
      raf = requestAnimationFrame(tick);
    }
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      lenis.destroy();
      lenisRef.current = null;
      current = null;
      listeners.forEach((fn) => fn(null));
    };
  }, []);

  return <>{children}</>;
}
