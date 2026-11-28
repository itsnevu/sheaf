import { defineChain, type Address } from "viem";
import deployment from "./deployment.json";

export const elysiumTestnet = defineChain({
  id: 99801,
  name: "Elysium Testnet",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: { default: { http: [process.env.NEXT_PUBLIC_RPC_URL ?? "https://testnet-rpc.elysium.kinetiq.xyz"] } },
  testnet: true,
});

type Dep = Partial<Record<
  "USDC" | "MockCore" | "MarketRegistry" | "Rules" | "Permission" | "HealthSource" | "OrderSink" | "FeeEscrow" | "RiskScore" | "Slicer",
  Address
>>;

export const addr: Dep = deployment as Dep;
export const deployed = Boolean(addr.Slicer);

export const MARKETS = [
  { id: 0, symbol: "BTC" },
  { id: 1, symbol: "ETH" },
  { id: 2, symbol: "SOL" },
  { id: 3, symbol: "HYPE" },
] as const;

export const symbolOf = (id: number) => MARKETS.find((m) => m.id === id)?.symbol ?? `#${id}`;

export const ACT = { ALERT: 1, TRIM: 2, FLATTEN: 4 } as const;
export const actName = (a: number) => (a === 1 ? "Peringatan" : a === 2 ? "Trim" : a === 4 ? "Flatten" : `Aksi ${a}`);

export const explorerTx = (hash: string) => {
  const base = process.env.NEXT_PUBLIC_EXPLORER_TX;
  return base ? `${base}${hash}` : null;
};
