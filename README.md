# Vexlon

Lapisan risiko non-kustodi untuk posisi perp di HyperCore. Vexlon mengawasi jarak likuidasi sebuah posisi dan merespons bertahap sesuai aturan yang dikunci user. Vexlon tidak pernah memegang dana siapa pun.

- Lo nggak bakal ngubah aturan sendiri pas panik: melonggarkan kena cooldown 10 menit, mengeratkan langsung berlaku.
- Duit lo nggak pernah pindah: kontrak tidak memegang margin, agent hanya bisa mengirim order reduce-only.

Vexlon tidak menghapus risiko likuidasi dan tidak menjamin hasil. Vexlon adalah alat.

## Status

| Bagian | Status |
| --- | --- |
| Kontrak (8 + 2 mock) | Build hijau |
| Unit, skenario, fork test | 69 hijau (lihat "Menjalankan test") |
| Invariant (6 wajib + 1 tambahan) | 2.000 run x 25 depth, hijau |
| UI (Next.js + wagmi + viem) | Build hijau |
| Deploy testnet 99801 | **Belum dibroadcast.** Dry-run penuh terhadap fork 99801 sukses (12,6 juta gas, sekitar 0,0025 HYPE). Wallet deployer belum punya HYPE testnet. Lihat "Deploy". |

### Alamat testnet (99801)

Belum ada. `deploy-testnet.sh` menulis alamat ke `contracts/deployments/elysium-testnet-99801.json` dan menyalinnya ke UI. Setelah deploy, isi tabel ini:

| Kontrak | Alamat |
| --- | --- |
| Slicer | - |
| OrderSink | - |
| HealthSource | - |
| Rules | - |
| Permission | - |
| FeeEscrow | - |
| RiskScore | - |
| MarketRegistry | - |
| MockCore (core simulasi) | - |
| USDC | - |

## Arsitektur

```
             user                              keeper (siapa saja yang diberi izin)
               |                                   |
   Rules  <----+  (aturan, arm, cooldown)          |  alert / trim / autoFlatten
   Permission <+  (izin keeper, cabut)             v
   FeeEscrow  <+  (saldo fee USDC)  <----------  Slicer  ---- readFresh ---->  HealthSource (alamat permanen)
               |                     potong fee    |                              |-- mock: MockCore
               +-- flatten(...) ------------------>|                              '-- asli: PrecompileHealthBackend (stub)
                   (selalu bisa)                   |
                                                   v  satu-satunya jalur order
                                                OrderSink (alamat permanen)
                                                   |-- mock: MockCore
                                                   '-- asli: CoreWriterOrderBackend (stub)
   RiskScore (view)  ---- baca ----> HealthSource
   MarketRegistry    ---- whitelist, cap notional, cap leverage
```

| Kontrak | Tanggung jawab |
| --- | --- |
| `Permission.sol` | Daftar agent per user, cakupan (peringatan, trim, flatten), kedaluwarsa, cabut instan |
| `Rules.sol` | Validasi aturan dan batas, hash aturan, arm/disarm, dua tingkat kekakuan, cooldown 10 menit |
| `Slicer.sol` | Primitif slice(ukuran, langkah, jeda). Satu panggilan = maksimal satu slice. Satu-satunya pemanggil OrderSink |
| `HealthSource.sol` | `IHealthSource` permanen + backend asli (stub). Menolak data lebih tua dari 3 detik |
| `OrderSink.sol` | `IOrderSink` permanen + backend asli (stub). Hanya Slicer yang boleh memanggil |
| `FeeEscrow.sol` | Saldo fee USDC per user, dipotong hanya saat aksi benar-benar jalan, dibayar ke keeper |
| `RiskScore.sol` | Jarak likuidasi dan skor risiko satu posisi, view only |
| `MarketRegistry.sol` | Whitelist market, cap notional, cap leverage. Admin hanya bisa mengetatkan |
| `mocks/MockCore.sol` | Core perp simulasi: backend health dan order sekaligus, dengan persetujuan agent trade-only |
| `mocks/MockUSDC.sol` | USDC test 6 desimal, hanya kalau alamat USDC asli tidak diberikan |

### Aturan

Aksi v1: **peringatan**, **trim sebagian**, **flatten bertahap**. Default aktif: peringatan dan trim.

Setiap ambang diukur sebagai jarak harga mark ke harga likuidasi (bps dari mark). Aksi menyala saat `jarak <= ambang`, dan baru padam saat `jarak >= ambang + pita toleransi`. Pita toleransi wajib (0,25% sampai 20%).

| Batas | Nilai |
| --- | --- |
| Langkah per slice | 1% sampai 50% posisi |
| Jeda antar slice | 60 detik sampai 1 hari |
| Langkah per hari (UTC) | 1 sampai 96, dihitung untuk peringatan dan trim |
| Total trim | sampai cap notional aturan, tidak lebih dari cap market |
| Slippage | 0,01% sampai 5%, order IOC |
| Slice minimum | 1 USDC notional |

