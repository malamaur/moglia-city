#!/usr/bin/env bash
# Aggiorna MogliaGTA sul server all'ultima versione di GitHub e riavvia.
#   sudo bash /opt/mogliagta/deploy/update.sh
# I giocatori collegati vengono disconnessi per qualche secondo e si ricollegano da soli.
set -euo pipefail
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
[ "$(id -u)" = 0 ] || { echo "Lancialo con sudo." >&2; exit 1; }
cd "$APP_DIR"
git config --global --add safe.directory "$APP_DIR" 2>/dev/null || true
git pull --ff-only
export PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
npm ci --no-audit --no-fund
npm run build
chmod -R a+rX "$APP_DIR"
systemctl restart mogliagta
sleep 2
if systemctl is-active --quiet mogliagta; then
  echo "Aggiornato a $(git log -1 --format='%h %s')"
else
  journalctl -u mogliagta -n 30 --no-pager; exit 1
fi
