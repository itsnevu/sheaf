export function usd(v: bigint, digits = 2): string {
  const neg = v < 0n;
  const a = neg ? -v : v;
  const n = Number(a) / 1e6;
  return `${neg ? "-" : ""}${n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })} USDC`;
}

export function px(v: bigint): string {
  return (Number(v) / 1e8).toLocaleString("en-US", { maximumFractionDigits: 4 });
}

export function size(v: bigint): string {
  return (Number(v) / 1e8).toLocaleString("en-US", { maximumFractionDigits: 6 });
}

export function pct(bps: bigint | number): string {
  return `${(Number(bps) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;
}

export function short(a?: string): string {
  return a ? `${a.slice(0, 6)}...${a.slice(-4)}` : "-";
}

export function time(ts: number): string {
  return new Date(ts * 1000).toLocaleString("en-US");
}
