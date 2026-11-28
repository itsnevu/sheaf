"use client";

import { useState } from "react";
import { useAccount, useWriteContract, useWaitForTransactionReceipt } from "wagmi";
import { parseUnits } from "viem";
import { Gate } from "@/components/ui";
import { addr, MARKETS } from "@/lib/config";
import { mockCoreAbi, mockUSDCAbi } from "@/lib/abi";

/// Testnet only. The read precompile and CoreWriter are not live yet, so Vexlon runs against a
/// simulated perp core. This page lets you put a position on it to see the rules work.
export default function SimPage() {
  return (
    <>
      <h1>Simulasi testnet</h1>
      <div className="alert info">
        Read precompile dan CoreWriter Elysium belum live. Di testnet, Vexlon membaca dan mengirim order ke core simulasi (MockCore).
        Margin di sini hanya pembukuan simulasi, bukan token. Harga digerakkan oleh operator testnet.
      </div>
      <Gate>
        <Sim />
      </Gate>
    </>
  );
}

function Sim() {
  const { address } = useAccount();
  const [margin, setMargin] = useState("10000");
  const [asset, setAsset] = useState(0);
  const [sz, setSz] = useState("1");
  const [long, setLong] = useState(true);
  const { writeContract, data: hash, isPending, error } = useWriteContract();
  const { isLoading } = useWaitForTransactionReceipt({ hash });
  const busy = isPending || isLoading;
  const delta = parseUnits(sz || "0", 8) * (long ? 1n : -1n);

  return (
    <div className="card">
      <h2>1. Margin simulasi</h2>
      <div className="actions">
        <input style={{ maxWidth: 160 }} type="number" value={margin} onChange={(e) => setMargin(e.target.value)} />
        <button disabled={busy} onClick={() => writeContract({ address: addr.MockCore!, abi: mockCoreAbi, functionName: "faucetMargin", args: [parseUnits(margin || "0", 6)] })}>Tambah margin</button>
      </div>
      <h2 style={{ marginTop: 18 }}>2. Buka posisi di core simulasi</h2>
      <div className="row" style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))" }}>
        <label>Market<select value={asset} onChange={(e) => setAsset(Number(e.target.value))}>{MARKETS.map((m) => <option key={m.id} value={m.id}>{m.symbol}</option>)}</select></label>
        <label>Arah<select value={long ? "l" : "s"} onChange={(e) => setLong(e.target.value === "l")}><option value="l">Long</option><option value="s">Short</option></select></label>
        <label>Ukuran<input type="number" step="0.01" value={sz} onChange={(e) => setSz(e.target.value)} /></label>
      </div>
      <div className="actions">
        <button disabled={busy || delta === 0n} onClick={() => writeContract({ address: addr.MockCore!, abi: mockCoreAbi, functionName: "openPosition", args: [asset, delta] })}>Buka posisi</button>
      </div>
      <h2 style={{ marginTop: 18 }}>3. USDC test untuk saldo fee</h2>
      <div className="actions">
        <button disabled={busy || !address} onClick={() => writeContract({ address: addr.USDC!, abi: mockUSDCAbi, functionName: "mint", args: [address!, 20_000_000n] })}>Minta 20 USDC test</button>
      </div>
      <p className="hint">Hanya berfungsi bila deploy memakai USDC test. Lalu lanjut ke halaman Aturan.</p>
      {hash ? <p className="hint mono">tx {hash}</p> : null}
      {error ? <p className="hint" style={{ color: "var(--bad)" }}>{error.message.split("\n")[0]}</p> : null}
    </div>
  );
}