Kekakuan:
- **Terkunci (default)**: mengeratkan langsung berlaku. Perubahan lain, termasuk disarm dan pindah ke Longgar, masuk antrean 10 menit. Selama menunggu, aturan lama tetap jalan.
- **Longgar**: semua perubahan langsung berlaku.

Flatten selalu hidup: `Slicer.flatten` milik user jalan dalam kondisi apa pun (aturan terkunci atau belum di-arm, saldo fee nol, data basi, sumber health mati, market dinonaktifkan), tanpa cooldown, dan tidak mematikan aturan.

## Batas izin

- Satu-satunya aksi yang bisa dikirim Vexlon ke core adalah **order IOC reduce-only**. Vexlon tidak pernah membuka atau menambah posisi.
- `OrderSink` hanya menerima panggilan dari `Slicer`, yang diikat sekali saat deploy dan tidak bisa diganti.
- User menyetujui `OrderSink` sebagai agent **trade-only** di akun core miliknya sendiri. Agent tidak punya aksi withdraw, transfer, atau approve. Di MockCore, persetujuan itu memang hanya mengizinkan `submit`.
- Keeper diberi cakupan (peringatan / trim / flatten) per user lewat `Permission`, bisa dengan kedaluwarsa, dan bisa dicabut kapan saja secara instan.
- Keeper hanya bisa memicu slice yang memang terpicu oleh aturan user, dengan jeda, batas harian, dan cap notional yang ditegakkan on-chain.
- Kontrak tidak pernah memegang margin. Satu-satunya token yang dipegang adalah saldo fee di `FeeEscrow`, yang bisa ditarik user kapan saja.
- Admin hanya bisa: mendaftarkan market atau mengetatkan cap-nya, menonaktifkan market (flatten tetap jalan), dan mengganti backend health/order lewat timelock 48 jam yang terlihat publik. Admin tidak bisa menyentuh aturan, izin, atau saldo user.

## Titik kepercayaan keeper

Keeper dipercaya untuk **satu hal saja: muncul tepat waktu**. Keeper tidak dipercaya soal arah, ukuran, atau kapan aksi boleh terjadi; semua itu ditegakkan kontrak. Keeper yang nakal paling jauh bisa:
- memicu slice yang memang sah menurut aturan (yang lo kunci sendiri), dan menerima fee per aksi;
- memilih tidak memicu apa pun.

Keeper tidak bisa memicu aksi di luar ambang, melewati jeda atau batas harian, melebihi cap notional, mengeksekusi dengan data basi, atau memindahkan dana.

### Kalau keeper mati

Posisi tetap utuh, hanya berhenti dijaga. Tidak ada order yang dikirim, tidak ada fee yang dipotong, aturan tetap ter-arm, dan margin tidak tersentuh (diuji di `test_keeperDead_positionIntact`). User tetap bisa:
- flatten sendiri kapan saja dari UI atau langsung ke `Slicer.flatten`;
- memicu `trim`, `alert`, `autoFlatten` sendiri (tanpa fee) karena user selalu berizin atas posisinya;
- menunjuk keeper lain.

Siapa pun bisa menjalankan keeper: `KEEPER_PRIVATE_KEY=0x... npm run keeper`.

## Yang harus diganti saat ABI asli keluar

Read precompile dan ElysiumCoreWriter belum live. Alamat `HealthSource` dan `OrderSink` tidak pernah berubah; yang diganti hanya backend di belakangnya.

1. **`contracts/src/HealthSource.sol` -> `PrecompileHealthBackend`**
   - Ganti `POSITION_PRECOMPILE` dan `MARK_PRECOMPILE` dengan alamat precompile resmi.
   - Implementasikan `position(account, asset)`: `staticcall` ke precompile, decode sesuai ABI resmi, lalu isi `PositionData`: `szi`, `entryPx`, `markPx`, `liqPx`, `marginUsed`, `accountValue`, `updatedAt`.
   - Konversi unit ke konvensi Vexlon: ukuran 1e8, harga 1e8, USD 1e6. Precompile Hyperliquid memakai `szDecimals` per aset, jadi butuh tabel desimal per market (atau baca dari precompile metadata).
   - `updatedAt`: kalau precompile membaca state L1 terbaru di blok yang sama, isi `block.timestamp`. Kalau ada timestamp L1, pakai itu supaya batas 3 detik tetap bermakna.
   - Kalau precompile tidak mengembalikan `liqPx`, hitung dari account value dan maintenance margin per aset (lihat `MockCore._liq` sebagai referensi rumus).
2. **`contracts/src/OrderSink.sol` -> `CoreWriterOrderBackend`**
   - Ganti `CORE_WRITER` dengan alamat ElysiumCoreWriter.
   - Ganti `submit` supaya meng-encode **hanya** aksi limit order IOC reduce-only sesuai layout resmi (versi, id aksi, aset, isBuy, limitPx, sz, reduceOnly, TIF=IOC, cloid), lalu panggil `sendRawAction`. Konversi `limitPx` dan `sz` ke format desimal core.
   - Pastikan cara order mewakili akun user: kemungkinan besar `OrderSink` harus menjadi agent/API wallet yang disetujui user di core. Langkah persetujuan di UI (`MockCore.approveAgent`) diganti dengan aksi persetujuan agent resmi.
   - Pertahankan pemeriksaan `msg.sender == router`.
