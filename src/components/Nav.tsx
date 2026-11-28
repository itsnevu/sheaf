"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAccount, useConnect, useDisconnect, useSwitchChain } from "wagmi";
import { appChain } from "@/lib/config";
import { short } from "@/lib/format";

const LINKS = [
  ["/dashboard", "Risk"],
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
    <header className="nav app-nav">
      <div className="wrap">
        <Link href="/" className="brand" aria-label="Vexlon home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-mark.webp" alt="" width={34} height={34} />
          <span>Vexlon</span>
        </Link>
        {LINKS.map(([href, label]) => {
          const base = "/" + href.split("/")[1];
          const on = path === href || path.startsWith(base + "/") || path === base;
          return (
            <Link key={href} href={href} className={`link${on ? " on" : ""}`} aria-current={on ? "page" : undefined}>
              {label}
            </Link>
          );
        })}
        {!isConnected ? (
          <button className="outline" onClick={() => connectors[0] && connect({ connector: connectors[0] })}>Connect wallet</button>
        ) : chainId !== appChain.id ? (
          <button className="outline" onClick={() => switchChain({ chainId: appChain.id })}>Switch to {appChain.name}</button>
        ) : (
          <button className="outline mono" onClick={() => disconnect()} aria-label="Disconnect wallet">{short(address)}</button>
        )}
      </div>
    </header>
  );
}
