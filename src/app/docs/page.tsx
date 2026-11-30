import Link from "next/link";
import { SiteHeader } from "@/components/landing/SiteHeader";
import { SiteFooter } from "@/components/landing/SiteFooter";
import { Parallax } from "@/components/landing/Parallax";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Docs | Vexlon",
  description: "How Vexlon works: the action ladder, locked rules, hedging, permissions, keepers, fees, limits and contracts.",
};

const TOC = [
  ["overview", "Overview"],
  ["how", "How it works"],
  ["ladder", "The action ladder"],
  ["rules", "Rules and rigidity"],
  ["hedge", "Hedging and auto-unhedge"],
  ["risk", "Risk score and portfolio"],
  ["fees", "Fees"],
  ["permissions", "Permission limits"],
  ["keepers", "Keepers"],
  ["limits", "Honest limits"],
  ["contracts", "Contracts"],
  ["status", "Mainnet status"],
  ["integrate", "Integrating"],
  ["faq", "FAQ"],
] as const;

export default function Docs() {
  return (
    <>
      <a className="skip" href="#doc">Skip to content</a>
      <SiteHeader current="docs" />
      <Parallax />

      <div className="wrap docs">
        <nav className="docs-toc" aria-label="On this page">
          <div className="label">On this page</div>
          <ol>
            {TOC.map(([id, label]) => (
              <li key={id}><a href={`#${id}`}>{label}</a></li>
            ))}
          </ol>
        </nav>

        <article id="doc" className="docs-body">
          <h1>Vexlon docs</h1>
          <p className="lead">A non-custodial risk layer for perp positions on Hyperliquid. Vexlon watches each position&apos;s distance to liquidation and responds in stages, under rules you lock in advance. It never holds your funds.</p>

          <section id="overview" data-reveal>
            <h2>Overview</h2>
            <p>Liquidation rarely comes out of nowhere. Price walks toward your liquidation price, and the right move is usually small and early: cut a little, hedge a little, and only close everything if it keeps going. The hard part is doing that calmly, on time, at 3 a.m., without talking yourself out of your own plan.</p>
            <p>Vexlon turns that plan into a rule the chain enforces. You decide the distances at which each action starts and how large and how far apart each step is. You lock the rule. A keeper then triggers one paced step at a time on your own vault, and only when your rule allows it.</p>
            <ul>
              <li><b>You won&apos;t rewrite your own rules in a panic.</b> Tightening applies at once; loosening waits ten minutes.</li>
              <li><b>Your funds stay yours.</b> Your margin sits in your own vault, a HyperCore account only your wallet can withdraw from. Vexlon can only send it IOC orders.</li>
              <li><b>Every action is on-chain.</b> Each one emits the hash of the rule that allowed it.</li>
            </ul>
          </section>

          <section id="how" data-reveal>
            <h2>How it works</h2>
            <ol>
              <li><b>Set a rule</b> per market: the distance thresholds for each rung, a tolerance band, step size, delay, daily limit, total trim cap and slippage bound.</li>
              <li><b>Create your vault</b> and move the margin you want watched into it. HyperEVM contracts can only trade their own HyperCore account, so the vault is where your position lives. Only your wallet can deposit, withdraw or trade by hand.</li>
              <li><b>Fund a small fee balance</b> in USDC and <b>appoint a keeper</b> with the scopes you want.</li>
              <li><b>Arm</b> the rule. From then on, whenever your position is inside a threshold, a keeper may trigger exactly one paced slice. Then it must wait.</li>
            </ol>
            <p>Distance to liquidation is measured as <code>|mark − liquidation| / mark</code>. All triggers use it, because that is what decides liquidation, not profit and loss.</p>
          </section>

          <section id="ladder" data-reveal>
            <h2>The action ladder</h2>
            <p>Four rungs, lightest first. Defaults below; you choose your own, and the order must hold (warn ≥ trim ≥ hedge ≥ flatten).</p>
            <table>
              <thead><tr><th>Rung</th><th>Default distance</th><th>What happens</th></tr></thead>
              <tbody>
                <tr><td>Warn</td><td>20%</td><td>An on-chain alert. No order is sent.</td></tr>
                <tr><td>Trim</td><td>15%</td><td>One reduce-only order for 10% of the position, then a pause.</td></tr>
                <tr><td>Hedge</td><td>10% (off by default)</td><td>A partial opposite position on another market, capped at 70% of the main leg, with its exit installed in the same step.</td></tr>
                <tr><td>Flatten</td><td>5% (off by default)</td><td>Reduce-only slices of 25% of the starting size until the position is gone. A started flatten finishes even if price recovers.</td></tr>
              </tbody>
            </table>
            <p><b>Tolerance band.</b> A rung fires when distance is at or below its threshold and stays active until distance rises above threshold plus band. The band is mandatory (0.25% to 20%) so a position hovering at the line does not flip on and off.</p>
            <p><b>Pacing.</b> Each call executes at most one slice. Slices are at least 10 seconds apart (your delay, up to a day), at most 96 per UTC day for trim and hedge (alerts pace on their own clock and never delay another rung), and trims never exceed the rule&apos;s total notional cap. Flatten and unhedge are exempt from the daily limit so the exit is never blocked.</p>
          </section>

          <section id="rules" data-reveal>
            <h2>Rules and rigidity</h2>
            <table>
              <thead><tr><th>Field</th><th>Range</th></tr></thead>
              <tbody>
                <tr><td>Step per slice</td><td>1% to 50% of the position</td></tr>
                <tr><td>Delay between slices</td><td>10 seconds to 1 day</td></tr>
                <tr><td>Daily step limit</td><td>1 to 96</td></tr>
                <tr><td>Total trim cap</td><td>Up to the market&apos;s notional cap</td></tr>
                <tr><td>Max slippage</td><td>0.01% to 5%, IOC orders</td></tr>
                <tr><td>Minimum slice</td><td>1 USDC notional</td></tr>
              </tbody>
            </table>
            <p><b>Locked (default).</b> Any change that is at least as protective as the current rule applies at once: earlier thresholds, a wider band, bigger steps, shorter delays, a higher cap, turning a rung on. Anything else, including disarming and switching to Loose, is queued for ten minutes. The current rule keeps working while the change waits, and you can cancel it.</p>
            <p><b>Loose.</b> Every change applies at once.</p>
            <p><b>Always available.</b> Your own flatten and your own unhedge work in any state: locked or not, armed or not, zero fee balance, stale data, a disabled market. They never disarm the rule.</p>
          </section>

          <section id="hedge" data-reveal>
            <h2>Hedging and auto-unhedge</h2>
            <p>The hedge rung opens a partial opposite position on a different market you choose, sized in steps up to a ratio of the main leg (at most 70%). It is the only Vexlon order that is not reduce-only.</p>
            <p>Before you arm a hedge rule the app shows the net exposure after the hedge, an estimate of funding per day from Hyperliquid&apos;s current hourly rate, and the margin the full hedge needs. If your free margin cannot carry it, arming is blocked and the contract refuses the hedge with a clear error.</p>
            <p>Every hedge installs its own exit in the same step. A keeper closes the hedge leg when distance is back above the hedge threshold plus band, when you disarm the rule or switch hedging off, when the main leg is closed, or at the deadline you set (1 hour to 7 days). You can close it yourself at any time.</p>
          </section>

          <section id="risk" data-reveal>
            <h2>Risk score and portfolio</h2>
            <p>Each position gets a risk score: 0% at 30% or more distance to liquidation, rising linearly to 100% at the liquidation price. The portfolio score is the notional-weighted average across your open positions.</p>
            <p>Positions are ranked weakest first (highest risk, then largest notional). A portfolio trim acts on the top of that list under that position&apos;s own rule. Closed positions are never ranked.</p>
          </section>

          <section id="fees" data-reveal>
            <h2>Fees</h2>
            <p>0.10 USDC per executed action, paid from a balance you prefund and can withdraw at any time. The fee goes to the keeper that executed the action. Nothing is charged when a check finds nothing to do. Actions you trigger yourself carry no fee. If the balance is empty, keepers stop acting for you and your positions stay exactly as they are.</p>
            <p>There is no token, no pool, no vault and no developer capital in Vexlon.</p>
          </section>

          <section id="permissions" data-reveal>
            <h2>Permission limits</h2>
            <ul>
              <li>Vexlon only ever sends IOC limit orders. There is no withdraw, transfer or approve anywhere in it.</li>
              <li>Every order is reduce-only except the slice that opens a hedge leg.</li>
              <li>Orders land on your own vault. The vault builds every Vexlon order itself as an IOC limit order and accepts it only from the current order backend; no other HyperCore action can come through that lane.</li>
              <li>Only the Slicer contract can reach the order path, and that binding can never change.</li>
              <li>Keepers hold scopes per user (warn, trim, hedge, unhedge, flatten), optionally with an expiry, and you can revoke them at once.</li>
              <li>Vexlon&apos;s shared contracts never hold margin. Your margin sits in your own vault; the only tokens the shared contracts hold are fee balances.</li>
              <li>Admin changes (listing markets, tightening caps, swapping the data or order backend) go through a 48 hour timelock owned by a 2-of-3 Safe. Admin cannot touch your rules, permissions, positions or fees.</li>
            </ul>
          </section>

          <section id="keepers" data-reveal>
            <h2>Keepers</h2>
            <p>A keeper is trusted for one thing: showing up on time. It can trigger slices that your locked rule allows and collect the per-action fee, or do nothing. It cannot act outside your thresholds, skip pacing, exceed caps, act on data older than 3 seconds, or move funds.</p>
            <p><b>If the keeper stops,</b> your positions stay intact and are simply no longer watched. No orders, no fees, the rule stays armed. You can still flatten or unhedge yourself, trigger any rung yourself with no fee, or appoint another keeper. Anyone can run a keeper.</p>
          </section>

          <section id="limits" data-reveal>
            <h2>Honest limits</h2>
            <ul>
              <li><b>No promise of profit.</b> Trimming and hedging cost money, and a trimmed position can still lose.</li>
              <li><b>You can still be liquidated.</b> If price gaps through your thresholds faster than slices can run, Hyperliquid&apos;s liquidation engine can reach you first.</li>
              <li><b>Hedging needs free margin.</b> Without it the hedge is blocked.</li>
              <li><b>Keepers can be late or absent,</b> and fills can land anywhere within your slippage bound.</li>
              <li><b>Liquidation price is computed.</b> Maintenance carries a 10% buffer, but HyperCore&apos;s higher margin tiers for very large positions are not modelled, so for those the estimate can land late.</li>
            </ul>
          </section>

          <section id="contracts" data-reveal>
            <h2>Contracts</h2>
            <table>
              <thead><tr><th>Contract</th><th>Role</th></tr></thead>
              <tbody>
                <tr><td>Slicer</td><td>The slice primitive. One paced slice per call. The only caller of the order path.</td></tr>
                <tr><td>Rules</td><td>Rule validation, hash, arm and disarm, locked or loose rigidity.</td></tr>
                <tr><td>Permission</td><td>Keeper scopes per user, expiry, instant revoke.</td></tr>
                <tr><td>HealthSource</td><td>Permanent read address. Every read on mainnet is live from the current block; data older than 3 seconds is refused.</td></tr>
                <tr><td>OrderSink</td><td>Permanent order address. Only the Slicer may call it.</td></tr>
                <tr><td>RiskScore</td><td>View only: distance, risk, portfolio score, weakest-first ranking.</td></tr>
                <tr><td>FeeEscrow</td><td>Prepaid USDC fees, charged only on executed actions.</td></tr>
                <tr><td>MarketRegistry</td><td>Market whitelist with notional and leverage caps; caps only tighten.</td></tr>
                <tr><td>VexlonTimelock</td><td>48 hour queue for every admin call, owned by a Safe.</td></tr>
              </tbody>
            </table>
            <p>Behind the two permanent addresses sit HyperEVM&apos;s HyperCore read precompiles and CoreWriter, reached through your vault. A backend can only be swapped after a public 48 hour delay, so integrations never need to change addresses.</p>
            <p>Test coverage: 116 tests across unit, scenario and fork tests against HyperEVM mainnet, and 11 invariants run 2,000 times each, including that every active hedge has its exit installed and that your own flatten never reverts. If Vexlon ever swaps its order backend, your vault keeps the old one until you accept the new one; until then you close positions from your vault directly.</p>
          </section>

          <section id="status" data-reveal>
            <h2>Mainnet status</h2>
            <p>Vexlon is deployed on HyperEVM mainnet (chain 999). The Slicer is at <code>0xcE49C44D753F34a4CF8646b67Be11432c44AE773</code> and the VaultFactory at <code>0xA1F8AD3de4F0483592efE98e3187bC52b734dd46</code>; admin is a 2-of-3 Safe behind a 48 hour timelock. The contracts have not been audited.</p>
          </section>

          <section id="integrate" data-reveal>
            <h2>Integrating</h2>
            <p>A protocol uses Vexlon the same way a person does: its contract creates a vault with <code>VaultFactory.create()</code>, holds its position there and makes each call below through <code>vault.exec</code>.</p>
            <ol>
              <li>Call <code>Rules.setRule(asset, rule, rigidity)</code> and <code>Rules.arm(asset)</code> from the vault that holds the position.</li>
              <li>Deposit fees with <code>FeeEscrow.deposit(amount)</code> and grant a keeper with <code>Permission.grant(keeper, scopes, expiry)</code>.</li>
              <li>Read state with <code>RiskScore.positionRisk(account, asset)</code>, <code>RiskScore.portfolio(account)</code> and <code>Slicer.trackOf(account, asset)</code>. Every action emits <code>ActionExecuted</code> with the rule hash.</li>
            </ol>
            <p>Scope bits: warn 1, trim 2, flatten 4, hedge 8, unhedge 16. Units: size and price in 1e8, USD in 1e6, ratios in basis points.</p>
          </section>

          <section id="faq" data-reveal>
            <h2>FAQ</h2>
            <h3>Can Vexlon take my funds?</h3>
            <p>No path in Vexlon moves funds. Your vault accepts only IOC orders from Vexlon, and only your wallet can withdraw from it. The shared contracts only hold your prepaid fee balance, which you can withdraw at any time.</p>
            <h3>What if I want out right now?</h3>
            <p>Use Flatten on the position page. It works in any state, has no cooldown and needs no fee balance.</p>
            <h3>Why can&apos;t I loosen my rule immediately?</h3>
            <p>That is the point of a locked rule: the moment you most want to loosen it is usually the moment you shouldn&apos;t. You can still close the position yourself at any time.</p>
            <h3>Does Vexlon open new positions?</h3>
            <p>Only the hedge leg, only when you enabled hedging, and it always has an exit attached. It never opens positions to trade.</p>
            <h3>What happens if data is stale?</h3>
            <p>On mainnet every read is live HyperCore state from the current block. Automated actions refuse when the data cannot be read or is older than 3 seconds. Your own exits still work.</p>
          </section>
        </article>
      </div>

      <SiteFooter />
    </>
  );
}
