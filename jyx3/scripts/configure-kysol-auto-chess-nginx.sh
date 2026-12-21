#!/usr/bin/env bash
set -eu
CONF=/etc/nginx/sites-available/kysol
MARK='  location ^~ /api/jyx3-auto-chess/ {'
if ! grep -Fq "$MARK" "$CONF"; then
  cp -a "$CONF" "$CONF.bak-jyx3-auto-chess-$(date -u +%Y%m%dT%H%M%SZ)"
  sed -i '/^  location \/api\/ {/i\  location ^~ /api/jyx3-auto-chess/ {\n    limit_req zone=kysol_api burst=60 nodelay;\n    error_page 429 @kysol_limited;\n    proxy_pass http://127.0.0.1:8797;\n    proxy_http_version 1.1;\n    proxy_set_header Host $host;\n    proxy_set_header X-Real-IP $remote_addr;\n    proxy_set_header X-Forwarded-Proto https;\n    proxy_set_header X-JYX3-Player-ID $http_x_jyx3_player_id;\n  }\n' "$CONF"
fi
nginx -t
systemctl reload nginx
curl -fsS https://kysol.xiastart.com/api/jyx3-auto-chess/health
