// Fails when banned claims, emoji, or the old project name appear in source or docs.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const roots = ["src", "contracts/src", "contracts/test", "contracts/script", "scripts", "README.md", "AUDIT_SCOPE.md", "GRANT.md", "BUILD_LOG.md", "MAINNET_STATUS.md", "WHITEPAPER.md"].filter((p) => { try { statSync(p); return true; } catch { return false; } });
const banned = [
  /nggak bisa likuidasi/i, /tidak bisa dilikuidasi/i, /untung dijamin/i, /\bgratis\b/i,
  /cuma bisa di elysium/i, /can(no|'?)t be liquidated/i, /no liquidation risk/i, /never (get )?liquidated/i, /guaranteed profit/i, /profit guaranteed/i, /\bfree\b(?! margin)/i, /only on elysium/i, /1000x/i, /\bexchange\b/i, /\bvenue\b/i, /\bdex\b/i,
  new RegExp("r" + "aqio", "i"),
];
const CODE_OK = [String(/\bfree\b(?! margin)/i), String(/\bdex\b/i)];
const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}]/u;
const allowLine = /check-copy: allow/;

const files = [];
const walk = (p) => {
  if (statSync(p).isDirectory()) {
    for (const f of readdirSync(p)) if (!["node_modules", "out", "cache", "lib"].includes(f)) walk(join(p, f));
  } else if (/\.(tsx?|mjs|sol|md|css|json)$/.test(p) && !p.endsWith("abi.ts") && !p.endsWith("keeper-abi.json")) files.push(p);
};
roots.forEach(walk);

let bad = 0;
for (const f of files) {
  readFileSync(f, "utf8").split("\n").forEach((line, i) => {
    if (allowLine.test(line) || f.endsWith("check-copy.mjs")) return;
    for (const b of banned) {
      // Solidity identifiers like `free` (free margin) and the L1Read `dex` argument are code, not copy
      if (f.endsWith(".sol") && CODE_OK.includes(String(b))) continue;
      if (b.test(line)) { console.error(`${f}:${i + 1} banned: ${b}`); bad++; }
    }
    if (emoji.test(line)) { console.error(`${f}:${i + 1} emoji`); bad++; }
  });
}
if (bad) process.exit(1);
console.log(`copy ok (${files.length} files)`);
