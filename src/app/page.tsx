import Link from "next/link";
import { WaveField } from "@/components/landing/WaveField";
import { Demo } from "@/components/landing/Demo";
import { Ladder } from "@/components/landing/Ladder";

const GITHUB = process.env.NEXT_PUBLIC_GITHUB_URL ?? "https://github.com/itsnevu/sheaf";
const DOCS = process.env.NEXT_PUBLIC_DOCS_URL ?? `${GITHUB}/blob/vexlon/README.md`;

export default function Landing() {
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="nav layer top-nav">
        <div className="wrap">
          <Link href="/" className="brand" aria-label="Vexlon home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-mark.webp" alt="" width={34} height={34} />
            <span>Vexlon</span>
          </Link>
          <a className="link" href={DOCS}>Docs</a>
          <a className="link" href={GITHUB}>GitHub</a>
          <Link className="pill outline" href="/dashboard">Open app</Link>
        </div>
      </header>

      <main id="main" className="layer">
        <section className="hero-band">
          <WaveField />
          <div className="wrap hero">
            <div className="hero-copy" data-calm>
              <h1>Reduce risk<br />without closing.</h1>
              <p className="lead">Vexlon trims and hedges your Hyperliquid perps before the bot gets there. Your funds never leave your account.</p>
              <div className="row-actions">
                <Link className="pill" href="/dashboard">Connect wallet</Link>
                <a className="pill outline" href={DOCS}>Read the docs</a>
              </div>
            </div>
            <div className="hero-mark" data-calm>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo.webp" alt="Vexlon mark: a laurelled classical bust" width={720} height={720} fetchPriority="high" />
            </div>
          </div>
        </section>

        <section className="section wrap rule-top" aria-labelledby="demo-h">
          <h2 id="demo-h" className="sr-only">Live demo</h2>
          <Demo />
        </section>

        <section className="section wrap rule-top" aria-labelledby="steps-h">
          <h2 id="steps-h">Three steps.</h2>
          <div className="grid3">
            <article className="card" data-dotform tabIndex={0}>
              <div className="step-n">1</div>
              <h3>Set rules</h3>
              <p>Pick the distance to liquidation where each action starts, and how big and how far apart each slice is.</p>
            </article>
            <article className="card" data-dotform tabIndex={0}>
              <div className="step-n">2</div>
              <h3>Arm</h3>
              <p>Lock it. Tightening applies at once; loosening waits ten minutes, so you won&apos;t rewrite your own rules in a panic.</p>
            </article>
            <article className="card" data-dotform tabIndex={0}>
              <div className="step-n">3</div>
              <h3>It acts</h3>
              <p>A keeper triggers one paced slice at a time on your own account, only when your rule says so.</p>
            </article>
          </div>
        </section>

        <section className="section wrap rule-top" aria-labelledby="ladder-h">
          <h2 id="ladder-h">The action ladder.</h2>
          <p className="lead">Four rungs, lightest first. Each one only fires at its own distance and clears again past a tolerance band.</p>
          <Ladder />
        </section>

        <section className="section wrap rule-top" aria-labelledby="limits-h">
          <h2 id="limits-h">Honest limits.</h2>
          <div className="limits">
            <p><b>No promise of profit.</b> Vexlon reduces exposure on your terms. Trimming and hedging cost money, and a position you trimmed can still lose.</p>
            <p><b>You can still be liquidated.</b> If price gaps through your thresholds faster than slices can run, Hyperliquid's own liquidation engine can reach you first.</p>
            <p><b>Hedging needs spare margin.</b> A hedge opens a new position. If your account has no free margin, the hedge is blocked and you are told why.</p>
            <p><b>Keepers can get orders wrong.</b> A keeper can be late, absent, or fill at a worse price within your slippage bound. It cannot act outside your rule or move your funds.</p>
            <p><b>Every action has a fee.</b> A small USDC fee per executed action, paid from a balance you prefund and can withdraw at any time.</p>
          </div>
        </section>

        <section className="section wrap" aria-label="Built with">
          <div className="strip">
            <span>Hyperliquid</span>
            <span>Elysium</span>
            <span>Kinetiq</span>
          </div>
        </section>

        <section className="close-band" aria-labelledby="close-h">
          <WaveField />
          <div className="wrap close-copy">
            <h2 id="close-h" data-calm>Your rules, locked before the panic.</h2>
            <div className="row-actions" style={{ justifyContent: "center" }}>
              <Link className="pill" href="/dashboard">Open app</Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="wrap foot rule-top layer">
        <span className="brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-mark.webp" alt="" width={28} height={28} />
          <span>Vexlon</span>
        </span>
        <a href={GITHUB}>GitHub</a>
        <a href={DOCS}>Docs</a>
        <span>Not audited yet.</span>
      </footer>
    </>
  );
}
