"use client";

import { useAccount, useReadContract, useReadContracts } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import type { Address } from "viem";
import { addr, MARKETS } from "./config";
import { riskScoreAbi, rulesAbi, slicerAbi, feeEscrowAbi } from "./abi";

export type PosRisk = {
  asset: number; szi: bigint; markPx: bigint; liqPx: bigint; notional: bigint; distanceBps: bigint;
  riskBps: bigint; freeMargin: bigint; marginUsed: bigint; updatedAt: bigint;
};

export type RuleT = {
  alertBps: number; trimBps: number; flattenBps: number; hedgeBps: number; bandBps: number; actions: number;
  stepBps: number; delay: number; dailySteps: number; notionalCap: bigint; maxSlippageBps: number;
  hedgeAsset: number; hedgeRatioBps: number; unhedgeAfter: number;
};

export type RuleState = {
  rule: RuleT; ruleHash: `0x${string}`; rigidity: number; exists: boolean; armed: boolean; version: bigint;
  hasPending: boolean; pendingDisarm: boolean; pendingRule: RuleT; pendingRigidity: number; pendingReadyAt: bigint;
};

export type Track = {
  lastSliceAt: bigint; day: number; stepsToday: number; latched: number; cutNotional: bigint; flattenBase: bigint;
  ruleVersion: bigint; hedgeSzi: bigint; hedgePeak: bigint; hedgeAsset: number; hedgeOpenedAt: bigint;
  unhedgeDeadline: bigint; unhedgeRecoverBps: number; hedgeRatioBps: number;
};

const ZERO = "0x0000000000000000000000000000000000000000" as Address;

/// Every market for the connected account: position risk, rule state, slicer track.
export function usePortfolio() {
  const { address } = useAccount();
  const user = (address ?? ZERO) as Address;
  const contracts = MARKETS.flatMap((m) => [
    { address: addr.RiskScore!, abi: riskScoreAbi, functionName: "positionRisk", args: [user, m.id] },
    { address: addr.Rules!, abi: rulesAbi, functionName: "stateOf", args: [user, m.id] },
    { address: addr.Slicer!, abi: slicerAbi, functionName: "trackOf", args: [user, m.id] },
  ]) as never[];
  const q = useReadContracts({ contracts, query: { enabled: Boolean(address && addr.Slicer) } });
  const rows = MARKETS.map((m, i) => ({
    market: m,
    risk: q.data?.[i * 3]?.result as PosRisk | undefined,
    state: q.data?.[i * 3 + 1]?.result as RuleState | undefined,
    track: q.data?.[i * 3 + 2]?.result as Track | undefined,
  }));
  return { rows, isLoading: q.isLoading, refetch: q.refetch };
}

/// Combined score and weakest-first ranking, straight from RiskScore.
export function useRanking() {
  const { address } = useAccount();
  const q = useReadContracts({
    contracts: [
      { address: addr.RiskScore!, abi: riskScoreAbi, functionName: "portfolio", args: [address ?? ZERO] },
      { address: addr.RiskScore!, abi: riskScoreAbi, functionName: "ranked", args: [address ?? ZERO] },
    ] as never[],
    query: { enabled: Boolean(address && addr.RiskScore) },
  });
  const p = q.data?.[0]?.result as readonly [bigint, bigint, bigint, bigint] | undefined;
  return {
    score: p?.[0],
    net: p?.[1],
    gross: p?.[2],
    open: p?.[3],
    ranked: (q.data?.[1]?.result as PosRisk[] | undefined) ?? [],
  };
}

export function useFeeBalance() {
  const { address } = useAccount();
  const q = useReadContracts({
    contracts: [
      { address: addr.FeeEscrow!, abi: feeEscrowAbi, functionName: "balanceOf", args: [address ?? ZERO] },
      { address: addr.FeeEscrow!, abi: feeEscrowAbi, functionName: "feePerAction" },
    ] as never[],
    query: { enabled: Boolean(address && addr.FeeEscrow) },
  });
  return { balance: q.data?.[0]?.result as bigint | undefined, fee: q.data?.[1]?.result as bigint | undefined, refetch: q.refetch };
}

export function useDefaultRule(asset: number) {
  return useReadContract({ address: addr.Rules!, abi: rulesAbi, functionName: "defaultRule", args: [asset], query: { enabled: Boolean(addr.Rules) } });
}

/// Hourly funding per HyperCore perp index, from Hyperliquid's public info API.
/// Read-only market data for the pre-arm estimate; nothing on-chain depends on it.
export function useFunding() {
  return useQuery({
    queryKey: ["hl-funding"],
    staleTime: 60_000,
    refetchInterval: 60_000,
    queryFn: async () => {
      const r = await fetch("https://api.hyperliquid.xyz/info", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: "metaAndAssetCtxs" }),
      });
      const [, ctxs] = (await r.json()) as [unknown, { funding: string; markPx: string }[]];
      return ctxs.map((c) => ({ fundingHourly: Number(c.funding), markPx: Number(c.markPx) }));
    },
  });
}
