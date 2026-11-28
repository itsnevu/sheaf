// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// Units used everywhere in Vexlon:
///   size (szi)  signed, 1e8 decimals of the base asset
///   price       1e8 decimals (USD)
///   usd amount  1e6 decimals (USDC)
///   notional    |szi| * px / 1e10  -> USDC 1e6
///   bps         1e4 = 100%

library Act {
    uint8 internal constant ALERT = 1; // peringatan
    uint8 internal constant TRIM = 2; // kecilkan sebagian
    uint8 internal constant FLATTEN = 4; // tutup bertahap
    uint8 internal constant ALL = ALERT | TRIM | FLATTEN;
    uint8 internal constant DEFAULT_ACTIONS = ALERT | TRIM;
}

enum Rigidity {
    LOOSE, // longgar: perubahan langsung berlaku
    LOCKED // terkunci (default): mengeratkan instan, melonggarkan kena cooldown 10 menit
}

struct Rule {
    uint16 alertBps; // jarak likuidasi (bps dari mark) di mana aksi menyala
    uint16 trimBps;
    uint16 flattenBps;
    uint16 bandBps; // pita toleransi: aksi padam lagi saat jarak >= ambang + pita
    uint8 actions; // bitmask Act.*
    uint16 stepBps; // ukuran satu slice, bps dari posisi saat itu
    uint32 delay; // jeda minimum antar slice (detik)
    uint16 dailySteps; // batas langkah per hari UTC
    uint64 notionalCap; // total notional trim yang boleh dipotong (USDC 1e6)
    uint16 maxSlippageBps; // batas harga order IOC relatif mark
}

struct PositionData {
    int256 szi;
    uint256 entryPx;
    uint256 markPx;
    uint256 liqPx; // 0 = tidak ada harga likuidasi relevan
    uint256 marginUsed; // akun, USDC 1e6
    uint256 accountValue; // akun, USDC 1e6
    uint64 updatedAt;
}

struct Order {
    address account;
    uint32 asset;
    bool isBuy;
    uint64 limitPx;
    uint64 sz;
    bool reduceOnly;
}

/// Permanent read interface. Callers bind to the HealthSource router address forever.
interface IHealthSource {
    function position(address account, uint32 asset) external view returns (PositionData memory);
}

/// Permanent write interface. The only path an order can take toward the perp core.
/// It accepts IOC limit orders and nothing else: no withdraw, transfer or approval exists.
interface IOrderSink {
    function submit(Order calldata o) external;
}

interface IERC20 {
    function transfer(address to, uint256 v) external returns (bool);
    function transferFrom(address from, address to, uint256 v) external returns (bool);
    function balanceOf(address a) external view returns (uint256);
}
