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
# A trusted upload supplies the expected digest separately from the package.
# Verify the staged bytes before running any staged JavaScript or Python.
exec 9>"$root/.deploy-v3.lock"
flock -n 9
[[ "${JYX3_SERVER_MANIFEST_SHA256:-}" =~ ^[0-9a-f]{64}$ ]] || { echo 'Expected manifest digest required' >&2; exit 1; }
install -d -m 0755 "$root/versions"
mkdir -m 0755 "$release"
cd "$release"
files=(server.mjs rules.json rooms.mjs steam.mjs ledger.mjs tactics.mjs steam-auth.py)
for item in "${files[@]}" libsteam_api.so SHA256SUMS.txt; do
  test -f "$stage/$item" && test ! -L "$stage/$item" || exit 1
  install -m 0644 "$stage/$item" "$release/$item"
done
echo "$JYX3_SERVER_MANIFEST_SHA256  SHA256SUMS.txt" | sha256sum -c -
sha256sum "${files[@]}" | cmp - SHA256SUMS.txt
echo '6b5b7b260ff925b216dfb3643131c4da9d6a5ddd8c5c8f44beed85ac09be62a4  libsteam_api.so' | sha256sum -c -
cat > runtime.sha256 <<'CHECKSUMS'
3e32119f473cb9c2615e1b282da8498b9986378e8b71537a4aed9f77e7b797e0  steamclient.so
8d0622e0ecd9a7c853e0dba0fcc707df34d4876f5ae7a2296ced596e4269931e  libtier0_s.so
642875157a7aa15dafafdf10031c5252bc70a758a90665ad72c69197c0caff47  libvstdlib_s.so
64a84eea55f7880386259f82df4f3febd333920014e603288eac016b928d08a2  crashhandler.so
CHECKSUMS
# Keep v2 and past releases unchanged, including on a cache miss.
if (cd "$root/steam-runtime" && sha256sum --status -c "$release/runtime.sha256"); then
  for so in steamclient.so libtier0_s.so libvstdlib_s.so crashhandler.so; do
    install -m 0644 "$root/steam-runtime/$so" "$release/$so"
  done
else
  curl --proto '=https' -fsS --retry 2 --max-time 120 -o bins.zip \
    https://client-update.akamai.steamstatic.com/steamcmd_bins_linux.zip.436e41ab00db49835f88d53b537b00c3fc2856fd
  echo 'd9ecd48d7943dbeaafcfafbdef3307a57e4f31188885c371a2e817a6b708620f  bins.zip' | sha256sum -c -
  python3 - <<'PY'
import pathlib, zipfile
with zipfile.ZipFile('bins.zip') as z:
    for file in ('steamclient.so', 'libtier0_s.so', 'libvstdlib_s.so', 'crashhandler.so'):
        pathlib.Path(file).write_bytes(z.read('linux64/' + file))
        pathlib.Path(file).chmod(0o644)
PY
  rm -f -- bins.zip
fi
sha256sum -c runtime.sha256
node --check steam.mjs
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
Environment=JYX3_TRUST_LOCAL_PROXY=1
Environment=JYX3_AUTOCHESS_DATA=/var/lib/jyx3-auto-chess-v3/rooms.json
Environment=JYX3_AUTOCHESS_PREFIX=/api/jyx3-auto-chess/v3
Environment=JYX3_STEAM_VERIFIER=$release/steam-auth.py
ExecStart=/usr/bin/node $release/server.mjs
Restart=on-failure
RestartSec=3
TimeoutStopSec=30
NoNewPrivileges=true
PrivateTmp=true
PrivateDevices=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectKernelLogs=true
ProtectControlGroups=true
ProtectClock=true
RestrictRealtime=true
RestrictSUIDSGID=true
RestrictNamespaces=true
LockPersonality=true
CapabilityBoundingSet=
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK
LimitCORE=0
MemoryHigh=1536M
MemoryMax=2G
TasksMax=192
ProtectSystem=strict
ProtectHome=true
UMask=0077
LimitNOFILE=4096

[Install]
WantedBy=multi-user.target
UNIT
systemd-analyze verify "$release/jyx3-auto-chess-v3.service"
wait_ready() {
  for i in $(seq 1 50); do
    if curl -fsS --max-time 3 "$base/health" 2>/dev/null | grep -q '"protocol":"jianghu-auto-chess/v3".*"steamReady":true'; then
      return 0
    fi
    sleep 1
  done
  return 1
}
rollback() {
  trap - ERR
  if [ -f "$release/previous.service" ]; then
    install -m 0644 "$release/previous.service" "$unit"
    systemctl daemon-reload
    systemctl restart jyx3-auto-chess-v3.service
    wait_ready || echo "Previous service not ready" >&2
  else
    systemctl disable --now jyx3-auto-chess-v3.service
  fi
}
# Check the ledger just before switching, including Steam waiting rooms.
if [ -f /var/lib/jyx3-auto-chess-v3/rooms.json.sqlite ]; then
  node --no-warnings --input-type=module <<'CHECK'
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync('/var/lib/jyx3-auto-chess-v3/rooms.json.sqlite', {readOnly:true});
db.exec('PRAGMA busy_timeout = 3000');
if (db.prepare('PRAGMA user_version').get().user_version !== 3) throw Error('Unexpected ledger version');
const { active } = db.prepare("SELECT count(*) active FROM rooms WHERE json_extract(payload,'$.phase') IS NOT 'finished'").get();
db.close();
if (active !== 0) throw Error('Ledger not ready for update');
CHECK
fi
trap rollback ERR
install -m 0644 "$release/jyx3-auto-chess-v3.service" "$unit"
systemctl daemon-reload
systemctl enable jyx3-auto-chess-v3.service
systemctl restart jyx3-auto-chess-v3.service
wait_ready
curl -fsS "$base/health"
echo
echo "Verified $release"
trap - ERR
