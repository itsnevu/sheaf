"use client";

import { useQuery } from "@tanstack/react-query";
import { useAccount, usePublicClient } from "wagmi";
import { parseAbiItem } from "viem";
import { Gate } from "@/components/ui";
import { addr, actName, explorerTx, symbolOf } from "@/lib/config";
import { pct, px, size, time, usd } from "@/lib/format";

const EVT = parseAbiItem(
  "event ActionExecuted(address indexed user, uint32 indexed asset, uint8 indexed action, uint256 sz, uint256 px, uint256 notional, uint256 distanceBps, bytes32 ruleHash, address keeper)",
);

export default function HistoryPage() {
  return (
    <>
      <h1>Action history</h1>
      <p className="lead">Every action is recorded on-chain with the hash of the rule in force at the time.</p>
      <Gate>
        <History />
      </Gate>
    </>
  );
}

function History() {
  const { address } = useAccount();
  const client = usePublicClient();
  const q = useQuery({
    queryKey: ["history", address],
    enabled: Boolean(client && address),
    refetchInterval: 8000,
    queryFn: async () => {
      const head = await client!.getBlockNumber();
      const span = 50_000n;
      const logs = await client!.getLogs({ address: addr.Slicer, event: EVT, args: { user: address }, fromBlock: head > span ? head - span : 0n, toBlock: head });
      const blocks = new Map<bigint, number>();
      for (const l of logs) {
        if (!blocks.has(l.blockNumber!)) blocks.set(l.blockNumber!, Number((await client!.getBlock({ blockNumber: l.blockNumber! })).timestamp));
      }
      return logs.reverse().map((l) => ({ ...l.args, hash: l.transactionHash!, ts: blocks.get(l.blockNumber!)! }));
    },
  });

  const rows = q.data ?? [];
  const trims = rows.filter((r) => r.action === 2);
  const trimmed = trims.reduce((s, r) => s + (r.notional ?? 0n), 0n);

  return (
    <>
      <div className="card">
        <b>{rows.length}</b> actions recorded. Trims removed {usd(trimmed, 0)} of notional as positions neared liquidation.
      </div>
      <div className="card scroll">
        {q.isLoading ? <p className="muted">Loading...</p> : rows.length === 0 ? <p className="muted">No actions yet.</p> : (
          <table>
            <thead><tr><th>Time</th><th>Market</th><th>Action</th><th>Size</th><th>Price</th><th>Distance then</th><th>Triggered by</th><th>Tx hash</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const link = explorerTx(r.hash);
                const self = r.keeper?.toLowerCase() === address?.toLowerCase();
                return (
                  <tr key={r.hash + String(r.action)}>
                    <td>{time(r.ts)}</td>
                    <td>{symbolOf(Number(r.asset))}</td>
                    <td>{actName(Number(r.action))}</td>
                    <td>{r.sz && r.sz < 2n ** 63n ? size(r.sz) : r.action === 1 ? "-" : "all"}</td>
                    <td>{r.action === 4 && self ? "-" : px(r.px ?? 0n)}</td>
                    <td>{r.distanceBps ? pct(r.distanceBps) : "-"}</td>
                    <td>{self ? "you" : "keeper"}</td>
                    <td className="mono">{link ? <a href={link} target="_blank" rel="noreferrer">{r.hash.slice(0, 18)}...</a> : <span title={r.hash}>{r.hash.slice(0, 18)}...</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
