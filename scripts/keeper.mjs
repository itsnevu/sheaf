// Vexlon keeper. Watches armed positions and calls one slice at a time.
// It can only trigger alert / trim / flatten for users who granted it a scope. It cannot move
// funds, change rules or open positions. If it stops, positions are simply no longer watched.
//
//   KEEPER_PRIVATE_KEY=0x... node scripts/keeper.mjs
// Optional: RPC_URL, INTERVAL_MS (default 15000), USERS (comma list; default: discovered
// from RuleSet events).
import { createPublicClient, createWalletClient, http, parseAbiItem, defineChain } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { readFileSync } from "node:fs";

const dep = JSON.parse(readFileSync("contracts/deployments/elysium-testnet-99801.json", "utf8"));
const slicerAbi = JSON.parse(readFileSync("contracts/out/Slicer.sol/Slicer.json", "utf8")).abi;
const rulesAbi = JSON.parse(readFileSync("contracts/out/Rules.sol/Rules.json", "utf8")).abi;

const rpc = process.env.RPC_URL ?? "https://testnet-rpc.elysium.kinetiq.xyz";
const chain = defineChain({ id: 99801, name: "Elysium Testnet", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: [rpc] } } });
const pub = createPublicClient({ chain, transport: http(rpc) });
const key = process.env.KEEPER_PRIVATE_KEY;
if (!key) throw new Error("KEEPER_PRIVATE_KEY kosong");
const account = privateKeyToAccount(key);
const wallet = createWalletClient({ chain, transport: http(rpc), account });
const interval = Number(process.env.INTERVAL_MS ?? 15000);

async function targets() {
  if (process.env.USERS) {
    const users = process.env.USERS.split(",");
    const out = [];
    for (const u of users) {
      const assets = await pub.readContract({ address: dep.Rules, abi: rulesAbi, functionName: "assetsOf", args: [u] });
      for (const a of assets) out.push([u, a]);
    }
    return out;
  }
  const logs = await pub.getLogs({
    address: dep.Rules,
    event: parseAbiItem("event Armed(address indexed user, uint32 indexed asset, bytes32 ruleHash)"),
    fromBlock: BigInt(process.env.FROM_BLOCK ?? 0),
  });
  const seen = new Map();
  for (const l of logs) seen.set(`${l.args.user}-${l.args.asset}`, [l.args.user, l.args.asset]);
  return [...seen.values()];
}

async function tryCall(fn, user, asset) {
  try {
    const { result, request } = await pub.simulateContract({ address: dep.Slicer, abi: slicerAbi, functionName: fn, args: [user, asset], account });
    if (!result) return false;
    const hash = await wallet.writeContract(request);
    await pub.waitForTransactionReceipt({ hash });
    console.log(new Date().toISOString(), fn, user, asset, hash);
    return true;
  } catch {
    return false; // not triggered, paced, capped, stale data, no fee: all mean "do nothing"
  }
}

async function tick() {
  for (const [user, asset] of await targets()) {
    const armed = await pub.readContract({ address: dep.Rules, abi: rulesAbi, functionName: "isArmed", args: [user, asset] });
    if (!armed) continue;
    // heaviest rung first; each call is one paced slice
    if (await tryCall("autoFlatten", user, asset)) continue;
    if (await tryCall("trim", user, asset)) continue;
    await tryCall("alert", user, asset);
  }
}

console.log("keeper", account.address, "slicer", dep.Slicer);
for (;;) {
  await tick().catch((e) => console.error("tick", e.shortMessage ?? e.message));
  await new Promise((r) => setTimeout(r, interval));
}
