import { defineChain, type Address } from "viem";
import deployment from "./deployment.json";

export const hyperEvm = defineChain({
  id: 999,
  name: "HyperEVM",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.hyperliquid.xyz/evm"] } },
  blockExplorers: { default: { name: "HyperEVMScan", url: "https://hyperevmscan.io" } },
});

type Dep = Partial<Record<
  | "USDC" | "MarketRegistry" | "Rules" | "Permission" | "HealthSource" | "OrderSink"
  | "FeeEscrow" | "RiskScore" | "Slicer" | "VaultFactory",
  Address
>> & { chainId?: number; startBlock?: number };

export const addr: Dep = deployment as unknown as Dep;
export const deployed = Boolean(addr.Slicer);
export const appChain = hyperEvm;

/// HyperCore perp indexes.
export const MARKETS = [
  { id: 0, symbol: "BTC" },
  { id: 1, symbol: "ETH" },
  { id: 5, symbol: "SOL" },
  { id: 159, symbol: "HYPE" },
] as const;

export const symbolOf = (id: number) => MARKETS.find((m) => m.id === id)?.symbol ?? `#${id}`;

export const ACT = { ALERT: 1, TRIM: 2, FLATTEN: 4, HEDGE: 8, UNHEDGE: 16 } as const;
export const actName = (a: number) =>
  ({ 1: "Alert", 2: "Trim", 4: "Flatten", 8: "Hedge", 16: "Unhedge" } as Record<number, string>)[a] ?? `Action ${a}`;

export const explorerTx = (hash: string) => `${appChain.blockExplorers.default.url}/tx/${hash}`;
