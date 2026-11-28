import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { Providers } from "./providers";
import { Nav } from "@/components/Nav";

export const metadata: Metadata = {
  title: "Vexlon",
  description: "Non-custodial risk layer for perp positions. The rules are locked, not promised.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>
          <Nav />
          <main className="wrap">{children}</main>
          <footer className="wrap foot">
            Vexlon is a risk layer: a tool that watches your position and acts in stages under the rules you lock.
            Vexlon never holds funds, guarantees no outcome, and does not remove liquidation risk.
          </footer>
        </Providers>
      </body>
    </html>
  );
}
