"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAccount, useConnect, useDisconnect, useSwitchChain } from "wagmi";
import { elysiumTestnet } from "@/lib/config";
import { short } from "@/lib/format";

const LINKS = [
  ["/", "Risk score"],
  ["/position/0", "Position"],
  ["/rules", "Rules"],
  ["/history", "History"],
  ["/sim", "Testnet sim"],
] as const;

export function Nav() {
  const path = usePathname();
  const { address, chainId, isConnected } = useAccount();
  const { connect, connectors } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain } = useSwitchChain();
  return (
    <header className="nav">
      <div className="wrap">
        <Link href="/" className="brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-mark.webp" alt="" />
          <span>VEXLON</span>
        </Link>
        <nav className="links">
          {LINKS.map(([href, label]) => (
            <Link key={href} href={href} className={path === href || (href !== "/" && path.startsWith(href.split("/").slice(0, 2).join("/"))) ? "on" : ""}>
              {label}
            </Link>
          ))}
        </nav>
        {!isConnected ? (
          <button onClick={() => connectors[0] && connect({ connector: connectors[0] })}>Connect wallet</button>
        ) : chainId !== elysiumTestnet.id ? (
          <button onClick={() => switchChain({ chainId: elysiumTestnet.id })}>Switch to Elysium Testnet</button>
        ) : (
          <button className="ghost mono" onClick={() => disconnect()}>{short(address)}</button>
        )}
      </div>
    </header>
  );
}
