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
      <h1>Posisi {symbolOf(id)}</h1>
      <p className="lead">
        {MARKETS.map((m) => (
          <Link key={m.id} href={`/posisi/${m.id}`} style={{ marginRight: 14, color: m.id === id ? "var(--text)" : undefined }}>{m.symbol}</Link>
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
  if (!r) return <div className="card muted">Memuat...</div>;
  if (r.szi === 0n) {
    return <div className="card">Tidak ada posisi terbuka di {symbolOf(id)}. {s?.exists ? "Aturan tetap tersimpan dan akan bekerja saat ada posisi." : null}</div>;
  }
  const warn = marginWarning(r.freeMargin, r.marginUsed, r.distanceBps, s?.exists ? s.rule.trimBps : 1500);
  const fresh = isFresh(r.updatedAt, Math.floor(Date.now() / 1000));
  const rigidity = s?.rigidity === 1 ? "Terkunci" : "Longgar";

  return (
    <>
      {warn.level !== "ok" ? <div className={`alert ${warn.level === "kritis" ? "bad" : "warn"}`}>{warn.text}</div> : null}
      {!fresh ? <div className="alert warn">Data health lebih tua dari 3 detik. Eksekusi otomatis akan menolak sampai data segar.</div> : null}
      <div className="grid">
        <Stat k="Health" v={healthLabel(r.riskBps)} sub={<RiskBar bps={r.riskBps} />} />
        <Stat k="Jarak likuidasi" v={pct(r.distanceBps)} sub={`harga likuidasi ${r.liqPx ? px(r.liqPx) : "tidak ada"}`} />
        <Stat k="Ukuran" v={size(r.szi)} sub={`${r.szi > 0n ? "long" : "short"} di mark ${px(r.markPx)}`} />
        <Stat k="Margin sisa" v={usd(r.freeMargin)} sub={`notional ${usd(r.notional, 0)}`} />
      </div>
      <div className="card">
        <h2>Aturan terpasang</h2>
        {s?.exists ? (
          <>
            <p>
              <span className={`pill ${s.armed ? "ok" : "warn"}`}>{s.armed ? "Aktif" : "Belum aktif"}</span>{" "}
              <span className="pill">{rigidity}</span>{" "}
              {s.hasPending ? <span className="pill warn">Perubahan menunggu cooldown sampai {time(Number(s.pendingReadyAt))}</span> : null}
            </p>
            <table>
              <tbody>
                <tr><th>Peringatan saat jarak</th><td>{s.rule.actions & 1 ? pct(s.rule.alertBps) : "mati"}</td></tr>
                <tr><th>Trim saat jarak</th><td>{s.rule.actions & 2 ? pct(s.rule.trimBps) : "mati"}</td></tr>
                <tr><th>Flatten saat jarak</th><td>{s.rule.actions & 4 ? pct(s.rule.flattenBps) : "mati"}</td></tr>
                <tr><th>Pita toleransi</th><td>{pct(s.rule.bandBps)}</td></tr>
                <tr><th>Langkah per slice</th><td>{pct(s.rule.stepBps)} dari posisi</td></tr>
                <tr><th>Jeda antar slice</th><td>{s.rule.delay} detik</td></tr>
                <tr><th>Langkah hari ini</th><td>{t?.stepsToday ?? 0} dari {s.rule.dailySteps}</td></tr>
                <tr><th>Notional sudah dipotong</th><td>{usd(t?.cutNotional ?? 0n, 0)} dari {usd(s.rule.notionalCap, 0)}</td></tr>
                <tr><th>Hash aturan</th><td className="mono" style={{ wordBreak: "break-all" }}>{s.ruleHash}</td></tr>
              </tbody>
            </table>
          </>
        ) : (
          <p>Belum ada aturan. <Link href={`/aturan?asset=${id}`}>Pasang aturan</Link></p>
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
      <p className="muted">Selalu bisa dipakai: tanpa cooldown, tanpa saldo fee, tidak mematikan aturan. Order reduce-only, jadi cuma bisa mengecilkan posisi.</p>
      <label>Porsi yang ditutup sekarang
        <select value={step} onChange={(e) => setStep(Number(e.target.value))}>
          <option value={2500}>25%</option>
          <option value={5000}>50%</option>
          <option value={10000}>100%</option>
        </select>
      </label>
      <div className="actions">
        <button className="danger" disabled={isPending || isLoading} onClick={() => writeContract({ address: addr.Slicer!, abi: slicerAbi, functionName: "flatten", args: [id, step, 0n, isLong] })}>
          {isPending || isLoading ? "Mengirim..." : "Flatten"}
        </button>
      </div>
      {hash ? <p className="hint mono">tx {hash}</p> : null}
      {error ? <p className="hint" style={{ color: "var(--bad)" }}>{error.message.split("\n")[0]}</p> : null}
    </div>
  );
}
