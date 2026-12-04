#!/usr/bin/env bash
# Installa Moglia City su un server Ubuntu con Apache (es. il droplet DigitalOcean).
#
#   sudo git clone https://github.com/malamaur/moglia-city.git /opt/moglia-city
#   cd /opt/moglia-city
#   sudo bash deploy/install.sh gioco.tuodominio.it tua@email.it
#
# Facoltativo: WITH_TURN=1 installa anche coturn, utile per la voce tra reti difficili (4G, aziende).
#   sudo WITH_TURN=1 bash deploy/install.sh gioco.tuodominio.it tua@email.it
#
# Si può rilanciare: non tocca utenti, richieste né /etc/moglia-city.env già esistenti.
set -euo pipefail

DOMAIN="${1:-}"
EMAIL="${2:-}"
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA_DIR=/var/lib/moglia-city
ENV_FILE=/etc/moglia-city.env
PORT="${PORT:-8787}"

say() { printf '\n\033[1;33m▶ %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "Lancialo con sudo."
[ -n "$DOMAIN" ] || die "Uso: sudo bash deploy/install.sh <dominio> [email per Let's Encrypt]"
[ -f "$APP_DIR/server/server.mjs" ] || die "Non trovo server/server.mjs in $APP_DIR"
command -v apache2 >/dev/null || die "Apache non è installato: questo script configura Apache come proxy."
IS_IP=0; [[ "$DOMAIN" =~ ^[0-9.]+$ ]] && IS_IP=1

say "Pacchetti di sistema"
apt-get update -qq
PKGS=(git ca-certificates)
command -v node >/dev/null || PKGS+=(nodejs npm)
command -v npm >/dev/null || PKGS+=(npm)
[ "$IS_IP" = 1 ] || PKGS+=(certbot python3-certbot-apache)
[ "${WITH_TURN:-0}" = 1 ] && PKGS+=(coturn)
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "${PKGS[@]}"
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$NODE_MAJOR" -ge 20 ] || die "Serve Node.js 20 o più recente (c'è la $NODE_MAJOR). Installa una versione aggiornata (es. NodeSource) e rilancia."
echo "Node.js $(node -v), npm $(npm -v)"

say "Utente di servizio e cartella dati"
id moglia >/dev/null 2>&1 || useradd --system --home-dir "$DATA_DIR" --shell /usr/sbin/nologin moglia
install -d -o moglia -g moglia -m 750 "$DATA_DIR"

say "Dipendenze e compilazione del gioco"
cd "$APP_DIR"
export PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
npm ci --no-audit --no-fund
npm run build
chmod -R a+rX "$APP_DIR"

say "Configurazione ($ENV_FILE)"
if [ ! -f "$ENV_FILE" ]; then
  sed "s/^PORT=.*/PORT=$PORT/" deploy/moglia-city.env.example > "$ENV_FILE"
  chown root:moglia "$ENV_FILE"; chmod 640 "$ENV_FILE"
  echo "creato $ENV_FILE"
else
  PORT="$(grep -E '^PORT=' "$ENV_FILE" | cut -d= -f2 || echo "$PORT")"
  echo "$ENV_FILE esiste già: lo lascio com'è (porta $PORT)"
fi

if [ "${WITH_TURN:-0}" = 1 ]; then
  say "Server TURN (coturn) per la voce"
  if ! grep -qE '^TURN_SECRET=.+' "$ENV_FILE"; then
    SECRET="$(head -c 32 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 40)"
    sed -i '/^#\?TURN_URLS=/d;/^#\?TURN_SECRET=/d' "$ENV_FILE"
    printf 'TURN_URLS=turn:%s:3478?transport=udp,turn:%s:3478?transport=tcp\nTURN_SECRET=%s\n' "$DOMAIN" "$DOMAIN" "$SECRET" >> "$ENV_FILE"
  fi
  SECRET="$(grep -E '^TURN_SECRET=' "$ENV_FILE" | cut -d= -f2)"
  [ -f /etc/turnserver.conf ] && [ ! -f /etc/turnserver.conf.prima-di-moglia ] && cp /etc/turnserver.conf /etc/turnserver.conf.prima-di-moglia
  cat > /etc/turnserver.conf <<EOF
# coturn per Moglia City (voce WebRTC). Copia precedente: /etc/turnserver.conf.prima-di-moglia
listening-port=3478
fingerprint
use-auth-secret
static-auth-secret=$SECRET
realm=$DOMAIN
min-port=49160
max-port=49200
total-quota=60
no-multicast-peers
no-cli
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
EOF
  [ -f /etc/default/coturn ] && sed -i 's/^#\?TURNSERVER_ENABLED=.*/TURNSERVER_ENABLED=1/' /etc/default/coturn
  systemctl enable --now coturn
  systemctl restart coturn
fi

say "Servizio systemd"
sed "s#__APP_DIR__#$APP_DIR#" deploy/moglia-city.service > /etc/systemd/system/moglia-city.service
systemctl daemon-reload
systemctl enable moglia-city >/dev/null
systemctl restart moglia-city
sleep 2
systemctl is-active --quiet moglia-city || { journalctl -u moglia-city -n 30 --no-pager; die "Il servizio non parte."; }
curl -fsS "http://127.0.0.1:$PORT/salute" >/dev/null && echo "server attivo su 127.0.0.1:$PORT"

say "Comando moglia-admin"
cat > /usr/local/bin/moglia-admin <<EOF
#!/bin/sh
# Gestione accessi di Moglia City: moglia-admin aiuto
set -a; . $ENV_FILE; set +a
exec runuser -u moglia -- env DATA_DIR="\$DATA_DIR" node "$APP_DIR/server/admin.mjs" "\$@"
EOF
chmod 755 /usr/local/bin/moglia-admin

say "Apache"
a2enmod -q proxy proxy_http proxy_wstunnel headers >/dev/null
sed "s/__DOMAIN__/$DOMAIN/g; s/__PORT__/$PORT/g" deploy/apache-moglia-city.conf > /etc/apache2/sites-available/moglia-city.conf
a2ensite -q moglia-city >/dev/null
apache2ctl configtest
systemctl reload apache2

if command -v ufw >/dev/null && ufw status | grep -q 'Status: active'; then
  say "Firewall (ufw)"
  ufw allow 'Apache Full' >/dev/null || true
  if [ "${WITH_TURN:-0}" = 1 ]; then ufw allow 3478 >/dev/null; ufw allow 49160:49200/udp >/dev/null; fi
fi

if [ "$IS_IP" = 0 ]; then
  say "Certificato HTTPS (Let's Encrypt)"
  if [ -n "$EMAIL" ]; then CB_MAIL=(-m "$EMAIL"); else CB_MAIL=(--register-unsafely-without-email); fi
  certbot --apache -d "$DOMAIN" --non-interactive --agree-tos --redirect "${CB_MAIL[@]}" \
    || echo "certbot non è riuscito: controlla che $DOMAIN punti a questo server e rilancia lo script."
  URL="https://$DOMAIN"
else
  URL="http://$DOMAIN"
  echo "Indirizzo IP senza dominio: niente https, quindi niente voce (il browser dà il microfono solo in https)."
fi

say "Fatto"
cat <<EOF
Gioco:        $URL
Crea il tuo utente:   sudo moglia-admin aggiungi mauri Mauri
Richieste di accesso: sudo moglia-admin richieste
Aggiornamenti:        sudo bash $APP_DIR/deploy/update.sh
Log:                  journalctl -u moglia-city -f
EOF
