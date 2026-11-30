#!/usr/bin/env bash
# Deploys the Vexlon web app to the shared VPS (ssh alias `vps`, see ~/.ssh/config).
#   deploy/deploy.sh
# Packs the working tree (web app only: no contracts/, lancefield/ or video/), uploads it to
# /opt/vexlon/builds/<id>, builds it there as user `vexlon`, switches /opt/vexlon/current,
# reloads pm2 (vexlon-web on 127.0.0.1:3300), restarts the keeper when /opt/vexlon/shared/keeper.env exists, and installs deploy/vexlon.caddy with a caddy reload.
set -euo pipefail
cd "$(dirname "$0")/.."
HOST=${VPS:-vps}
ID="$(git rev-parse --short HEAD)-$(date -u +%Y%m%d%H%M%S)"
TAR=$(mktemp -t vexlon.XXXXXX).tgz

git ls-files --cached --others --exclude-standard \
  | grep -vE '^(contracts|lancefield|video|deploy)/' \
  | tar -czf "$TAR" -T -
echo "packed $(du -h "$TAR" | cut -f1) as $ID"

scp -q "$TAR" "$HOST:/tmp/vexlon-$ID.tgz"
scp -q deploy/vexlon.caddy "$HOST:/tmp/vexlon.caddy"
rm -f "$TAR"

ssh "$HOST" ID="$ID" bash -s <<'REMOTE'
set -euo pipefail
id vexlon >/dev/null 2>&1 || useradd -r -m -d /home/vexlon -s /bin/bash vexlon
B=/opt/vexlon/builds/$ID
mkdir -p "$B"
tar -xzf "/tmp/vexlon-$ID.tgz" -C "$B"
rm -f "/tmp/vexlon-$ID.tgz"
chown -R vexlon:vexlon /opt/vexlon

su - vexlon -c "cd $B && npm ci --no-audit --no-fund --loglevel=error && npm run build"
ln -sfn "$B" /opt/vexlon/current
chown -h vexlon:vexlon /opt/vexlon/current

# restart from the new build's real path (a reload would keep the old cwd)
su - vexlon -c "pm2 delete vexlon-web >/dev/null 2>&1 || true; cd $B \
  && pm2 start node_modules/next/dist/bin/next --name vexlon-web -- start -p 3300 -H 127.0.0.1 && pm2 save"
# keeper: only when its key is on the server and the contracts are deployed
if [ -f /opt/vexlon/shared/keeper.env ] && grep -q '"Slicer"' "$B/src/lib/deployment.json"; then
  su - vexlon -c "pm2 delete vexlon-keeper >/dev/null 2>&1 || true; cd $B \
    && pm2 start scripts/keeper.mjs --name vexlon-keeper --node-args='--env-file=/opt/vexlon/shared/keeper.env' && pm2 save"
fi
[ -f /etc/systemd/system/pm2-vexlon.service ] || pm2 startup systemd -u vexlon --hp /home/vexlon >/dev/null

install -m 644 /tmp/vexlon.caddy /etc/caddy/sites/vexlon.caddy
rm -f /tmp/vexlon.caddy
caddy validate --config /etc/caddy/Caddyfile >/dev/null
systemctl reload caddy

# keep the three newest builds
ls -1dt /opt/vexlon/builds/* | tail -n +4 | xargs -r rm -rf
sleep 3
curl -fsS -o /dev/null -w "local check: HTTP %{http_code}\n" http://127.0.0.1:3300/
REMOTE
