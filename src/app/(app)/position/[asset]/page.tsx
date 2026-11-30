"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useWaitForTransactionReceipt } from "wagmi";
import { Gate, Notice, RiskBar, Stat } from "@/components/ui";
import { usePortfolio, useVexlonAccount, useVexlonWrite } from "@/lib/hooks";
import { addr, MARKETS, symbolOf, ACT } from "@/lib/config";
import { slicerAbi } from "@/lib/abi";
import { healthLabel, isFresh, marginWarning } from "@/lib/risk";
import { pct, px, size, usd, time } from "@/lib/format";

export default function PositionPage() {
  const { asset } = useParams<{ asset: string }>();
  const id = Number(asset);
  return (
    <>
      <h1>Position {symbolOf(id)}</h1>
      <nav aria-label="Markets" className="row-actions" style={{ marginBottom: 22 }}>
        {MARKETS.map((m) => (
          <Link key={m.id} href={`/position/${m.id}`} className={`tag${m.id === id ? " on" : ""}`} aria-current={m.id === id ? "page" : undefined}>{m.symbol}</Link>
        ))}
      </nav>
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
  if (!r) return <div className="card">Loading...</div>;
  const hedged = t && t.hedgeSzi !== 0n;
  if (r.szi === 0n && !hedged) {
    return <div className="card">No open position on {symbolOf(id)}. {s?.exists ? "The rule stays stored and works once a position exists." : null}</div>;
  }
  const warn = marginWarning(r.freeMargin, r.marginUsed, r.distanceBps, s?.exists ? s.rule.trimBps : 1500);
  const fresh = isFresh(r.updatedAt, Math.floor(Date.now() / 1000));
  const on = (bit: number) => s && (s.rule.actions & bit) !== 0;

  return (
    <>
      {warn.level !== "ok" ? <Notice level={warn.level}>{warn.text}</Notice> : null}
      {!fresh ? <Notice level="thin">Health data is older than 3 seconds. Automated actions refuse until it is fresh.</Notice> : null}
      <div className="grid">
        <Stat k="Health" v={healthLabel(r.riskBps)} sub={<RiskBar bps={r.riskBps} />} />
        <Stat k="To liquidation" v={pct(r.distanceBps)} sub={`liquidation price ${r.liqPx ? px(r.liqPx) : "none"}`} />
        <Stat k="Size" v={size(r.szi)} sub={`${r.szi > 0n ? "long" : r.szi < 0n ? "short" : "closed"} at mark ${px(r.markPx)}`} />
        <Stat k="Free margin" v={usd(r.freeMargin)} sub={`notional ${usd(r.notional, 0)}`} />
      </div>
      {hedged ? (
        <Notice level="info">
          Hedge leg open on {symbolOf(t!.hedgeAsset)}: {size(t!.hedgeSzi)}. Auto-unhedge closes it when distance is back above {pct(t!.unhedgeRecoverBps)}, when you disarm, or by {time(Number(t!.unhedgeDeadline))} at the latest.
        </Notice>
      ) : null}
      <div className="card" data-dotform>
        <h2>Active rule</h2>
        {s?.exists ? (
          <>
            <p className="row-actions">
              <span className={`tag ${s.armed ? "on" : "wait"}`}>{s.armed ? "Armed" : "Not armed"}</span>
              <span className="tag">{s.rigidity === 1 ? "Locked" : "Loose"}</span>
              {s.hasPending ? <span className="tag wait">Change waits until {time(Number(s.pendingReadyAt))}</span> : null}
            </p>
            <table>
              <tbody>
                <tr><th>Warn at</th><td>{on(ACT.ALERT) ? pct(s.rule.alertBps) : "off"}</td></tr>
                <tr><th>Trim at</th><td>{on(ACT.TRIM) ? pct(s.rule.trimBps) : "off"}</td></tr>
                <tr><th>Hedge at</th><td>{on(ACT.HEDGE) ? `${pct(s.rule.hedgeBps)} on ${symbolOf(s.rule.hedgeAsset)}, up to ${pct(s.rule.hedgeRatioBps)}` : "off"}</td></tr>
                <tr><th>Flatten at</th><td>{on(ACT.FLATTEN) ? pct(s.rule.flattenBps) : "off"}</td></tr>
                <tr><th>Tolerance band</th><td>{pct(s.rule.bandBps)}</td></tr>
                <tr><th>Step per slice</th><td>{pct(s.rule.stepBps)} of position</td></tr>
                <tr><th>Delay between slices</th><td>{s.rule.delay} seconds</td></tr>
                <tr><th>Steps today</th><td>{t?.stepsToday ?? 0} of {s.rule.dailySteps}</td></tr>
                <tr><th>Trimmed under this rule</th><td>{usd(t && t.ruleVersion === s.version ? t.cutNotional : 0n, 0)} of {usd(s.rule.notionalCap, 0)}</td></tr>
                <tr><th>Rule hash</th><td className="mono" style={{ wordBreak: "break-all" }}>{s.ruleHash}</td></tr>
              </tbody>
            </table>
          </>
        ) : (
          <p>No rule yet. <Link href={`/rules?asset=${id}`}>Set up a rule</Link></p>
        )}
      </div>
      <ExitCard id={id} isLong={r.szi > 0n} hedged={Boolean(hedged)} />
    </>
  );
}

function ExitCard({ id, isLong, hedged }: { id: number; isLong: boolean; hedged: boolean }) {
  const [step, setStep] = useState(2500);
  const { account: address } = useVexlonAccount();
  const { send: writeContract, data: hash, isPending, error } = useVexlonWrite();
  const { isLoading } = useWaitForTransactionReceipt({ hash });
  const busy = isPending || isLoading;
  return (
    <div className="card" data-dotform>
      <h2>Exit</h2>
      <p>Always available: no cooldown, no fee balance needed, and it never disarms the rule. Orders are reduce-only, so they can only shrink a position.</p>
      <label>Portion to close now
        <select value={step} onChange={(e) => setStep(Number(e.target.value))}>
          <option value={2500}>25%</option>
          <option value={5000}>50%</option>
          <option value={10000}>100%</option>
        </select>
      </label>
      <div className="row-actions" style={{ marginTop: 16 }}>
        <button disabled={busy} onClick={() => writeContract({ address: addr.Slicer!, abi: slicerAbi, functionName: "flatten", args: [id, step, 0n, isLong] })}>
          {busy ? "Sending..." : "Flatten"}
        </button>
        {hedged ? (
          <button className="outline" disabled={busy} onClick={() => writeContract({ address: addr.Slicer!, abi: slicerAbi, functionName: "unhedge", args: [address!, id] })}>
            Close hedge leg
          </button>
        ) : null}
      </div>
      {hash ? <p className="hint mono">tx {hash}</p> : null}
      {error ? <p className="hint">{error.message.split("\n")[0]}</p> : null}
    </div>
  );
}
