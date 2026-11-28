"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useAccount, useReadContract, useWriteContract, useWaitForTransactionReceipt } from "wagmi";
import { parseUnits, isAddress, type Address } from "viem";
import { Gate } from "@/components/ui";
import { addr, ACT, MARKETS, symbolOf } from "@/lib/config";
import { rulesAbi, feeEscrowAbi, mockUSDCAbi, permissionAbi, mockCoreAbi } from "@/lib/abi";
import { usePortfolio, useFeeBalance, type RuleT } from "@/lib/hooks";
import { marginWarning } from "@/lib/risk";
import { pct, time, usd } from "@/lib/format";

export default function RulesPage() {
  return (
    <>
      <h1>Rules</h1>
      <p className="lead">Set your thresholds now, while your head is cool. The rules are locked, not promised: tightening applies instantly, loosening waits 10 minutes.</p>
      <Gate>
        <Suspense fallback={<div className="card muted">Loading...</div>}>
          <RuleForm />
        </Suspense>
        <Setup />
      </Gate>
    </>
  );
}

const toPct = (bps: number) => bps / 100;
const toBps = (p: number) => Math.round(p * 100);

function RuleForm() {
  const params = useSearchParams();
  const [asset, setAsset] = useState(Number(params.get("asset") ?? 0));
  const { rows } = usePortfolio();
  const row = rows.find((r) => r.market.id === asset);
  const { data: def } = useReadContract({ address: addr.Rules!, abi: rulesAbi, functionName: "defaultRule", args: [asset] });
  const [f, setF] = useState<RuleT | null>(null);
  const [locked, setLocked] = useState(true);
  const { writeContract, data: hash, isPending, error } = useWriteContract();
  const { isLoading } = useWaitForTransactionReceipt({ hash });

  const st = row?.state;
  useEffect(() => {
    if (st?.exists) {
      setF({ ...st.rule });
      setLocked(st.rigidity === 1);
    } else if (def) setF({ ...(def as RuleT) });
  }, [asset, st?.exists, st?.version, def]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!f) return <div className="card muted">Loading...</div>;
  const set = (k: keyof RuleT, v: number | bigint) => setF({ ...f, [k]: v });
  const on = (bit: number) => (f.actions & bit) !== 0;
  const toggle = (bit: number) => set("actions", f.actions ^ bit);
  const busy = isPending || isLoading;
  const r = row?.risk;
  const warn = r && r.szi !== 0n ? marginWarning(r.freeMargin, r.marginUsed, r.distanceBps, f.trimBps) : null;

  const call = (functionName: string, args: unknown[]) =>
    writeContract({ address: addr.Rules!, abi: rulesAbi, functionName: functionName as never, args: args as never });

  return (
    <form className="card" onSubmit={(e) => e.preventDefault()}>
      <h2>Rule for {symbolOf(asset)}</h2>
      {warn && warn.level !== "ok" ? <div className={`alert ${warn.level === "critical" ? "bad" : "warn"}`}>{warn.text}</div> : null}
      {st?.hasPending ? (
        <div className="alert warn">
          A loosening change is waiting for its cooldown until {time(Number(st.pendingReadyAt))}.
          {st.pendingDisarm ? " It disarms the rule." : ""} The current rule keeps working while it waits.
          <div className="actions">
            <button type="button" disabled={busy} onClick={() => call("applyPending", [asset])}>Apply</button>
            <button type="button" className="ghost" disabled={busy} onClick={() => call("cancelPending", [asset])}>Cancel</button>
          </div>
        </div>
      ) : null}
      <div className="row">
        <label>Market
          <select value={asset} onChange={(e) => { setF(null); setAsset(Number(e.target.value)); }}>
            {MARKETS.map((m) => <option key={m.id} value={m.id}>{m.symbol}</option>)}
          </select>
        </label>
        <label>Rigidity
          <select value={locked ? 1 : 0} onChange={(e) => setLocked(e.target.value === "1")}>
            <option value={1}>Locked (recommended)</option>
            <option value={0}>Loose</option>
          </select>
          <div className="hint">Locked: you won't rewrite your own rules in a panic.</div>
        </label>
      </div>

      <h2 style={{ marginTop: 18 }}>Threshold per action (distance to liquidation price)</h2>
      <div className="row">
        {([[ACT.ALERT, "alertBps", "Alert"], [ACT.TRIM, "trimBps", "Partial trim"], [ACT.FLATTEN, "flattenBps", "Staged flatten"]] as const).map(([bit, key, label]) => (
          <label key={key}>
            <span><input type="checkbox" style={{ width: "auto", marginRight: 6 }} checked={on(bit)} onChange={() => toggle(bit)} />{label} at distance (%)</span>
            <input type="number" step="0.1" min={0.1} max={90} disabled={!on(bit)} value={toPct(f[key])} onChange={(e) => set(key, toBps(Number(e.target.value)))} />
          </label>
        ))}
        <label>Tolerance band (%)
          <input type="number" step="0.05" min={0.25} max={20} value={toPct(f.bandBps)} onChange={(e) => set("bandBps", toBps(Number(e.target.value)))} />
          <div className="hint">An action clears only after distance rises past threshold + band.</div>
        </label>
      </div>

      <h2 style={{ marginTop: 18 }}>Staged execution</h2>
      <div className="row">
        <label>Step per slice (% of position)
          <input type="number" min={1} max={50} value={toPct(f.stepBps)} onChange={(e) => set("stepBps", toBps(Number(e.target.value)))} />
        </label>
        <label>Delay between slices (seconds)
          <input type="number" min={60} max={86400} value={f.delay} onChange={(e) => set("delay", Number(e.target.value))} />
        </label>
        <label>Daily step limit
          <input type="number" min={1} max={96} value={f.dailySteps} onChange={(e) => set("dailySteps", Number(e.target.value))} />
        </label>
        <label>Total trim cap (USDC)
          <input type="number" min={1} value={Number(f.notionalCap) / 1e6} onChange={(e) => set("notionalCap", parseUnits(e.target.value || "0", 6))} />
        </label>
        <label>Max slippage (%)
          <input type="number" step="0.1" min={0.01} max={5} value={toPct(f.maxSlippageBps)} onChange={(e) => set("maxSlippageBps", toBps(Number(e.target.value)))} />
        </label>
        <label>Loosening cooldown
          <input value="10 minutes (fixed)" disabled />
        </label>
      </div>
      <p className="hint">Summary: alert at {on(ACT.ALERT) ? pct(f.alertBps) : "-"}, trim {pct(f.stepBps)} every {f.delay} seconds from {on(ACT.TRIM) ? pct(f.trimBps) : "-"}, flatten from {on(ACT.FLATTEN) ? pct(f.flattenBps) : "-"}. At most {f.dailySteps} steps per day and {usd(f.notionalCap, 0)} total trim.</p>

      <div className="actions">
        <button type="button" disabled={busy} onClick={() => call("setRule", [asset, f, locked ? 1 : 0])}>Save rule</button>
        {st?.exists && !st.armed ? <button type="button" disabled={busy} onClick={() => call("arm", [asset])}>Arm</button> : null}
        {st?.armed ? <button type="button" className="ghost" disabled={busy} onClick={() => call("disarm", [asset])}>Disarm {st.rigidity === 1 ? "(10 minute cooldown)" : ""}</button> : null}
      </div>
      {hash ? <p className="hint mono">tx {hash}{isLoading ? " (waiting for confirmation)" : ""}</p> : null}
      {error ? <p className="hint" style={{ color: "var(--bad)" }}>{error.message.split("\n")[0]}</p> : null}
    </form>
  );
}

