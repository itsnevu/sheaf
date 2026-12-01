import type { ReactNode } from "react";
import { Providers } from "../providers";
import { Nav } from "@/components/Nav";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <Providers>
      <div className="app">
        <a className="skip" href="#main">Skip to content</a>
        <Nav />
        <main id="main" className="wrap">{children}</main>
        <footer className="wrap foot rule-top">
          <span>Vexlon is a risk layer: a tool that acts in stages under the rules you lock. It never holds funds, promises no outcome, and does not remove liquidation risk. <a href="https://x.com/Vexlonxyz" target="_blank" rel="noopener noreferrer">Follow on X</a></span>
        </footer>
      </div>
    </Providers>
  );
}