3. **Deploy backend asli**, lalu di masing-masing router: `queueFlag(true, <backend>)`, tunggu 48 jam, `applyFlag()`.
4. **UI**: halaman `/simulasi` dan panggilan ke `MockCore` (persetujuan agent, faucet) diganti dengan alur core asli. `src/lib/config.ts` tetap.
5. **Test**: tambahkan fork test yang memakai backend asli setelah precompile live. Unit test mock tetap berlaku.

Yang **tidak** berubah: `Slicer`, `Rules`, `Permission`, `FeeEscrow`, `RiskScore`, `MarketRegistry`, alamat `HealthSource` dan `OrderSink`, ABI untuk UI dan integrator.

## Keputusan konservatif (dari spesifikasi yang ambigu)

| Ambiguitas | Keputusan |
| --- | --- |
| Alamat USDC hanya diberikan terpotong (`0xb47c...0B65`) | Deploy membaca `USDC_ADDRESS` lengkap dari env. Kosong berarti USDC test 6 desimal di-deploy. Tidak menebak alamat. |
| "Stake" dalam USDC tidak didefinisikan | Tidak dibangun. Hanya saldo fee prabayar. Tidak ada modal yang bisa hilang dari user selain fee per aksi. |
| Fee dibayar ke siapa | Ke keeper yang mengeksekusi aksi. Tidak ada treasury, tidak ada modal developer. Aksi yang dipicu user sendiri tidak dikenai fee. |
| Feature flag mock/asli | Dipegang admin, tapi perubahan wajib lewat timelock 48 jam yang terlihat publik. |
| Arah order | Semua order reduce-only. Vexlon tidak pernah membuka posisi. |
| Flatten otomatis yang sudah mulai | Diselesaikan sampai posisi nol walau jarak sempat membaik, dengan slice linear (25% dari ukuran awal). Flatten manual oleh user menghentikan run otomatis. |
| Batas harian | Dihitung untuk peringatan dan trim. Flatten tidak dibatasi harian supaya jalan keluar tidak pernah terblokir; tetap terikat jeda. |
| Cap notional saat aturan diganti | Setiap versi aturan punya anggaran trim sendiri. Menurunkan cap adalah pelonggaran, jadi kena cooldown. |
| Pemotongan dihitung kapan | Saat order dikirim (niat), bukan saat terisi. Fill hanya bisa lebih kecil, jadi `sum(potongan) <= cap` tetap benar. |
| Data health basi | Batas 3 detik inklusif. Timestamp dari masa depan dan mark nol juga ditolak. |
| Bagaimana trigger dibaca | Dari jarak ke harga likuidasi, bukan dari PnL, karena itu yang menentukan likuidasi. |
| Peringatan margin di UI | "Tipis" saat margin bebas di bawah 25% margin terpakai. "Kritis" saat margin bebas nol atau posisi sudah di dalam ambang trim. |
| Satu user, banyak market | Maksimal 8 market per user dan 8 keeper per user, supaya loop tetap terbatas. |

## Menjalankan

```bash
# kontrak
cd contracts
git clone --depth 1 https://github.com/foundry-rs/forge-std lib/forge-std   # sekali
forge build
forge test                       # unit, skenario, fork (RPC testnet), invariant 2.000 run
FOUNDRY_PROFILE=quick forge test # invariant 200 run untuk iterasi cepat

# UI
cd ..
npm install
npm run abi          # salin ABI + alamat deploy ke src/lib
npm run dev          # http://localhost:3000
npm test             # vitest: logika risiko di UI sama dengan kontrak
npm run check:copy   # klaim terlarang, emoji, dan nama lama
```

### Deploy

```bash
# contracts/.env.deploy.local (gitignored)
DEPLOY_PRIVATE_KEY=0x...
USDC_ADDRESS=0x...   # opsional, alamat lengkap

cd contracts && ./deploy-testnet.sh
```

Wallet deployer butuh sekitar 0,003 HYPE testnet (faucet: elysium.kinetiq.xyz/testnet-faucet). Script menolak chain selain 99801 dan hanya menulis file alamat saat broadcast sungguhan.

### Halaman UI

| Rute | Isi |
| --- | --- |
| `/` | Skor risiko semua posisi, eksposur, saldo fee, peringatan saldo fee habis |
| `/posisi/[asset]` | Health, jarak likuidasi, margin sisa dan peringatan, aturan terpasang, status kekakuan, tombol flatten |
| `/aturan` | Form aturan: ambang per aksi, pita toleransi, langkah, jeda, batas harian, cap, slippage, kekakuan. Antrean cooldown. Izin agent, saldo fee, keeper |
| `/riwayat` | Riwayat aksi: waktu, aksi, ukuran, harga, jarak saat itu, pemicu, hash transaksi |
| `/simulasi` | Testnet saja: margin dan posisi di core simulasi, USDC test |

## Di luar cakupan v1

Hedge, portofolio gabungan, registry integrator, token, governance, vault, pool, LP, auto-entry posisi baru, spot, lending, copy-trading.
