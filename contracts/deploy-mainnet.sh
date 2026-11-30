#!/usr/bin/env bash
# One command from a filled contracts/.env.deploy.local to a live Vexlon on HyperEVM mainnet.
#
#   contracts/deploy-mainnet.sh            # checks, asks for confirmation, deploys
#   contracts/deploy-mainnet.sh --check    # checks only, sends nothing
#
# Steps: env and balance checks -> probe.sh must say READY -> local simulation of the whole
# deploy -> big blocks on -> broadcast (one tx per big block, --slow) -> big blocks off ->
# verify the deployment on-chain -> sync ABIs -> redeploy the web app -> start the keeper on the
# VPS when KEEPER_PRIVATE_KEY is set.
set -euo pipefail
cd "$(dirname "$0")"
ROOT=$(cd .. && pwd)
export PATH="$HOME/.foundry/bin:$PATH"
RPC=https://rpc.hyperliquid.xyz/evm
OUT=deployments/hyperevm-mainnet-999.json
CHECK_ONLY=${1:-}

die() { echo "STOP: $*" >&2; exit 1; }
ok() { echo "  ok  $*"; }

[ -f .env.deploy.local ] || die "contracts/.env.deploy.local is missing"
set -a; source .env.deploy.local; set +a
[ -n "${DEPLOY_PRIVATE_KEY:-}" ] || die "DEPLOY_PRIVATE_KEY is empty in contracts/.env.deploy.local"
[ -n "${SAFE_OWNERS:-}" ] || die "SAFE_OWNERS is empty in contracts/.env.deploy.local"
if [ -f "$OUT" ]; then
  [ "${REDEPLOY:-}" = 1 ] || die "$OUT already exists: Vexlon is already deployed. Run with REDEPLOY=1 to deploy a fresh suite under the same Safe."
  export SAFE_ADDRESS=$(node -e "console.log(require('./$OUT').Safe)")
  echo "  --  redeploy: the new suite reuses Safe $SAFE_ADDRESS; the old addresses are archived"
fi

echo "== checks"
[ "$(cast chain-id --rpc-url $RPC)" = "999" ] || die "RPC is not HyperEVM mainnet (999)"
ok "chain 999"
DEPLOYER=$(cast wallet address --private-key "$DEPLOY_PRIVATE_KEY")
BAL=$(cast balance "$DEPLOYER" --rpc-url $RPC)
[ "$BAL" -ge 30000000000000000 ] || die "deployer $DEPLOYER has $(cast from-wei "$BAL") HYPE; needs at least 0.03 HYPE on HyperEVM"
ok "deployer $DEPLOYER, $(cast from-wei "$BAL") HYPE"

IFS=',' read -ra OWN <<< "$SAFE_OWNERS"
[ "${#OWN[@]}" = 3 ] || die "SAFE_OWNERS needs exactly 3 addresses"
for o in "${OWN[@]}"; do [[ "$o" =~ ^0x[0-9a-fA-F]{40}$ ]] || die "SAFE_OWNERS: '$o' is not an address"; done
[ "$(printf '%s\n' "${OWN[@],,}" | sort -u | wc -l)" = 3 ] || die "SAFE_OWNERS must be 3 different addresses"
ok "Safe owners ${OWN[*]} (2-of-3)"

ROLE=$(cd "$ROOT" && node scripts/big-blocks.mjs status | grep -o "coreRole: '[a-z]*'" | cut -d"'" -f2)
[ "$ROLE" != "missing" ] || die "deployer is not a HyperCore user yet: send $DEPLOYER about 2 USDC on HyperCore (needed to switch to big blocks)"
ok "deployer is a HyperCore user ($ROLE)"

if [ -n "${KEEPER_PRIVATE_KEY:-}" ]; then
  KEEPER=$(cast wallet address --private-key "$KEEPER_PRIVATE_KEY")
  [ "$KEEPER" != "$DEPLOYER" ] || die "use a different key for the keeper than for the deployer"
  KBAL=$(cast balance "$KEEPER" --rpc-url $RPC)
  [ "$KBAL" -ge 50000000000000000 ] || die "keeper $KEEPER has $(cast from-wei "$KBAL") HYPE; needs at least 0.05 HYPE"
  ok "keeper $KEEPER, $(cast from-wei "$KBAL") HYPE"
else
  echo "  --  no KEEPER_PRIVATE_KEY: contracts and web only, no keeper"
fi

bash script/probe.sh >/dev/null || die "probe.sh is not READY, see MAINNET_STATUS.md"
ok "probe READY (USDC, Safe, read precompiles, CoreWriter)"

