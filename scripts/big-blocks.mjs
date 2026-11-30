// Switches an address's HyperEVM transactions to big blocks (30M gas, about one a minute) or back
// to small blocks, with the HyperCore action {"type":"evmUserModify","usingBigBlocks":bool}.
// The suite's largest contract (Slicer) does not fit a small block, so the mainnet deploy turns
// this on before broadcasting and off afterwards.
//
//   DEPLOY_PRIVATE_KEY=0x... node scripts/big-blocks.mjs on|off|status
//
// Signed the way Hyperliquid's own SDKs sign an L1 action: keccak256(msgpack(action) ||
// nonce as uint64 big-endian || 0x00 for "no vault"), wrapped in an EIP-712 "Agent"
// {source: "a", connectionId} on domain {name: "Exchange", version: "1", chainId: 1337}. // check-copy: allow (protocol name)
// The address must already be a HyperCore user (it has received USDC on HyperCore).
import { privateKeyToAccount } from "viem/accounts";
import { keccak256, concat, toHex, numberToHex, parseSignature } from "viem";

const API = process.env.HL_API ?? "https://api.hyperliquid.xyz";
const mode = process.argv[2];
const key = process.env.DEPLOY_PRIVATE_KEY;
if (!key) throw new Error("DEPLOY_PRIVATE_KEY is empty");
const account = privateKeyToAccount(key);

async function info(body) {
  const r = await fetch(`${API}/info`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`info ${r.status}: ${await r.text()}`);
  return r.json();
}

// msgpack for the one action shape we send: a 2-entry map of short strings and a bool.
const str = (s) => { const b = new TextEncoder().encode(s); if (b.length > 31) throw new Error("fixstr only"); return concat([toHex(0xa0 | b.length, { size: 1 }), toHex(b)]); };
const packAction = (on) => concat(["0x82", str("type"), str("evmUserModify"), str("usingBigBlocks"), on ? "0xc3" : "0xc2"]);

async function set(on) {
  const nonce = Date.now();
  const connectionId = keccak256(concat([packAction(on), numberToHex(nonce, { size: 8 }), "0x00"]));
  const signature = await account.signTypedData({
    domain: { name: "Exchange", version: "1", chainId: 1337, verifyingContract: "0x0000000000000000000000000000000000000000" }, // check-copy: allow (EIP-712 domain)
    types: { Agent: [{ name: "source", type: "string" }, { name: "connectionId", type: "bytes32" }] },
    primaryType: "Agent",
    message: { source: "a", connectionId },
  });
  const { r, s, v } = parseSignature(signature);
  const res = await fetch(`${API}/exchange`, { // check-copy: allow (API path)
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: { type: "evmUserModify", usingBigBlocks: on }, nonce, signature: { r, s, v: Number(v) } }),
  });
  const out = await res.json().catch(async () => ({ status: "err", response: await res.text() }));
  if (out.status !== "ok") throw new Error(`evmUserModify refused: ${JSON.stringify(out.response ?? out)}`);
}

async function status() {
  const role = await info({ type: "userRole", user: account.address }).catch(() => null);
  return { address: account.address, coreRole: role?.role ?? "unknown" };
}

if (mode === "status") {
  console.log(await status());
} else if (mode === "on" || mode === "off") {
  const st = await status();
  if (st.coreRole === "missing") {
    throw new Error(`${account.address} is not a HyperCore user yet. Send it a little USDC on HyperCore first (for example 2 USDC from your Hyperliquid account).`);
  }
  await set(mode === "on");
  console.log(`big blocks ${mode} for ${account.address}`);
} else {
  console.error("usage: node scripts/big-blocks.mjs on|off|status");
  process.exit(1);
}
