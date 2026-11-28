#!/usr/bin/env bash
# Deploys Vexlon to Elysium testnet (99801) and writes deployments/elysium-testnet-99801.json.
# Key comes from contracts/.env.deploy.local (gitignored): DEPLOY_PRIVATE_KEY=0x...
# Optional: USDC_ADDRESS=0x... (full address). Empty = a 6-decimal test USDC is deployed.
set -euo pipefail
cd "$(dirname "$0")"
set -a; source .env.deploy.local; set +a
RPC=https://testnet-rpc.elysium.kinetiq.xyz
[ "$(cast chain-id --rpc-url $RPC)" = "99801" ] || { echo "RPC bukan 99801"; exit 1; }
echo "deployer $(cast wallet address --private-key "$DEPLOY_PRIVATE_KEY") saldo $(cast balance "$(cast wallet address --private-key "$DEPLOY_PRIVATE_KEY")" --ether --rpc-url $RPC) HYPE"
forge script script/DeployTestnet.s.sol --rpc-url $RPC --private-key "$DEPLOY_PRIVATE_KEY" --broadcast --slow
cd .. && node scripts/sync-abi.mjs
