"use client";

import { useRef, type ReactNode } from "react";

// A stone plate that tilts toward the pointer. Three layers in 3D space: an ink slab behind
// (reads as the plate's thickness when tilted), the cream face, and the engraving floating
// slightly in front. Two colours, no blur. Reduced motion: no tilt, the slab stays offset.

const MAX = 9; // degrees

export function Plate({ img, alt, children, wide = false, depth }: { img?: string; alt?: string; children?: ReactNode; wide?: boolean; depth?: number }) {
  const ref = useRef<HTMLDivElement>(null);

  const move = (e: React.PointerEvent) => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty("--rx", `${(-y * MAX).toFixed(2)}deg`);
    el.style.setProperty("--ry", `${(x * MAX).toFixed(2)}deg`);
    el.style.setProperty("--lift", "1");
  };
  const leave = () => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty("--rx", "0deg");
    el.style.setProperty("--ry", "0deg");
    el.style.setProperty("--lift", "0");
  };

  return (
    <div className={`plate${wide ? " wide" : ""}`} ref={ref} data-parallax={depth} onPointerMove={move} onPointerLeave={leave} tabIndex={0} onFocus={() => ref.current?.style.setProperty("--lift", "1")} onBlur={leave}>
      <div className="plate-body">
        <div className="plate-slab" aria-hidden="true" />
        <div className="plate-face">
          {img ? (
            <div className="plate-art-wrap">
              <div data-parallax="0.16">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="plate-art" src={img} alt={alt ?? ""} loading="lazy" width={1536} height={1024} />
              </div>
            </div>
          ) : null}
          {children ? <div className="plate-text">{children}</div> : null}
        </div>
      </div>
    </div>
  );
}
