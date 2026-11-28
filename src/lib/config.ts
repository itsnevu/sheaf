import { defineChain, type Address } from "viem";
import deployment from "./deployment.json";

export const elysiumMainnet = defineChain({
  id: 99901,
  name: "Elysium",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.elysium.kinetiq.xyz"] } },
  blockExplorers: { default: { name: "Elysium explorer", url: "https://elysium.kinetiq.xyz/explorer" } },
});

export const elysiumTestnet = defineChain({
  id: 99801,
  name: "Elysium Testnet",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: { default: { http: ["https://testnet-rpc.elysium.kinetiq.xyz"] } },
  blockExplorers: { default: { name: "Elysium testnet explorer", url: "https://elysium.kinetiq.xyz/testnet-explorer" } },
  testnet: true,
});

type Dep = Partial<Record<
  "chainId" | "USDC" | "MockCore" | "MarketRegistry" | "Rules" | "Permission" | "HealthSource" | "OrderSink" | "FeeEscrow" | "RiskScore" | "Slicer",
  Address
>> & { chainId?: number };

export const addr: Dep = deployment as Dep;
export const deployed = Boolean(addr.Slicer);
/// The app follows whatever chain the synced deployment is on; mainnet when there is none.
export const appChain = addr.chainId === 99801 ? elysiumTestnet : elysiumMainnet;
export const isTestnet = appChain.id === 99801;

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
