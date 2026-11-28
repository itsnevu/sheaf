"use client";

import { useState } from "react";
import { useAccount, useWriteContract, useWaitForTransactionReceipt } from "wagmi";
import { parseUnits } from "viem";
import { Gate, Notice } from "@/components/ui";
import { addr, MARKETS, isTestnet } from "@/lib/config";
import { mockCoreAbi, mockUSDCAbi } from "@/lib/abi";

/// Testnet only. The read precompile and CoreWriter are not live yet, so Vexlon runs against a
/// simulated perp core. This page lets you put a position on it to see the rules work.
export default function SimPage() {
  return (
    <>
      <h1>Testnet simulation</h1>
      <Notice level="info">
        The Elysium read precompile and CoreWriter are not live yet. On testnet, Vexlon reads from and sends orders to a simulated core (MockCore).
        Margin here is simulated bookkeeping, not tokens. Prices are moved by the testnet operator. This page does nothing on mainnet.
      </Notice>
      {isTestnet ? (
        <Gate>
          <Sim />
        </Gate>
      ) : (
        <Notice level="thin">The app is pointed at mainnet. The simulator only exists on testnet.</Notice>
      )}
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
    <div className="card" data-dotform>
      <h2>1. Simulated margin</h2>
      <div className="row-actions">
        <input style={{ maxWidth: 160 }} type="number" value={margin} onChange={(e) => setMargin(e.target.value)} />
        <button disabled={busy} onClick={() => writeContract({ address: addr.MockCore!, abi: mockCoreAbi, functionName: "faucetMargin", args: [parseUnits(margin || "0", 6)] })}>Add margin</button>
      </div>
      <h2 style={{ marginTop: 18 }}>2. Open a position on the simulated core</h2>
      <div className="row" style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))" }}>
        <label>Market<select value={asset} onChange={(e) => setAsset(Number(e.target.value))}>{MARKETS.map((m) => <option key={m.id} value={m.id}>{m.symbol}</option>)}</select></label>
        <label>Side<select value={long ? "l" : "s"} onChange={(e) => setLong(e.target.value === "l")}><option value="l">Long</option><option value="s">Short</option></select></label>
        <label>Size<input type="number" step="0.01" value={sz} onChange={(e) => setSz(e.target.value)} /></label>
      </div>
      <div className="row-actions">
        <button disabled={busy || delta === 0n} onClick={() => writeContract({ address: addr.MockCore!, abi: mockCoreAbi, functionName: "openPosition", args: [asset, delta] })}>Open position</button>
      </div>
      <h2 style={{ marginTop: 18 }}>3. Test USDC for the fee balance</h2>
      <div className="row-actions">
        <button disabled={busy || !address} onClick={() => writeContract({ address: addr.USDC!, abi: mockUSDCAbi, functionName: "mint", args: [address!, 20_000_000n] })}>Get 20 test USDC</button>
      </div>
      <p className="hint">Works only when the deploy used test USDC. Then continue on the Rules page.</p>
      {hash ? <p className="hint mono">tx {hash}</p> : null}
      {error ? <p className="hint">{error.message.split("\n")[0]}</p> : null}
    </div>
  );
}
