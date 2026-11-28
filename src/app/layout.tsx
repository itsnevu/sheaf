import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { Providers } from "./providers";
import { Nav } from "@/components/Nav";

export const metadata: Metadata = {
  title: "Vexlon",
  description: "Lapisan risiko non-kustodi untuk posisi perp. Aturannya kekunci, bukan janji.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="id">
      <body>
        <Providers>
          <Nav />
          <main className="wrap">{children}</main>
          <footer className="wrap foot">
            Vexlon adalah lapisan risiko: alat yang mengawasi posisi lo dan bertindak bertahap sesuai aturan yang lo kunci.
            Vexlon tidak memegang dana, tidak menjamin hasil, dan tidak menghapus risiko likuidasi.
          </footer>
        </Providers>
      </body>
    </html>
  );
}
