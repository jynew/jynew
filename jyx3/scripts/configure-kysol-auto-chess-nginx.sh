#!/usr/bin/env bash
# Run after the v3 service is ready. The previous prefix still serves older clients.
set -euo pipefail
cd /etc/nginx/sites-available
nginx -t
health=/api/jyx3-auto-chess/v3/health
curl --max-time 10 -fsS "http://127.0.0.1:8798$health" | grep -F '"protocol":"jianghu-auto-chess/v3"'

python3 - <<'PY'
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time

site = Path('kysol')
if not site.is_file() or site.is_symlink():
    raise SystemExit('Expected a regular Kysol site file')
source = site.read_bytes()
previous = b"""  location ^~ /api/jyx3-auto-chess/v3/ {
    limit_req zone=kysol_api burst=60 nodelay;
    error_page 429 @kysol_limited;
    proxy_pass http://127.0.0.1:8798;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header X-JYX3-Player-ID $http_x_jyx3_player_id;
  }
"""
location = previous.replace(b'    proxy_pass ', b"""    client_max_body_size 16k;
    client_body_timeout 15s;
    proxy_connect_timeout 3s;
    proxy_send_timeout 15s;
    proxy_read_timeout 30s;
    proxy_pass """).replace(b'    proxy_set_header X-JYX3-Player-ID $http_x_jyx3_player_id;',
                            b'    proxy_set_header X-JYX3-Player-ID "";')
if b'/api/jyx3-auto-chess/v3/' in source:
    if source.count(b'/api/jyx3-auto-chess/v3/') != 1:
        raise SystemExit('Expected exactly one v3 route')
    if location in source:
        print('v3 route already installed')
        raise SystemExit(0)
    if previous not in source:
        raise SystemExit('Unexpected existing v3 route. Check the Kysol site configuration.')
    updated = source.replace(previous, location)
else:
    anchor = b'\n  location /api/ {\n'
    if source.count(anchor) != 1:
        raise SystemExit('Cannot uniquely locate the Kysol API block')
    updated = source.replace(anchor, b'\n' + location + anchor)
backup = Path('/opt/kysol/jianghu-auto-chess/staging-v3/nginx.before.' + time.strftime('%Y%m%d-%H%M%S'))
backup.touch(mode=0o600, exist_ok=False)
backup.write_bytes(source)

def install(data, expected):
    with tempfile.NamedTemporaryFile(dir=site.parent, delete=False) as temp:
        temp.write(data)
    try:
        shutil.copystat(site, temp.name)
        if site.read_bytes() != expected:
            raise RuntimeError('Site changed concurrently')
        os.replace(temp.name, site)
    finally:
        Path(temp.name).unlink(missing_ok=True)

def reload_site():
    subprocess.run(['nginx', '-t'], check=True)
    subprocess.run(['systemctl', 'reload', 'nginx'], check=True)

install(updated, source)
try:
    reload_site()
    import json
    health = subprocess.check_output(['curl', '--max-time', '12', '--retry', '2', '-fsS',
                                      'https://kysol.xiastart.com/api/jyx3-auto-chess/v3/health'])
    if json.loads(health)['data']['protocol'] != 'jianghu-auto-chess/v3':
        raise RuntimeError('Unexpected v3 health response')
except BaseException:
    install(source, updated)
    reload_site()
    raise
PY

curl --max-time 12 --retry 2 -fsS "https://kysol.xiastart.com$health" | grep -F '"protocol":"jianghu-auto-chess/v3"'
