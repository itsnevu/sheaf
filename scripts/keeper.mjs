// Vexlon keeper. Watches armed positions and calls one slice at a time.
// It can only trigger the actions a user's own grant allows, under that user's locked rule. It
// cannot move funds, change rules or open positions. If it stops, positions are simply no longer
// watched. On mainnet each user is a VexlonVault address.
//
//   KEEPER_PRIVATE_KEY=0x... node scripts/keeper.mjs
// Optional: RPC_URL, INTERVAL_MS (default 15000), DEPLOYMENT (default src/lib/deployment.json),
// USERS (comma list instead of discovering armed users from Armed events), LOG_CHUNK (blocks per
// getLogs call, default 1000).
import { createPublicClient, createWalletClient, http, parseAbiItem, defineChain, formatEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { readFileSync, existsSync } from "node:fs";

const depPath = process.env.DEPLOYMENT ?? "src/lib/deployment.json";
if (!existsSync(depPath)) throw new Error(`no deployment at ${depPath}`);
const dep = JSON.parse(readFileSync(depPath, "utf8"));
if (!dep.Slicer || !dep.Rules) throw new Error(`${depPath} has no Slicer/Rules: deploy the contracts and run npm run abi first`);
const { Slicer: slicerAbi, Rules: rulesAbi } = JSON.parse(readFileSync(new URL("./keeper-abi.json", import.meta.url), "utf8"));

const rpc = process.env.RPC_URL ?? "https://rpc.hyperliquid.xyz/evm";
const chain = defineChain({ id: 999, name: "HyperEVM", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: [rpc] } } });
const pub = createPublicClient({ chain, transport: http(rpc) });
const key = process.env.KEEPER_PRIVATE_KEY;
if (!key) throw new Error("KEEPER_PRIVATE_KEY is empty");
const account = privateKeyToAccount(key);
const wallet = createWalletClient({ chain, transport: http(rpc), account });
const interval = Number(process.env.INTERVAL_MS ?? 15000);
const chunk = BigInt(process.env.LOG_CHUNK ?? 1000);
const ARMED = parseAbiItem("event Armed(address indexed user, uint32 indexed asset, bytes32 ruleHash)");

// Armed (user, asset) pairs, discovered incrementally from the deploy block onwards.
const seen = new Map();
let cursor = BigInt(process.env.FROM_BLOCK ?? dep.startBlock ?? 0);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The public RPC rate-limits bursts, so chunks are spaced and a limited call is retried with
// backoff. The cursor only moves past a chunk once it was read, so nothing is skipped.
async function scan() {
  const head = await pub.getBlockNumber();
  while (cursor <= head) {
    const to = cursor + chunk - 1n > head ? head : cursor + chunk - 1n;
    let logs;
    for (let attempt = 0; ; attempt++) {
      try {
        logs = await pub.getLogs({ address: dep.Rules, event: ARMED, fromBlock: cursor, toBlock: to });
        break;
      } catch (e) {
        if (attempt >= 5) throw e;
        await sleep(2000 * 2 ** attempt);
      }
    }
    for (const l of logs) seen.set(`${l.args.user}-${l.args.asset}`, [l.args.user, l.args.asset]);
    cursor = to + 1n;
    await sleep(250);
  }
}

async function targets() {
  if (process.env.USERS) {
    const out = [];
    for (const u of process.env.USERS.split(",")) {
      const assets = await pub.readContract({ address: dep.Rules, abi: rulesAbi, functionName: "assetsOf", args: [u] });
      for (const a of assets) out.push([u, a]);
    }
    return out;
  }
  await scan();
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
    return false; // not triggered, paced, capped, no fee, not permitted: all mean "do nothing"
  }
}

async function tick() {
  const bal = await pub.getBalance({ address: account.address });
  if (bal < 10n ** 16n) console.warn(new Date().toISOString(), `low gas: ${formatEther(bal)} HYPE on ${account.address}`);
  for (const [user, asset] of await targets()) {
    // a due hedge leg is closed first, even when the rule was disarmed
    const due = await pub.readContract({ address: dep.Slicer, abi: slicerAbi, functionName: "unhedgeDue", args: [user, asset] }).catch(() => false);
    if (due && (await tryCall("unhedge", user, asset))) continue;
    const armed = await pub.readContract({ address: dep.Rules, abi: rulesAbi, functionName: "isArmed", args: [user, asset] });
    if (!armed) continue;
    // then the heaviest rung; each call is one paced slice
    if (await tryCall("autoFlatten", user, asset)) continue;
    if (await tryCall("hedge", user, asset)) continue;
    if (await tryCall("trim", user, asset)) continue;
    await tryCall("alert", user, asset);
  }
}

console.log("keeper", account.address, "slicer", dep.Slicer, "from block", cursor.toString());
for (;;) {
  await tick().catch((e) => console.error(new Date().toISOString(), "tick", e.shortMessage ?? e.message));
  await new Promise((r) => setTimeout(r, interval));
}
