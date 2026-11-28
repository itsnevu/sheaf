"use client";

import Link from "next/link";
import { Gate, RiskBar, Stat } from "@/components/ui";
import { usePortfolio, useFeeBalance } from "@/lib/hooks";
import { healthLabel } from "@/lib/risk";
import { pct, px, size, usd } from "@/lib/format";

export default function Home() {
  return (
    <>
      <h1>Skor risiko</h1>
      <p className="lead">Lapisan risiko non-kustodi untuk posisi perp. Vexlon mengawasi jarak likuidasi dan bertindak bertahap sesuai aturan yang lo kunci.</p>
      <div className="promise">
        <div><b>Lo nggak bakal ngubah aturan sendiri pas panik.</b>Melonggarkan aturan kena cooldown 10 menit. Mengeratkan langsung berlaku.</div>
        <div><b>Duit lo nggak pernah pindah.</b>Kontrak tidak memegang margin. Agent cuma bisa kirim order reduce-only, tidak bisa tarik dana.</div>
        <div><b>Flatten selalu ada.</b>Tombol tutup posisi jalan di state apa pun, tanpa cooldown, tanpa saldo fee.</div>
      </div>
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
        <Stat k="Risiko tertinggi" v={pct(worst)} sub={healthLabel(worst)} />
        <Stat k="Eksposur bruto" v={usd(gross, 0)} />
        <Stat k="Eksposur netto" v={usd(net, 0)} />
        <Stat k="Saldo fee" v={balance !== undefined ? usd(balance) : "-"} sub={actionsLeft !== undefined ? `cukup untuk ${actionsLeft} aksi` : undefined} />
      </div>
      {actionsLeft === 0n && open.length > 0 ? (
        <div className="alert bad">Saldo fee habis. Keeper berhenti mengeksekusi aksi untuk lo. Posisi tetap utuh, tapi tidak lagi dijaga. Isi saldo di halaman Aturan.</div>
      ) : null}
      <div className="card scroll">
        <h2>Posisi</h2>
        <table>
          <thead>
            <tr><th>Market</th><th>Ukuran</th><th>Mark</th><th>Likuidasi</th><th>Jarak likuidasi</th><th>Risiko</th><th>Aturan</th></tr>
          </thead>
          <tbody>
            {rows.map(({ market, risk, state }) => (
              <tr key={market.id}>
                <td><Link href={`/posisi/${market.id}`}>{market.symbol}</Link></td>
                <td>{risk ? size(risk.szi) : "-"}</td>
                <td>{risk ? px(risk.markPx) : "-"}</td>
                <td>{risk && risk.liqPx ? px(risk.liqPx) : "-"}</td>
                <td>{risk && risk.szi !== 0n ? pct(risk.distanceBps) : "-"}</td>
                <td style={{ minWidth: 120 }}>{risk && risk.szi !== 0n ? <><RiskBar bps={risk.riskBps} /><span className="hint">{healthLabel(risk.riskBps)} ({pct(risk.riskBps)})</span></> : "-"}</td>
                <td>{state?.exists ? <span className={`pill ${state.armed ? "ok" : "warn"}`}>{state.armed ? "Aktif" : "Belum aktif"}</span> : <Link href={`/aturan?asset=${market.id}`}>Pasang</Link>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="hint">Skor risiko: 0% saat jarak likuidasi 30% atau lebih, naik linear sampai 100% saat harga menyentuh harga likuidasi.</p>
      </div>
    </>
  );
}
