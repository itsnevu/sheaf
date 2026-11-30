#!/usr/bin/env bash
# Opens a small ETH-PERP long on your own VexlonVault, so the app has a live position to show.
# The owner signs; nothing else can. One IOC buy, 1% above mid, at least 10 USD notional (the HyperCore minimum).
#
#   OWNER_PRIVATE_KEY=0x... bash scripts/open-test-position.sh            # dry run: prints the order
#   OWNER_PRIVATE_KEY=0x... bash scripts/open-test-position.sh --send     # sends it
# Optional: SZ (ETH, default 0.0080), ASSET (default 1 = ETH), COIN (default ETH)
set -euo pipefail
export PATH="$HOME/.foundry/bin:$PATH"
RPC=https://rpc.hyperliquid.xyz/evm
ROOT=$(cd "$(dirname "$0")/.." && pwd)
SZ=${SZ:-0.0080}; ASSET=${ASSET:-1}; COIN=${COIN:-ETH}

[ -n "${OWNER_PRIVATE_KEY:-}" ] || { echo "STOP: set OWNER_PRIVATE_KEY (the wallet that owns the vault)"; exit 1; }
OWNER=$(cast wallet address --private-key "$OWNER_PRIVATE_KEY")
FACTORY=$(cd "$ROOT" && node -e "console.log(require('./src/lib/deployment.json').VaultFactory)")
VAULT=$(cast call "$FACTORY" 'vaultOf(address)(address)' "$OWNER" --rpc-url $RPC)
[ "$VAULT" != "0x0000000000000000000000000000000000000000" ] || { echo "STOP: $OWNER has no vault"; exit 1; }

MID=$(curl -s https://api.hyperliquid.xyz/info -H 'content-type: application/json' -d '{"type":"allMids"}' | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s)['$COIN']))")
# 1% above mid, whole dollars (valid tick for ETH), then scaled by 1e8 as CoreWriter expects
PX=$(node -e "console.log(Math.ceil($MID*1.01))")
PX8=$(node -e "console.log((BigInt($PX)*10n**8n).toString())")
SZ8=$(node -e "console.log(Math.round($SZ*1e8).toString())")
HEADER=$(cast call "$VAULT" 'LIMIT_ORDER_HEADER()(bytes4)' --rpc-url $RPC)
BODY=$(cast abi-encode 'f(uint32,bool,uint64,uint64,bool,uint8,uint128)' "$ASSET" true "$PX8" "$SZ8" false 3 0)
ACTION="${HEADER}${BODY#0x}"

echo "owner  $OWNER"
echo "vault  $VAULT"
echo "order  BUY $SZ $COIN-PERP, IOC, limit $PX (mid $MID), not reduce-only"
if [ "${1:-}" != "--send" ]; then echo "dry run: add --send to place it"; exit 0; fi
cast send "$VAULT" 'coreAction(bytes)' "$ACTION" --private-key "$OWNER_PRIVATE_KEY" --rpc-url $RPC
echo "sent. Check: curl -s https://api.hyperliquid.xyz/info -H 'content-type: application/json' -d '{\"type\":\"clearinghouseState\",\"user\":\"$VAULT\"}'"