function Setup() {
  const { address } = useAccount();
  const { balance, fee, refetch } = useFeeBalance();
  const [amount, setAmount] = useState("5");
  const [keeper, setKeeper] = useState("");
  const { writeContract, data: hash, isPending, error } = useWriteContract();
  const { isLoading } = useWaitForTransactionReceipt({ hash, query: { enabled: Boolean(hash) } });
  const { data: agentOk } = useReadContract({ address: addr.MockCore!, abi: mockCoreAbi, functionName: "agentApproved", args: [address!, addr.OrderSink!], query: { enabled: Boolean(address) } });
  const { data: allowance } = useReadContract({ address: addr.USDC!, abi: mockUSDCAbi, functionName: "allowance", args: [address!, addr.FeeEscrow!], query: { enabled: Boolean(address) } });
  const busy = isPending || isLoading;
  const amt = parseUnits(amount || "0", 6);
  useEffect(() => { if (!isLoading && hash) refetch(); }, [isLoading, hash, refetch]);

  return (
    <div className="card">
      <h2>Permissions and fee balance</h2>
      <p className="muted">Three one-time steps. None of them grants access to your funds.</p>
      <ol>
        <li style={{ marginBottom: 12 }}>
          <b>Approve OrderSink as a trade-only agent</b> on your perp account. The agent can only send orders and cannot withdraw.{" "}
          {agentOk ? <span className="pill ok">Done</span> : (
            <button type="button" disabled={busy} onClick={() => writeContract({ address: addr.MockCore!, abi: mockCoreAbi, functionName: "approveAgent", args: [addr.OrderSink!, true] })}>Approve</button>
          )}
        </li>
        <li style={{ marginBottom: 12 }}>
          <b>Fund the fee balance</b> (USDC). Charged {fee !== undefined ? usd(fee) : "-"} only when an action actually runs, and paid to the keeper that ran it. Current balance {balance !== undefined ? usd(balance) : "-"}.
          <div className="actions">
            <input style={{ maxWidth: 140 }} type="number" min={0.1} value={amount} onChange={(e) => setAmount(e.target.value)} />
            {(allowance as bigint | undefined ?? 0n) < amt ? (
              <button type="button" disabled={busy} onClick={() => writeContract({ address: addr.USDC!, abi: mockUSDCAbi, functionName: "approve", args: [addr.FeeEscrow!, amt] })}>Approve USDC</button>
            ) : (
              <button type="button" disabled={busy || amt === 0n} onClick={() => writeContract({ address: addr.FeeEscrow!, abi: feeEscrowAbi, functionName: "deposit", args: [amt] })}>Deposit</button>
            )}
            <button type="button" className="ghost" disabled={busy || !balance} onClick={() => writeContract({ address: addr.FeeEscrow!, abi: feeEscrowAbi, functionName: "withdraw", args: [balance!] })}>Withdraw all</button>
          </div>
        </li>
        <li>
          <b>Appoint a keeper</b>. A keeper may only trigger alert, trim and flatten under your rules. Revocable at any time, effective immediately.
          <div className="actions">
            <input style={{ maxWidth: 380 }} className="mono" placeholder="0x keeper address" value={keeper} onChange={(e) => setKeeper(e.target.value)} />
            <button type="button" disabled={busy || !isAddress(keeper)} onClick={() => writeContract({ address: addr.Permission!, abi: permissionAbi, functionName: "grant", args: [keeper as Address, 7, 0n] })}>Grant</button>
            <button type="button" className="ghost" disabled={busy || !isAddress(keeper)} onClick={() => writeContract({ address: addr.Permission!, abi: permissionAbi, functionName: "revoke", args: [keeper as Address] })}>Revoke</button>
          </div>
        </li>
      </ol>
      {hash ? <p className="hint mono">tx {hash}</p> : null}
      {error ? <p className="hint" style={{ color: "var(--bad)" }}>{error.message.split("\n")[0]}</p> : null}
    </div>
  );
}
