"use client";

import type { ReactNode } from "react";
import { useAccount } from "wagmi";
import { deployed, appChain } from "@/lib/config";

export function Stat({ k, v, sub }: { k: string; v: ReactNode; sub?: ReactNode }) {
  return (
    <div className="card stat" data-dotform>
      <div className="k">{k}</div>
      <div className="v">{v}</div>
      {sub ? <div className="hint">{sub}</div> : null}
    </div>
  );
}

/// Risk as dot density: sparse when calm, packed when critical. Two colours only.
export function RiskBar({ bps }: { bps: bigint }) {
  const p = Math.min(100, Number(bps) / 100);
  const level = p === 0 ? 1 : p < 30 ? 2 : p < 70 ? 3 : 4;
  return (
    <div className="bar" role="img" aria-label={`risk ${p.toFixed(0)} percent`}>
      <i className={`dots-${level}`} style={{ width: `${Math.max(p, 4)}%` }} />
    </div>
  );
}

export function Notice({ level, children }: { level: "info" | "thin" | "critical"; children: ReactNode }) {
  return (
    <div className={`notice ${level === "info" ? "" : level}`} role={level === "critical" ? "alert" : "status"}>
      {children}
    </div>
  );
}

/// Shown on every page that needs a wallet or a deployment.
export function Gate({ children }: { children: ReactNode }) {
  const { isConnected } = useAccount();
  if (!deployed) {
    return (
      <Notice level="thin">
        Vexlon is not deployed on {appChain.name} yet. MAINNET_STATUS.md lists what it is waiting on.
      </Notice>
    );
  }
  if (!isConnected) return <Notice level="info">Connect a wallet to see your positions.</Notice>;
  return <>{children}</>;
}
