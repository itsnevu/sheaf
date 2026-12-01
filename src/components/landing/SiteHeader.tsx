"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

// Transparent at the top of the page; once you scroll it folds into a floating cream pill
// pill once you scroll.
export function SiteHeader({ current }: { current?: "docs" }) {
  const [floating, setFloating] = useState(false);

  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const y = window.scrollY;
      setFloating(y > 40);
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

  return (
    <header className={`site-header${floating ? " floating" : ""}`}>
      <div className="site-header-in" data-calm>
        <Link href="/" className="brand" aria-label="Vexlon home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-mark.webp" alt="" width={34} height={34} />
          <span>Vexlon</span>
        </Link>
        <nav className="site-links" aria-label="Main">
          <Link className="link" href="/docs" aria-current={current === "docs" ? "page" : undefined}>Docs</Link>
          <a className="link" href="https://x.com/Vexlonxyz" target="_blank" rel="noopener noreferrer">X</a>
          <Link className="pill" href="/dashboard">Open app</Link>
        </nav>
      </div>
    </header>
  );
}
