"use client";

import type { ReactNode } from "react";
import { useAccount } from "wagmi";
import { deployed } from "@/lib/config";

export function Stat({ k, v, sub }: { k: string; v: ReactNode; sub?: ReactNode }) {
  return (
    <div className="card stat">
      <div className="k">{k}</div>
      <div className="v">{v}</div>
      {sub ? <div className="hint">{sub}</div> : null}
    </div>
  );
}

export function RiskBar({ bps }: { bps: bigint }) {
  const p = Math.min(100, Number(bps) / 100);
  const color = p === 0 ? "var(--ok)" : p < 30 ? "var(--accent)" : p < 70 ? "var(--warn)" : "var(--bad)";
  return (
    <div className="bar" aria-label={`risiko ${p}%`}>
      <i style={{ width: `${Math.max(p, 2)}%`, background: color }} />
    </div>
  );
}

/// Shown on every page that needs a wallet or a deployment.
export function Gate({ children }: { children: ReactNode }) {
  const { isConnected } = useAccount();
  if (!deployed) {
    return (
      <div className="alert warn">
        Kontrak belum ter-deploy di Elysium Testnet. Jalankan deploy (lihat README), lalu <span className="mono">npm run abi</span>.
      </div>
    );
  }
  if (!isConnected) return <div className="alert info">Hubungkan wallet untuk melihat posisi lo.</div>;
  return <>{children}</>;
}