echo "== simulation"
forge build >/dev/null
SIM=$(SAFE_OWNERS="$SAFE_OWNERS" SAFE_ADDRESS="${SAFE_ADDRESS:-}" forge script script/DeployMainnet.s.sol --rpc-url $RPC --sender "$DEPLOYER" 2>&1) \
  || { echo "$SIM" | tail -20; die "simulation failed"; }
echo "$SIM" | grep -E "Estimated total gas|Estimated amount" | sed 's/^/  /'
ok "the whole deploy simulates cleanly against live mainnet state"

if [ "$CHECK_ONLY" = "--check" ]; then echo "== --check: everything is ready, nothing was sent"; exit 0; fi

echo
echo "This deploys Vexlon to HyperEVM MAINNET from $DEPLOYER. Admin: a new 2-of-3 Safe of"
echo "  ${OWN[*]}"
echo "behind a 48h timelock. Contracts are immutable. Not independently audited."
read -r -p "Type DEPLOY to continue: " ANSWER
[ "$ANSWER" = "DEPLOY" ] || die "cancelled"

if [ -f "$OUT" ]; then
  mkdir -p deployments/archive
  mv "$OUT" "deployments/archive/hyperevm-mainnet-999-$(date -u +%Y%m%d%H%M%S).json"
fi

echo "== big blocks on"
(cd "$ROOT" && node scripts/big-blocks.mjs on)
trap '(cd "$ROOT" && node scripts/big-blocks.mjs off) || echo "WARN: switch big blocks off by hand: node scripts/big-blocks.mjs off"' EXIT
sleep 5

echo "== broadcast (about one transaction per minute, ~25 minutes)"
SAFE_OWNERS="$SAFE_OWNERS" SAFE_ADDRESS="${SAFE_ADDRESS:-}" forge script script/DeployMainnet.s.sol --rpc-url $RPC \
  --private-key "$DEPLOY_PRIVATE_KEY" --broadcast --slow --with-gas-price 1gwei --priority-gas-price 0.1gwei
[ -f "$OUT" ] || die "broadcast finished without writing $OUT; check broadcast/DeployMainnet.s.sol/999/run-latest.json"

echo "== verify on-chain"
j() { node -e "console.log(require('./$OUT')['$1'])"; }
for c in Safe VexlonTimelock HealthSourceReal OrderSinkReal VaultFactory MarketRegistry Rules Permission HealthSource OrderSink FeeEscrow RiskScore Slicer; do
  [ "$(cast code "$(j $c)" --rpc-url $RPC)" != "0x" ] || die "$c at $(j $c) has no code"
done
[ "$(cast call "$(j OrderSink)" 'slicer()(address)' --rpc-url $RPC)" = "$(j Slicer)" ] || die "OrderSink is not bound to the Slicer"
[ "$(cast call "$(j OrderSinkReal)" 'factory()(address)' --rpc-url $RPC)" = "$(j VaultFactory)" ] || die "OrderSinkReal is not bound to the VaultFactory"
[ "$(cast call "$(j MarketRegistry)" 'admin()(address)' --rpc-url $RPC)" = "$(j VexlonTimelock)" ] || die "MarketRegistry admin is not the timelock"
[ "$(cast call "$(j VexlonTimelock)" 'owner()(address)' --rpc-url $RPC)" = "$(j Safe)" ] || die "timelock owner is not the Safe"
[ "$(cast call "$(j Safe)" 'getThreshold()(uint256)' --rpc-url $RPC)" = "2" ] || die "Safe threshold is not 2"
ok "13 contracts with code, every binding and the admin chain checked"

echo "== web"
cd "$ROOT"
npm run abi >/dev/null
bash deploy/deploy.sh | tail -1

if [ -n "${KEEPER_PRIVATE_KEY:-}" ]; then
  echo "== keeper"
  printf 'KEEPER_PRIVATE_KEY=%s\n' "$KEEPER_PRIVATE_KEY" | ssh "${VPS:-vps}" 'umask 077; mkdir -p /opt/vexlon/shared && cat > /opt/vexlon/shared/keeper.env && chown -R vexlon:vexlon /opt/vexlon/shared && chmod 600 /opt/vexlon/shared/keeper.env'
  bash deploy/deploy.sh | tail -1  # restarts web and starts the keeper from the same build
fi

echo
echo "DONE. Addresses: contracts/$OUT"
echo "Commit contracts/$OUT, src/lib/deployment.json and the broadcast log."
