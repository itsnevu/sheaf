"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useAccount, useReadContract, useWriteContract, useWaitForTransactionReceipt } from "wagmi";
import { parseUnits, isAddress, type Address } from "viem";
import { Gate } from "@/components/ui";
import { addr, ACT, MARKETS, symbolOf } from "@/lib/config";
import { rulesAbi, feeEscrowAbi, mockUSDCAbi, permissionAbi, mockCoreAbi } from "@/lib/abi";
import { usePortfolio, useFeeBalance, type RuleT } from "@/lib/hooks";
import { marginWarning } from "@/lib/risk";
import { pct, time, usd } from "@/lib/format";

export default function RulesPage() {
  return (
    <>
      <h1>Aturan</h1>
      <p className="lead">Lo pasang ambangnya sekarang, saat kepala masih dingin. Aturannya kekunci, bukan janji: mengeratkan langsung berlaku, melonggarkan nunggu 10 menit.</p>
      <Gate>
        <Suspense fallback={<div className="card muted">Memuat...</div>}>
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
  const { data: def } = useReadContract({ address: addr.Rules!, abi: rulesAbi, functionName: "defaultRule", args: [asset] });
  const [f, setF] = useState<RuleT | null>(null);
  const [locked, setLocked] = useState(true);
  const { writeContract, data: hash, isPending, error } = useWriteContract();
  const { isLoading } = useWaitForTransactionReceipt({ hash });

  const st = row?.state;
  useEffect(() => {
    if (st?.exists) {
      setF({ ...st.rule });
      setLocked(st.rigidity === 1);
    } else if (def) setF({ ...(def as RuleT) });
  }, [asset, st?.exists, st?.version, def]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!f) return <div className="card muted">Memuat...</div>;
  const set = (k: keyof RuleT, v: number | bigint) => setF({ ...f, [k]: v });
  const on = (bit: number) => (f.actions & bit) !== 0;
  const toggle = (bit: number) => set("actions", f.actions ^ bit);
  const busy = isPending || isLoading;
  const r = row?.risk;
  const warn = r && r.szi !== 0n ? marginWarning(r.freeMargin, r.marginUsed, r.distanceBps, f.trimBps) : null;

  const call = (functionName: string, args: unknown[]) =>
    writeContract({ address: addr.Rules!, abi: rulesAbi, functionName: functionName as never, args: args as never });

  return (
    <form className="card" onSubmit={(e) => e.preventDefault()}>
      <h2>Aturan {symbolOf(asset)}</h2>
      {warn && warn.level !== "ok" ? <div className={`alert ${warn.level === "kritis" ? "bad" : "warn"}`}>{warn.text}</div> : null}
      {st?.hasPending ? (
        <div className="alert warn">
          Ada perubahan yang melonggarkan, menunggu cooldown sampai {time(Number(st.pendingReadyAt))}.
          {st.pendingDisarm ? " Isinya: mematikan aturan." : ""} Selama menunggu, aturan lama tetap jalan.
          <div className="actions">
            <button type="button" disabled={busy} onClick={() => call("applyPending", [asset])}>Terapkan</button>
            <button type="button" className="ghost" disabled={busy} onClick={() => call("cancelPending", [asset])}>Batalkan</button>
          </div>
        </div>
      ) : null}
      <div className="row">
        <label>Market
          <select value={asset} onChange={(e) => { setF(null); setAsset(Number(e.target.value)); }}>
            {MARKETS.map((m) => <option key={m.id} value={m.id}>{m.symbol}</option>)}
          </select>
        </label>
        <label>Tingkat kekakuan
          <select value={locked ? 1 : 0} onChange={(e) => setLocked(e.target.value === "1")}>
            <option value={1}>Terkunci (disarankan)</option>
            <option value={0}>Longgar</option>
          </select>
          <div className="hint">Terkunci: lo nggak bakal ngubah aturan sendiri pas panik.</div>
        </label>
      </div>

      <h2 style={{ marginTop: 18 }}>Ambang per aksi (jarak ke harga likuidasi)</h2>
      <div className="row">
        {([[ACT.ALERT, "alertBps", "Peringatan"], [ACT.TRIM, "trimBps", "Trim sebagian"], [ACT.FLATTEN, "flattenBps", "Flatten bertahap"]] as const).map(([bit, key, label]) => (
          <label key={key}>
            <span><input type="checkbox" style={{ width: "auto", marginRight: 6 }} checked={on(bit)} onChange={() => toggle(bit)} />{label} saat jarak (%)</span>
            <input type="number" step="0.1" min={0.1} max={90} disabled={!on(bit)} value={toPct(f[key])} onChange={(e) => set(key, toBps(Number(e.target.value)))} />
          </label>
        ))}
        <label>Pita toleransi (%)
          <input type="number" step="0.05" min={0.25} max={20} value={toPct(f.bandBps)} onChange={(e) => set("bandBps", toBps(Number(e.target.value)))} />
          <div className="hint">Aksi padam lagi hanya setelah jarak naik melewati ambang + pita.</div>
        </label>
      </div>

      <h2 style={{ marginTop: 18 }}>Eksekusi bertahap</h2>
      <div className="row">
        <label>Langkah per slice (% posisi)
          <input type="number" min={1} max={50} value={toPct(f.stepBps)} onChange={(e) => set("stepBps", toBps(Number(e.target.value)))} />
        </label>
        <label>Jeda antar slice (detik)
          <input type="number" min={60} max={86400} value={f.delay} onChange={(e) => set("delay", Number(e.target.value))} />
        </label>
        <label>Batas langkah harian
          <input type="number" min={1} max={96} value={f.dailySteps} onChange={(e) => set("dailySteps", Number(e.target.value))} />
        </label>
        <label>Batas total trim (USDC)
          <input type="number" min={1} value={Number(f.notionalCap) / 1e6} onChange={(e) => set("notionalCap", parseUnits(e.target.value || "0", 6))} />
        </label>
        <label>Slippage maksimum (%)
          <input type="number" step="0.1" min={0.01} max={5} value={toPct(f.maxSlippageBps)} onChange={(e) => set("maxSlippageBps", toBps(Number(e.target.value)))} />
        </label>
        <label>Cooldown melonggarkan
          <input value="10 menit (tetap)" disabled />
        </label>
      </div>
      <p className="hint">Ringkasan: peringatan di {on(ACT.ALERT) ? pct(f.alertBps) : "-"}, trim {pct(f.stepBps)} tiap {f.delay} detik mulai {on(ACT.TRIM) ? pct(f.trimBps) : "-"}, flatten mulai {on(ACT.FLATTEN) ? pct(f.flattenBps) : "-"}. Maksimum {f.dailySteps} langkah per hari dan {usd(f.notionalCap, 0)} total trim.</p>

      <div className="actions">
        <button type="button" disabled={busy} onClick={() => call("setRule", [asset, f, locked ? 1 : 0])}>Simpan aturan</button>
        {st?.exists && !st.armed ? <button type="button" disabled={busy} onClick={() => call("arm", [asset])}>Aktifkan (arm)</button> : null}
        {st?.armed ? <button type="button" className="ghost" disabled={busy} onClick={() => call("disarm", [asset])}>Matikan {st.rigidity === 1 ? "(cooldown 10 menit)" : ""}</button> : null}
      </div>
      {hash ? <p className="hint mono">tx {hash}{isLoading ? " (menunggu konfirmasi)" : ""}</p> : null}
      {error ? <p className="hint" style={{ color: "var(--bad)" }}>{error.message.split("\n")[0]}</p> : null}
    </form>
  );
}

function Setup() {
  const { address } = useAccount();
  const { balance, fee, refetch } = useFeeBalance();
  const [amount, setAmount] = useState("5");
  const [keeper, setKeeper] = useState("");
  const { writeContract, data: hash, isPending, error } = useWriteContract();
  const { isLoading } = useWaitForTransactionReceipt({ hash, query: { enabled: Boolean(hash) } });
  const { data: agentOk } = useReadContract({ address: addr.MockCore!, abi: mockCoreAbi, functionName: "agentApproved", args: [address!, addr.OrderSink!], query: { enabled: Boolean(address) } });
  const { data: allowance } = useReadContract({ address: addr.USDC!, abi: mockUSDCAbi, functionName: "allowance", args: [address!, addr.FeeEscrow!], query: { enabled: Boolean(address) } });
  const busy = isPending || isLoading;
  const amt = parseUnits(amount || "0", 6);
  useEffect(() => { if (!isLoading && hash) refetch(); }, [isLoading, hash, refetch]);

  return (
    <div className="card">
      <h2>Izin dan saldo fee</h2>
      <p className="muted">Tiga langkah sekali pasang. Tidak ada satu pun yang memberi akses ke dana lo.</p>
      <ol>
        <li style={{ marginBottom: 12 }}>
          <b>Izinkan OrderSink sebagai agent trade-only</b> di akun perp lo. Agent cuma bisa kirim order, tidak bisa withdraw.{" "}
          {agentOk ? <span className="pill ok">Sudah</span> : (
            <button type="button" disabled={busy} onClick={() => writeContract({ address: addr.MockCore!, abi: mockCoreAbi, functionName: "approveAgent", args: [addr.OrderSink!, true] })}>Izinkan</button>
          )}
        </li>
        <li style={{ marginBottom: 12 }}>
          <b>Isi saldo fee</b> (USDC). Dipotong {fee !== undefined ? usd(fee) : "-"} hanya saat aksi benar-benar jalan, dan dibayar ke keeper yang mengeksekusi. Saldo sekarang {balance !== undefined ? usd(balance) : "-"}.
          <div className="actions">
            <input style={{ maxWidth: 140 }} type="number" min={0.1} value={amount} onChange={(e) => setAmount(e.target.value)} />
            {(allowance as bigint | undefined ?? 0n) < amt ? (
              <button type="button" disabled={busy} onClick={() => writeContract({ address: addr.USDC!, abi: mockUSDCAbi, functionName: "approve", args: [addr.FeeEscrow!, amt] })}>Setujui USDC</button>
            ) : (
              <button type="button" disabled={busy || amt === 0n} onClick={() => writeContract({ address: addr.FeeEscrow!, abi: feeEscrowAbi, functionName: "deposit", args: [amt] })}>Setor</button>
            )}
            <button type="button" className="ghost" disabled={busy || !balance} onClick={() => writeContract({ address: addr.FeeEscrow!, abi: feeEscrowAbi, functionName: "withdraw", args: [balance!] })}>Tarik semua</button>
          </div>
        </li>
        <li>
          <b>Tunjuk keeper</b>. Keeper hanya boleh memicu peringatan, trim, dan flatten sesuai aturan lo. Bisa dicabut kapan saja, langsung berlaku.
          <div className="actions">
            <input style={{ maxWidth: 380 }} className="mono" placeholder="0x alamat keeper" value={keeper} onChange={(e) => setKeeper(e.target.value)} />
            <button type="button" disabled={busy || !isAddress(keeper)} onClick={() => writeContract({ address: addr.Permission!, abi: permissionAbi, functionName: "grant", args: [keeper as Address, 7, 0n] })}>Beri izin</button>
            <button type="button" className="ghost" disabled={busy || !isAddress(keeper)} onClick={() => writeContract({ address: addr.Permission!, abi: permissionAbi, functionName: "revoke", args: [keeper as Address] })}>Cabut</button>
          </div>
        </li>
      </ol>
      {hash ? <p className="hint mono">tx {hash}</p> : null}
      {error ? <p className="hint" style={{ color: "var(--bad)" }}>{error.message.split("\n")[0]}</p> : null}
    </div>
  );
}
