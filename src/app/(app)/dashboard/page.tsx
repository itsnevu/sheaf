"use client";

import Link from "next/link";
import { Gate, Notice, RiskBar, Stat } from "@/components/ui";
import { usePortfolio, useFeeBalance, useRanking } from "@/lib/hooks";
import { symbolOf } from "@/lib/config";
import { healthLabel } from "@/lib/risk";
import { pct, px, size, usd } from "@/lib/format";

export default function Dashboard() {
  return (
    <>
      <h1>Risk</h1>
      <p className="lead">One combined score across your positions, weakest first. Portfolio trims hit the top of this list.</p>
      <Gate>
        <Overview />
      </Gate>
    </>
  );
}

function Overview() {
  const { rows } = usePortfolio();
  const { score, net, gross, open, ranked } = useRanking();
  const { balance, fee } = useFeeBalance();
  const actionsLeft = balance !== undefined && fee ? balance / fee : undefined;
  const stateOf = (asset: number) => rows.find((r) => r.market.id === asset)?.state;

  return (
    <>
      <div className="grid">
        <Stat k="Portfolio risk" v={score !== undefined ? pct(score) : "-"} sub={score !== undefined ? healthLabel(score) : undefined} />
        <Stat k="Gross exposure" v={gross !== undefined ? usd(gross, 0) : "-"} sub={open !== undefined ? `${open} open positions` : undefined} />
        <Stat k="Net exposure" v={net !== undefined ? usd(net, 0) : "-"} />
        <Stat k="Fee balance" v={balance !== undefined ? usd(balance) : "-"} sub={actionsLeft !== undefined ? `covers ${actionsLeft} actions` : undefined} />
      </div>
      {actionsLeft === 0n && ranked.length > 0 ? (
        <Notice level="critical">Fee balance is empty. Keepers stop acting for you. Positions stay intact but are no longer watched. Top up on the Rules page.</Notice>
      ) : null}
      <div className="card scroll" data-dotform>
        <h2>Weakest first</h2>
        {ranked.length === 0 ? (
          <p>No open positions under a Vexlon rule. <Link href="/rules">Set up a rule</Link>.</p>
        ) : (
          <table>
            <thead>
              <tr><th>#</th><th>Market</th><th>Size</th><th>Mark</th><th>Liquidation</th><th>Distance</th><th>Risk</th><th>Rule</th></tr>
            </thead>
            <tbody>
              {ranked.map((r, i) => {
                const st = stateOf(Number(r.asset));
                return (
                  <tr key={r.asset}>
                    <td>{i + 1}</td>
                    <td><Link href={`/position/${r.asset}`}>{symbolOf(Number(r.asset))}</Link></td>
                    <td>{size(r.szi)}</td>
                    <td>{px(r.markPx)}</td>
                    <td>{r.liqPx ? px(r.liqPx) : "-"}</td>
                    <td>{pct(r.distanceBps)}</td>
                    <td style={{ minWidth: 130 }}><RiskBar bps={r.riskBps} /><span className="hint">{healthLabel(r.riskBps)} ({pct(r.riskBps)})</span></td>
                    <td>{st?.exists ? <span className={`tag ${st.armed ? "on" : "wait"}`}>{st.armed ? "Armed" : "Not armed"}</span> : "-"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <p className="hint">Risk is 0% at 30% or more distance to liquidation and rises linearly to 100% at the liquidation price. The score weights each position by its notional.</p>
      </div>
    </>
  );
}
