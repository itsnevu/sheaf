"use client";

import Link from "next/link";
import { Gate, RiskBar, Stat } from "@/components/ui";
import { usePortfolio, useFeeBalance } from "@/lib/hooks";
import { healthLabel } from "@/lib/risk";
import { pct, px, size, usd } from "@/lib/format";

export default function Home() {
  return (
    <>
      <section className="hero">
        <div>
          <h1>The rules are locked, not promised.</h1>
          <p className="lead">Vexlon watches your perp position&apos;s distance to liquidation and acts in stages under the rules you set while your head was cool. Alert, trim, flatten. Nothing more, never all at once.</p>
          <div className="actions">
            <Link href="/rules" className="btn">Set your rules</Link>
            <a href="#risk" className="btn ghost">See your risk</a>
          </div>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.webp" alt="Vexlon" width={440} height={440} />
      </section>
      <div className="promise">
        <div><b>You won't rewrite your own rules in a panic.</b>Loosening a rule waits a 10 minute cooldown. Tightening applies instantly.</div>
        <div><b>Your money never moves.</b>The contracts hold no margin. The agent can only send reduce-only orders and cannot withdraw.</div>
        <div><b>Flatten is always there.</b>Closing works in any state, with no cooldown and no fee balance needed.</div>
      </div>
      <h2 id="risk" style={{ fontSize: 32, marginTop: 8 }}>Your positions</h2>
      <Gate>
        <Overview />
      </Gate>
    </>
  );
}

function Overview() {
  const { rows } = usePortfolio();
  const { balance, fee } = useFeeBalance();
  const open = rows.filter((r) => r.risk && r.risk.szi !== 0n);
  const gross = open.reduce((s, r) => s + r.risk!.notional, 0n);
  const net = open.reduce((s, r) => s + (r.risk!.szi > 0n ? r.risk!.notional : -r.risk!.notional), 0n);
  const worst = open.reduce((m, r) => (r.risk!.riskBps > m ? r.risk!.riskBps : m), 0n);
  const actionsLeft = balance !== undefined && fee ? balance / fee : undefined;

  return (
    <>
      <div className="grid">
        <Stat k="Highest risk" v={pct(worst)} sub={healthLabel(worst)} />
        <Stat k="Gross exposure" v={usd(gross, 0)} />
        <Stat k="Net exposure" v={usd(net, 0)} />
        <Stat k="Fee balance" v={balance !== undefined ? usd(balance) : "-"} sub={actionsLeft !== undefined ? `covers ${actionsLeft} actions` : undefined} />
      </div>
      {actionsLeft === 0n && open.length > 0 ? (
        <div className="alert bad">Fee balance is empty. Keepers stop executing for you. Positions stay intact but are no longer watched. Top up on the Rules page.</div>
      ) : null}
      <div className="card scroll">
        <h2>Positions</h2>
        <table>
          <thead>
            <tr><th>Market</th><th>Size</th><th>Mark</th><th>Liquidation</th><th>Distance to liq.</th><th>Risk</th><th>Rule</th></tr>
          </thead>
          <tbody>
            {rows.map(({ market, risk, state }) => (
              <tr key={market.id}>
                <td><Link href={`/position/${market.id}`}>{market.symbol}</Link></td>
                <td>{risk ? size(risk.szi) : "-"}</td>
                <td>{risk ? px(risk.markPx) : "-"}</td>
                <td>{risk && risk.liqPx ? px(risk.liqPx) : "-"}</td>
                <td>{risk && risk.szi !== 0n ? pct(risk.distanceBps) : "-"}</td>
                <td style={{ minWidth: 120 }}>{risk && risk.szi !== 0n ? <><RiskBar bps={risk.riskBps} /><span className="hint">{healthLabel(risk.riskBps)} ({pct(risk.riskBps)})</span></> : "-"}</td>
                <td>{state?.exists ? <span className={`pill ${state.armed ? "ok" : "warn"}`}>{state.armed ? "Armed" : "Not armed"}</span> : <Link href={`/rules?asset=${market.id}`}>Set up</Link>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="hint">Risk score: 0% at 30% or more distance to liquidation, rising linearly to 100% when price touches the liquidation price.</p>
      </div>
    </>
  );
}
