#!/usr/bin/env bash
# Upload release/auto-chess-server/* to the service's staging-v3/ directory first.
# Only the v3 unit is restarted. v2 clients keep their old port, unit and ledger.
set -euo pipefail
root=/opt/kysol/jianghu-auto-chess
stage="$root/staging-v3"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
release="$root/versions/$stamp"
unit=/etc/systemd/system/jyx3-auto-chess-v3.service
base=http://127.0.0.1:8798/api/jyx3-auto-chess/v3
install -d -m 0755 "$release" "$root/steam-runtime"
for item in server.mjs rules.json rooms.mjs steam.mjs ledger.mjs tactics.mjs steam-auth.py libsteam_api.so; do
  install -m 0644 "$stage/$item" "$release/$item"
done
cd "$root/steam-runtime"
if ! echo '3e32119f473cb9c2615e1b282da8498b9986378e8b71537a4aed9f77e7b797e0  steamclient.so' | sha256sum -c --status; then
  curl --proto '=https' -fsS --retry 2 --max-time 120 -o bins.zip \
    https://client-update.akamai.steamstatic.com/steamcmd_bins_linux.zip.436e41ab00db49835f88d53b537b00c3fc2856fd
  echo 'd9ecd48d7943dbeaafcfafbdef3307a57e4f31188885c371a2e817a6b708620f  bins.zip' | sha256sum -c -
  python3 - <<'PY'
import pathlib, zipfile
with zipfile.ZipFile('bins.zip') as z:
    for file in ('steamclient.so', 'libtier0_s.so', 'libvstdlib_s.so', 'crashhandler.so'):
        pathlib.Path(file).write_bytes(z.read('linux64/' + file))
PY
fi
for so in steamclient.so libtier0_s.so libvstdlib_s.so crashhandler.so; do
  ln -s "$root/steam-runtime/$so" "$release/$so"
done
cd "$release"
node --check server.mjs
node --check rooms.mjs
node --check ledger.mjs
node --input-type=module -e "import { DatabaseSync } from 'node:sqlite'; new DatabaseSync(':memory:').close()"
node --check tactics.mjs
node --input-type=module -e "import fs from 'node:fs'; import {createTactics} from './tactics.mjs'; const e=createTactics(JSON.parse(fs.readFileSync('rules.json'))); const p={team:[{characterId:e.market.ids[0],stars:1}]}; if (!e.fight(p,p,42).playback.frames.length) process.exit(1);"
if [ -f "$unit" ]; then cp -p "$unit" "$release/previous.service"; fi
cat > "$release/jyx3-auto-chess-v3.service" <<UNIT
[Unit]
Description=JYX3 Jianghu Auto Chess v3 authority
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
DynamicUser=yes
StateDirectory=jyx3-auto-chess-v3
StateDirectoryMode=0700
WorkingDirectory=$release
Environment=HOME=/var/lib/jyx3-auto-chess-v3
Environment=NODE_ENV=production
Environment=PORT=8798
Environment=JYX3_AUTOCHESS_DATA=/var/lib/jyx3-auto-chess-v3/rooms.json
Environment=JYX3_AUTOCHESS_PREFIX=/api/jyx3-auto-chess/v3
Environment=JYX3_STEAM_VERIFIER=$release/steam-auth.py
ExecStart=/usr/bin/node $release/server.mjs
Restart=on-failure
RestartSec=3
TimeoutStopSec=15
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
UMask=0077
LimitNOFILE=4096

[Install]
WantedBy=multi-user.target
UNIT
systemd-analyze verify "$release/jyx3-auto-chess-v3.service"
rollback() {
  if [ -f "$release/previous.service" ]; then
    install -m 0644 "$release/previous.service" "$unit"
    systemctl daemon-reload
    systemctl restart jyx3-auto-chess-v3.service
  else
    systemctl disable --now jyx3-auto-chess-v3.service
  fi
}
trap rollback ERR
install -m 0644 "$release/jyx3-auto-chess-v3.service" "$unit"
systemctl daemon-reload
systemctl enable jyx3-auto-chess-v3.service
systemctl restart jyx3-auto-chess-v3.service
ready=false
for i in $(seq 1 50); do
  if curl -fsS --max-time 3 "$base/health" 2>/dev/null | grep -q '"protocol":"jianghu-auto-chess/v3".*"steamReady":true'; then
    ready=true
    break
  fi
  sleep 1
done
test "$ready" = true
curl -fsS "$base/health"
echo
echo "Verified $release"
trap - ERR
