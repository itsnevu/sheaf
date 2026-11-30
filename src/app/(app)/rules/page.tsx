"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useReadContract, useWaitForTransactionReceipt } from "wagmi";
import { erc20Abi, parseUnits, isAddress, type Address } from "viem";
import { Gate, Notice } from "@/components/ui";
import { addr, ACT, MARKETS, symbolOf } from "@/lib/config";
import { rulesAbi, feeEscrowAbi, permissionAbi, marketRegistryAbi, vaultFactoryAbi, vexlonVaultAbi, orderSinkAbi } from "@/lib/abi";
import { usePortfolio, useFeeBalance, useDefaultRule, useFunding, useVexlonAccount, useVexlonWrite, type RuleT } from "@/lib/hooks";
import { marginWarning } from "@/lib/risk";
import { hedgePreview } from "@/lib/hedge";
import { pct, short, time, usd } from "@/lib/format";

export default function RulesPage() {
  return (
    <>
      <h1>Rules</h1>
      <p className="lead">Set your thresholds while your head is cool. The rules are locked, not promised: tightening applies at once, loosening waits 10 minutes.</p>
      <Gate>
        <Suspense fallback={<div className="card">Loading...</div>}>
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
  const { data: def } = useDefaultRule(asset);
  const funding = useFunding();
  const [f, setF] = useState<RuleT | null>(null);
  const [locked, setLocked] = useState(true);
  const { send: writeContract, data: hash, isPending, error } = useVexlonWrite();
  const { isLoading } = useWaitForTransactionReceipt({ hash });
  const st = row?.state;
  const { data: hedgeMarket } = useReadContract({
    address: addr.MarketRegistry!, abi: marketRegistryAbi, functionName: "market", args: [f?.hedgeAsset ?? 0],
    query: { enabled: Boolean(f && f.actions & ACT.HEDGE) },
  });

  useEffect(() => {
    if (st?.exists) {
      setF({ ...st.rule });
      setLocked(st.rigidity === 1);
    } else if (def) setF({ ...(def as RuleT) });
  }, [asset, st?.exists, st?.version, def]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!f) return <div className="card">Loading...</div>;
  const set = (k: keyof RuleT, v: number | bigint) => setF({ ...f, [k]: v });
  const on = (bit: number) => (f.actions & bit) !== 0;
  const toggle = (bit: number) => {
    const next = f.actions ^ bit;
    if (bit === ACT.HEDGE) {
      const hedgeOn = (next & ACT.HEDGE) !== 0;
      const other = MARKETS.find((m) => m.id !== asset)!.id;
      setF({ ...f, actions: next, hedgeAsset: hedgeOn ? other : 0, hedgeRatioBps: hedgeOn ? 5000 : 0, unhedgeAfter: hedgeOn ? 14400 : 0 });
    } else set("actions", next);
  };
  const busy = isPending || isLoading;
  const r = row?.risk;
  const warn = r && r.szi !== 0n ? marginWarning(r.freeMargin, r.marginUsed, r.distanceBps, f.trimBps) : null;
  const preview = r && on(ACT.HEDGE)
    ? hedgePreview({
        szi: r.szi, notional: r.notional, freeMargin: r.freeMargin, ratioBps: f.hedgeRatioBps,
        hedgeMaxLeverage: Number((hedgeMarket as { maxLeverage?: number } | undefined)?.maxLeverage ?? 0),
        fundingHourly: funding.data?.[f.hedgeAsset]?.fundingHourly,
      })
    : null;
  const armBlocked = Boolean(preview && !preview.marginOk);

  const call = (functionName: string, args: unknown[]) =>
    writeContract({ address: addr.Rules!, abi: rulesAbi, functionName: functionName as never, args: args as never });

  return (
    <form className="card" data-dotform onSubmit={(e) => e.preventDefault()}>
      <h2>Rule for {symbolOf(asset)}</h2>
      {warn && warn.level !== "ok" ? <Notice level={warn.level}>{warn.text}</Notice> : null}
      {st?.hasPending ? (
        <Notice level="thin">
          A loosening change waits for its cooldown until {time(Number(st.pendingReadyAt))}.
          {st.pendingDisarm ? " It disarms the rule." : ""} The current rule keeps working meanwhile.
          <div className="row-actions" style={{ marginTop: 10 }}>
            <button type="button" disabled={busy} onClick={() => call("applyPending", [asset])}>Apply</button>
            <button type="button" className="outline" disabled={busy} onClick={() => call("cancelPending", [asset])}>Cancel</button>
          </div>
        </Notice>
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
          <div className="hint">Locked: you won&apos;t rewrite your own rules in a panic.</div>
        </label>
      </div>

      <h2 style={{ marginTop: 22 }}>Thresholds (distance to liquidation)</h2>
      <div className="row">
        {([[ACT.ALERT, "alertBps", "Warn"], [ACT.TRIM, "trimBps", "Trim"], [ACT.HEDGE, "hedgeBps", "Hedge"], [ACT.FLATTEN, "flattenBps", "Flatten"]] as const).map(([bit, key, label]) => (
          <label key={key}>
            <span><input type="checkbox" checked={on(bit)} onChange={() => toggle(bit)} />{label} at (%)</span>
            <input type="number" step="0.1" min={0.1} max={90} disabled={!on(bit)} value={toPct(f[key])} onChange={(e) => set(key, toBps(Number(e.target.value)))} />
          </label>
        ))}
        <label>Tolerance band (%)
          <input type="number" step="0.05" min={0.25} max={20} value={toPct(f.bandBps)} onChange={(e) => set("bandBps", toBps(Number(e.target.value)))} />
          <div className="hint">An action clears only once distance rises past threshold plus band.</div>
        </label>
      </div>

      {on(ACT.HEDGE) ? (
        <>
          <h2 style={{ marginTop: 22 }}>Hedge leg</h2>
          <div className="row">
            <label>Hedge market
              <select value={f.hedgeAsset} onChange={(e) => set("hedgeAsset", Number(e.target.value))}>
                {MARKETS.filter((m) => m.id !== asset).map((m) => <option key={m.id} value={m.id}>{m.symbol}</option>)}
              </select>
            </label>
            <label>Max hedge ratio (%)
              <input type="number" min={1} max={70} value={toPct(f.hedgeRatioBps)} onChange={(e) => set("hedgeRatioBps", Math.min(7000, toBps(Number(e.target.value))))} />
              <div className="hint">Capped at 70% of the main leg.</div>
            </label>
            <label>Auto-unhedge at the latest after (hours)
              <input type="number" min={1} max={168} value={f.unhedgeAfter / 3600} onChange={(e) => set("unhedgeAfter", Math.round(Number(e.target.value) * 3600))} />
            </label>
          </div>
          {preview ? (
            <div className="readout" style={{ marginBottom: 12 }}>
              <div><div className="k">Net exposure after hedge</div><div className="v">{usd(preview.netAfter, 0)}</div></div>
              <div><div className="k">Funding per day</div><div className="v">{preview.fundingPerDay === null ? "-" : usd(preview.fundingPerDay)}</div></div>
              <div><div className="k">Margin for full hedge</div><div className="v">{usd(preview.marginNeeded, 0)}</div></div>
            </div>
          ) : <p className="hint">Open a position on {symbolOf(asset)} to see the hedge preview.</p>}
          {preview?.fundingPerDay !== null && preview ? (
            <p className="hint">{preview.fundingPerDay > 0n ? "Positive: the hedge leg pays funding." : "Negative or zero: the hedge leg receives funding."} From Hyperliquid&apos;s current hourly rate, times 24. Rates change every hour.</p>
          ) : null}
          {armBlocked ? (
            <Notice level="critical">Not enough free margin for this hedge: it needs {usd(preview!.marginNeeded, 0)} and you have {usd(preview!.freeMargin, 0)}. Lower the hedge ratio or add margin. Arming is blocked until it fits.</Notice>
          ) : null}
        </>
      ) : null}

      <h2 style={{ marginTop: 22 }}>Staged execution</h2>
      <div className="row">
        <label>Step per slice (% of position)
          <input type="number" min={1} max={50} value={toPct(f.stepBps)} onChange={(e) => set("stepBps", toBps(Number(e.target.value)))} />
        </label>
        <label>Delay between slices (seconds)
          <input type="number" min={10} max={86400} value={f.delay} onChange={(e) => set("delay", Number(e.target.value))} />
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

      <div className="row-actions" style={{ marginTop: 18 }}>
        <button type="button" disabled={busy} onClick={() => call("setRule", [asset, f, locked ? 1 : 0])}>Save rule</button>
        {st?.exists && !st.armed ? <button type="button" disabled={busy || armBlocked} onClick={() => call("arm", [asset])}>Arm</button> : null}
        {st?.armed ? <button type="button" className="outline" disabled={busy} onClick={() => call("disarm", [asset])}>Disarm {st.rigidity === 1 ? "(10 minute cooldown)" : ""}</button> : null}
      </div>
      {hash ? <p className="hint mono">tx {hash}{isLoading ? " (waiting for confirmation)" : ""}</p> : null}
      {error ? <p className="hint">{error.message.split("\n")[0]}</p> : null}
    </form>
  );
}

function Setup() {
  const { account, vault, needsVault, refetch: refetchVault } = useVexlonAccount();
  const { balance, fee, refetch } = useFeeBalance();
  const [amount, setAmount] = useState("5");
  const [keeper, setKeeper] = useState("");
  const { send, direct, data: hash, isPending, error } = useVexlonWrite();
  const { isLoading } = useWaitForTransactionReceipt({ hash, query: { enabled: Boolean(hash) } });
  const { data: allowance } = useReadContract({ address: addr.USDC!, abi: erc20Abi, functionName: "allowance", args: [account!, addr.FeeEscrow!], query: { enabled: Boolean(account) } });
  const { data: vaultUsdc } = useReadContract({ address: addr.USDC!, abi: erc20Abi, functionName: "balanceOf", args: [vault!], query: { enabled: Boolean(vault) } });
  const { data: trusted } = useReadContract({ address: vault!, abi: vexlonVaultAbi, functionName: "orderBackend", query: { enabled: Boolean(vault) } });
  const { data: current } = useReadContract({ address: addr.OrderSink!, abi: orderSinkAbi, functionName: "backend", query: { enabled: Boolean(vault && addr.OrderSink) } });
  const backendChanged = Boolean(trusted && current && trusted !== current);
  const busy = isPending || isLoading;
  const amt = parseUnits(amount || "0", 6);
  const needsUsdcInVault = ((vaultUsdc as bigint | undefined) ?? 0n) < amt;
  useEffect(() => { if (!isLoading && hash) { refetch(); refetchVault(); } }, [isLoading, hash, refetch, refetchVault]);

  return (
    <div className="card" data-dotform>
      <h2>Permissions and fee balance</h2>
      <p>Three one-time steps. None of them gives anyone access to your funds.</p>
      {backendChanged ? (
        <Notice level="critical">
          Vexlon&apos;s order backend changed to <span className="mono">{short(current as string)}</span>. Your vault still trusts the old one, so automated actions and the in-app flatten stop until you accept. Read the change first; you can always close positions from your vault directly.{" "}
          <button type="button" disabled={busy} onClick={() => direct({ address: vault!, abi: vexlonVaultAbi, functionName: "acceptBackend" })}>Accept new backend</button>
        </Notice>
      ) : null}
      <ol>
        <li>
          <>
              <b>Create your vault</b>, your own HyperCore trading account on HyperEVM. Only your wallet can deposit, withdraw or trade by hand; Vexlon can only send it IOC orders under your rules.{" "}
              {vault ? <span className="tag on mono">{short(vault)}</span> : needsVault ? (
                <button type="button" disabled={busy} onClick={() => direct({ address: addr.VaultFactory!, abi: vaultFactoryAbi, functionName: "create" })}>Create vault</button>
              ) : null}
              {vault ? <p className="hint">Move the margin you want watched to this address on HyperCore. Positions opened from the vault are the ones Vexlon reads.</p> : null}
          </>
        </li>
        <li>
          <b>Fund the fee balance</b> (USDC). {fee !== undefined ? usd(fee) : "-"} is charged only when an action actually runs, and paid to the keeper that ran it. Current balance {balance !== undefined ? usd(balance) : "-"}.
          <div className="row-actions" style={{ marginTop: 10 }}>
            <input style={{ maxWidth: 140 }} type="number" min={0.1} value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount in USDC" />
            {needsUsdcInVault ? (
              <button type="button" disabled={busy || !vault || amt === 0n} onClick={() => direct({ address: addr.USDC!, abi: erc20Abi, functionName: "transfer", args: [vault!, amt] })}>Move USDC to vault</button>
            ) : ((allowance as bigint | undefined) ?? 0n) < amt ? (
              <button type="button" disabled={busy || !account} onClick={() => send({ address: addr.USDC!, abi: erc20Abi, functionName: "approve", args: [addr.FeeEscrow!, amt] })}>Approve USDC</button>
            ) : (
              <button type="button" disabled={busy || amt === 0n} onClick={() => send({ address: addr.FeeEscrow!, abi: feeEscrowAbi, functionName: "deposit", args: [amt] })}>Deposit</button>
            )}
            <button type="button" className="outline" disabled={busy || !balance} onClick={() => send({ address: addr.FeeEscrow!, abi: feeEscrowAbi, functionName: "withdraw", args: [balance!] })}>Withdraw all</button>
          </div>
          <p className="hint">Withdrawn fees return to your vault.</p>
        </li>
        <li>
          <b>Appoint a keeper</b>. It may trigger warn, trim, hedge, unhedge and flatten under your rules only. Revocable at any time, effective at once.
          <div className="row-actions" style={{ marginTop: 10 }}>
            <input style={{ maxWidth: 380 }} className="mono" placeholder="0x keeper address" aria-label="Keeper address" value={keeper} onChange={(e) => setKeeper(e.target.value)} />
            <button type="button" disabled={busy || !isAddress(keeper)} onClick={() => send({ address: addr.Permission!, abi: permissionAbi, functionName: "grant", args: [keeper as Address, 31, 0n] })}>Grant</button>
            <button type="button" className="outline" disabled={busy || !isAddress(keeper)} onClick={() => send({ address: addr.Permission!, abi: permissionAbi, functionName: "revoke", args: [keeper as Address] })}>Revoke</button>
          </div>
        </li>
      </ol>
      {hash ? <p className="hint mono">tx {hash}</p> : null}
      {error ? <p className="hint">{error.message.split("\n")[0]}</p> : null}
    </div>
  );
}
