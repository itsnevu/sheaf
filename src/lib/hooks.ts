"use client";

import { useAccount, useReadContracts } from "wagmi";
import type { Address } from "viem";
import { addr, MARKETS } from "./config";
import { riskScoreAbi, rulesAbi, slicerAbi, feeEscrowAbi } from "./abi";

export type PosRisk = {
  szi: bigint; markPx: bigint; liqPx: bigint; notional: bigint; distanceBps: bigint;
  riskBps: bigint; freeMargin: bigint; marginUsed: bigint; updatedAt: bigint;
};

export type RuleT = {
  alertBps: number; trimBps: number; flattenBps: number; bandBps: number; actions: number;
  stepBps: number; delay: number; dailySteps: number; notionalCap: bigint; maxSlippageBps: number;
};

export type RuleState = {
  rule: RuleT; ruleHash: `0x${string}`; rigidity: number; exists: boolean; armed: boolean; version: bigint;
  hasPending: boolean; pendingDisarm: boolean; pendingRule: RuleT; pendingRigidity: number; pendingReadyAt: bigint;
};

/// Every market for the connected account: position risk, rule state, slicer track.
export function usePortfolio() {
  const { address } = useAccount();
  const user = (address ?? "0x0000000000000000000000000000000000000000") as Address;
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
    track: q.data?.[i * 3 + 2]?.result as { cutNotional: bigint; stepsToday: number; lastSliceAt: bigint } | undefined,
  }));
  return { rows, isLoading: q.isLoading, refetch: q.refetch };
}

export function useFeeBalance() {
  const { address } = useAccount();
  const q = useReadContracts({
    contracts: [
      { address: addr.FeeEscrow!, abi: feeEscrowAbi, functionName: "balanceOf", args: [address!] },
      { address: addr.FeeEscrow!, abi: feeEscrowAbi, functionName: "feePerAction" },
    ] as never[],
    query: { enabled: Boolean(address && addr.FeeEscrow) },
  });
  return { balance: q.data?.[0]?.result as bigint | undefined, fee: q.data?.[1]?.result as bigint | undefined, refetch: q.refetch };
}
