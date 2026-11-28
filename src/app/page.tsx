import Link from "next/link";
import { GlyphField } from "@/components/landing/GlyphField";
import { Parallax } from "@/components/landing/Parallax";
import { Demo } from "@/components/landing/Demo";
import { Ladder } from "@/components/landing/Ladder";
import { Plate } from "@/components/landing/Plate";

const DOCS = "/docs";

export default function Landing() {
  return (
    <>
      <GlyphField />
      <Parallax />
      <a className="skip" href="#main">Skip to content</a>
      <header className="nav layer top-nav">
        <div className="wrap">
          <Link href="/" className="brand" aria-label="Vexlon home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-mark.webp" alt="" width={34} height={34} />
            <span>Vexlon</span>
          </Link>
          <Link className="link" href={DOCS}>Docs</Link>
          <Link className="pill outline" href="/dashboard">Open app</Link>
        </div>
      </header>

      <main id="main" className="layer">
        <section className="hero-band">
          <div className="wrap hero">
            <div className="hero-copy" data-calm data-parallax="0.08">
              <h1>Reduce risk<br />without closing.</h1>
              <p className="lead">Vexlon trims and hedges your Hyperliquid perps before the bot gets there. Your funds never leave your account.</p>
              <div className="row-actions">
                <Link className="pill" href="/dashboard">Connect wallet</Link>
                <Link className="pill outline" href={DOCS}>Read the docs</Link>
              </div>
            </div>
            <div className="hero-mark" data-calm>
              <div className="hero-mark-in" data-parallax="-0.14">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/logo.webp" alt="Vexlon mark: a laurelled classical bust" width={720} height={720} fetchPriority="high" />
              </div>
            </div>
          </div>
        </section>

        <section className="section wrap" aria-labelledby="demo-h">
          <h2 id="demo-h" className="sr-only">Live demo</h2>
          <Demo />
        </section>

        <section className="section wrap" aria-labelledby="steps-h">
          <h2 id="steps-h" data-calm data-parallax="0.06">Three steps.</h2>
          <div className="steps3" data-calm>
            <Plate img="/engravings/column.svg" alt="A fluted column on a stepped base">
              <div className="step-n">1</div>
              <h3>Set rules</h3>
              <p>Pick the distance to liquidation where each action starts, and how big and how far apart each slice is.</p>
            </Plate>
            <Plate img="/engravings/arch.svg" alt="A stone arch held by its keystone">
              <div className="step-n">2</div>
              <h3>Arm</h3>
              <p>Lock it. Tightening applies at once; loosening waits ten minutes, so you won&apos;t rewrite your own rules in a panic.</p>
            </Plate>
            <Plate img="/engravings/scales.svg" alt="A balance scale weighing coins against a contract">
              <div className="step-n">3</div>
              <h3>It acts</h3>
              <p>A keeper triggers one paced slice at a time on your own account, only when your rule says so.</p>
            </Plate>
          </div>
        </section>

        <section className="section wrap" aria-labelledby="ladder-h">
          <div className="split">
            <div>
              <h2 id="ladder-h" data-calm data-parallax="0.06">The action ladder.</h2>
              <p className="lead" data-calm>Four rungs, lightest first. Each one only fires at its own distance and clears again past a tolerance band.</p>
              <div data-calm><Ladder /></div>
            </div>
            <Plate img="/engravings/stair.svg" alt="Four stone steps rising to a plinth" wide />
          </div>
        </section>

        <section className="section wrap" aria-labelledby="true-h">
          <h2 id="true-h" data-calm data-parallax="0.06">What stays true.</h2>
          <div className="gallery" data-calm>
            <Plate img="/engravings/shield.svg" alt="A shield with a central boss">
              <h3>Trade-only agent</h3>
              <p>HyperCore itself stops the agent from withdrawing or transferring. Revoke it with one action.</p>
            </Plate>
            <Plate img="/engravings/hourglass.svg" alt="An hourglass with sand running">
              <h3>Ten minute cooldown</h3>
              <p>Loosening a locked rule waits. Tightening never does. Flatten never waits.</p>
            </Plate>
            <Plate img="/engravings/urn.svg" alt="A stone urn with laurel sprigs">
              <h3>Your funds stay put</h3>
              <p>No vault, no pool. Margin never leaves your own HyperCore account.</p>
            </Plate>
            <Plate img="/engravings/wreath.svg" alt="A laurel wreath tied with a ribbon">
              <h3>Proof on-chain</h3>
              <p>Every action carries the hash of the rule that allowed it.</p>
            </Plate>
          </div>
        </section>

        <section className="section wrap" aria-labelledby="limits-h">
          <h2 id="limits-h" data-calm data-parallax="0.06">Honest limits.</h2>
            <div className="limits" data-calm>
              <p><b>No promise of profit.</b> Vexlon reduces exposure on your terms. Trimming and hedging cost money, and a position you trimmed can still lose.</p>
              <p><b>You can still be liquidated.</b> If price gaps through your thresholds faster than slices can run, Hyperliquid&apos;s own liquidation engine can reach you first.</p>
              <p><b>Hedging needs spare margin.</b> A hedge opens a new position. If your account has no free margin, the hedge is blocked and you are told why.</p>
              <p><b>Keepers can get orders wrong.</b> A keeper can be late, absent, or fill at a worse price within your slippage bound. It cannot act outside your rule or move your funds.</p>
              <p><b>Every action has a fee.</b> A small USDC fee per executed action, paid from a balance you prefund and can withdraw at any time.</p>
            </div>
        </section>

        <section className="section wrap" aria-label="Built with">
          <div className="strip" data-calm>
            {/* eslint-disable @next/next/no-img-element */}
            <img className="brand-hl" src="/brands/hyperliquid.svg" alt="Hyperliquid" width={856} height={200} />
            <span className="brand-ely">
              <img src="/brands/elysium-mark.svg" alt="" width={364} height={364} />
              <img src="/brands/elysium-wordmark.svg" alt="Elysium" />
            </span>
            {/* eslint-enable @next/next/no-img-element */}
          </div>
        </section>

        <section className="close-band" aria-labelledby="close-h">
          <div className="wrap close-copy">
            <h2 id="close-h" data-calm>Your rules, locked before the panic.</h2>
            <div className="row-actions" style={{ justifyContent: "center" }}>
              <Link className="pill" href="/dashboard">Open app</Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="wrap foot layer">
        <span className="brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-mark.webp" alt="" width={28} height={28} />
          <span>Vexlon</span>
        </span>
        <Link href={DOCS}>Docs</Link>
        <span>Not audited yet.</span>
      </footer>
    </>
  );
}
