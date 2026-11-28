"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useWriteContract, useWaitForTransactionReceipt } from "wagmi";
import { Gate, RiskBar, Stat } from "@/components/ui";
import { usePortfolio } from "@/lib/hooks";
import { addr, MARKETS, symbolOf } from "@/lib/config";
import { slicerAbi } from "@/lib/abi";
import { healthLabel, isFresh, marginWarning } from "@/lib/risk";
import { pct, px, size, usd, time } from "@/lib/format";

export default function PositionPage() {
  const { asset } = useParams<{ asset: string }>();
  const id = Number(asset);
  return (
    <>
      <h1>Position {symbolOf(id)}</h1>
      <p className="lead">
        {MARKETS.map((m) => (
          <Link key={m.id} href={`/position/${m.id}`} style={{ marginRight: 14, color: m.id === id ? "var(--ink)" : "var(--muted)" }}>{m.symbol}</Link>
        ))}
      </p>
      <Gate>
        <Detail id={id} />
      </Gate>
    </>
  );
}

function Detail({ id }: { id: number }) {
  const { rows } = usePortfolio();
  const row = rows.find((r) => r.market.id === id);
  const r = row?.risk;
  const s = row?.state;
  const t = row?.track;
  if (!r) return <div className="card muted">Loading...</div>;
  if (r.szi === 0n) {
    return <div className="card">No open position on {symbolOf(id)}. {s?.exists ? "The rule stays stored and will work once a position exists." : null}</div>;
  }
  const warn = marginWarning(r.freeMargin, r.marginUsed, r.distanceBps, s?.exists ? s.rule.trimBps : 1500);
  const fresh = isFresh(r.updatedAt, Math.floor(Date.now() / 1000));
  const rigidity = s?.rigidity === 1 ? "Locked" : "Loose";

  return (
    <>
      {warn.level !== "ok" ? <div className={`alert ${warn.level === "critical" ? "bad" : "warn"}`}>{warn.text}</div> : null}
      {!fresh ? <div className="alert warn">Health data is older than 3 seconds. Automated execution refuses until data is fresh.</div> : null}
      <div className="grid">
        <Stat k="Health" v={healthLabel(r.riskBps)} sub={<RiskBar bps={r.riskBps} />} />
        <Stat k="Distance to liquidation" v={pct(r.distanceBps)} sub={`liquidation price ${r.liqPx ? px(r.liqPx) : "none"}`} />
        <Stat k="Size" v={size(r.szi)} sub={`${r.szi > 0n ? "long" : "short"} at mark ${px(r.markPx)}`} />
        <Stat k="Free margin" v={usd(r.freeMargin)} sub={`notional ${usd(r.notional, 0)}`} />
      </div>
      <div className="card">
        <h2>Active rule</h2>
        {s?.exists ? (
          <>
            <p>
              <span className={`pill ${s.armed ? "ok" : "warn"}`}>{s.armed ? "Armed" : "Not armed"}</span>{" "}
              <span className="pill">{rigidity}</span>{" "}
              {s.hasPending ? <span className="pill warn">Change waiting for cooldown until {time(Number(s.pendingReadyAt))}</span> : null}
            </p>
            <table>
              <tbody>
                <tr><th>Alert at distance</th><td>{s.rule.actions & 1 ? pct(s.rule.alertBps) : "mati"}</td></tr>
                <tr><th>Trim at distance</th><td>{s.rule.actions & 2 ? pct(s.rule.trimBps) : "mati"}</td></tr>
                <tr><th>Flatten at distance</th><td>{s.rule.actions & 4 ? pct(s.rule.flattenBps) : "mati"}</td></tr>
                <tr><th>Tolerance band</th><td>{pct(s.rule.bandBps)}</td></tr>
                <tr><th>Step per slice</th><td>{pct(s.rule.stepBps)} of position</td></tr>
                <tr><th>Delay between slices</th><td>{s.rule.delay} seconds</td></tr>
                <tr><th>Steps today</th><td>{t?.stepsToday ?? 0} of {s.rule.dailySteps}</td></tr>
                <tr><th>Notional trimmed</th><td>{usd(t?.cutNotional ?? 0n, 0)} of {usd(s.rule.notionalCap, 0)}</td></tr>
                <tr><th>Rule hash</th><td className="mono" style={{ wordBreak: "break-all" }}>{s.ruleHash}</td></tr>
              </tbody>
            </table>
          </>
        ) : (
          <p>No rule yet. <Link href={`/rules?asset=${id}`}>Set up a rule</Link></p>
        )}
      </div>
      <FlattenCard id={id} isLong={r.szi > 0n} />
    </>
  );
}

function FlattenCard({ id, isLong }: { id: number; isLong: boolean }) {
  const [step, setStep] = useState(2500);
  const { writeContract, data: hash, isPending, error } = useWriteContract();
  const { isLoading } = useWaitForTransactionReceipt({ hash });
  return (
    <div className="card">
      <h2>Flatten</h2>
      <p className="muted">Always available: no cooldown, no fee balance needed, and it never disarms the rule. Orders are reduce-only, so they can only shrink the position.</p>
      <label>Portion to close now
        <select value={step} onChange={(e) => setStep(Number(e.target.value))}>
          <option value={2500}>25%</option>
          <option value={5000}>50%</option>
          <option value={10000}>100%</option>
        </select>
      </label>
      <div className="actions">
        <button className="danger" disabled={isPending || isLoading} onClick={() => writeContract({ address: addr.Slicer!, abi: slicerAbi, functionName: "flatten", args: [id, step, 0n, isLong] })}>
          {isPending || isLoading ? "Sending..." : "Flatten"}
        </button>
      </div>
      {hash ? <p className="hint mono">tx {hash}</p> : null}
      {error ? <p className="hint" style={{ color: "var(--bad)" }}>{error.message.split("\n")[0]}</p> : null}
    </div>
  );
}
