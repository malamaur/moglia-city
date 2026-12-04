# Pubblicare MogliaGTA sul server DigitalOcean

Il gioco online gira come servizio Node.js (`server/server.mjs`) dietro ad Apache, che fa da proxy e gestisce il certificato HTTPS. Il server Node mostra la pagina di accesso, consegna il gioco solo a chi ha fatto login e tiene in piedi il multiplayer, la chat e la segnalazione della voce.

```
browser ──https──▶ Apache (443) ──▶ Node 127.0.0.1:8787 ──▶ /var/lib/mogliagta (utenti, richieste)
        ◀──wss /ws──┘                    │
browser ◀───────── voce WebRTC diretta tra giocatori (o via coturn) ─────────▶ browser
```

Indirizzo previsto: **https://mogliagta.malamaur.it**

## Cosa serve prima

- Il **record DNS** del sottodominio: nel pannello DNS di malamaur.it (registrar o DigitalOcean, dove sta la zona) aggiungi un record `A` con nome `mogliagta` e valore l'IP del droplet su cui installi il gioco. Con IPv6 sul droplet aggiungi anche il record `AAAA`, altrimenti non mettere nessun `AAAA`. Controllo: `dig +short mogliagta.malamaur.it` deve rispondere con l'IP del droplet. Lo script si ferma se il nome non risolve.
- HTTPS serve per forza: senza, il gioco funziona ma la voce no, perché i browser danno il microfono solo alle pagine in https. Il certificato per il sottodominio lo prende lo script, separato da quello di malamaur.it.
- Se un altro sito Apache del server ha `ServerAlias *.malamaur.it`, potrebbe rispondere lui al posto del gioco: lo script lo segnala e va tolto l'alias jolly (o messo il sito del gioco prima).
- Se il DNS di malamaur.it passa da Cloudflare con la nuvola arancione, per questo record mettila grigia (solo DNS), così certbot e il server TURN lavorano direttamente sul droplet.
- Apache già installato (sul droplet c'è, perché serve i siti PHP).
- Node.js 20 o più recente. Ubuntu 26.04 lo ha nei pacchetti; lo script lo installa se manca.

## Installazione (una volta)

Collegati al server in SSH e lancia:

```bash
sudo git clone https://github.com/malamaur/moglia-city.git /opt/mogliagta
cd /opt/mogliagta
sudo bash deploy/install.sh mogliagta.malamaur.it maurizio.malagoli@terredargine.it
```

Il dominio `mogliagta.malamaur.it` è quello predefinito, quindi basta anche `sudo bash deploy/install.sh`; l'email serve a Let's Encrypt per gli avvisi di scadenza.

Lo script:

1. installa i pacchetti che mancano (Node.js, certbot);
2. crea l'utente di sistema `mogliagta` e la cartella dati `/var/lib/mogliagta`;
3. installa le dipendenze e compila il gioco (`dist/index.html`);
4. crea `/etc/mogliagta.env` (porta 8787, solo in locale) partendo da `deploy/mogliagta.env.example`;
5. attiva il servizio `mogliagta` (systemd, riparte da solo se si ferma);
6. crea il comando `mogliagta-admin`;
7. aggiunge il sito Apache `mogliagta.conf` con il proxy per il WebSocket e chiede il certificato a Let's Encrypt.

Gli altri siti del server non vengono toccati: è un VirtualHost in più, con il suo `ServerName`.

### Voce tra reti difficili (facoltativo)

La voce passa direttamente da un giocatore all'altro. Su 4G o reti aziendali a volte la connessione diretta non riesce: in quel caso serve un server TURN che faccia da ponte. Per installare anche coturn:

```bash
sudo WITH_TURN=1 bash deploy/install.sh mogliagta.malamaur.it maurizio.malagoli@terredargine.it
```

Apre le porte 3478 (TCP/UDP) e 49160-49200 (UDP) se ufw è attivo. Se usi il firewall di DigitalOcean (Cloud Firewall), aprile anche lì.

## Gestire gli accessi

Le credenziali le crei tu: nessuno può registrarsi da solo.

```bash
sudo mogliagta-admin aggiungi mauri Mauri Malagoli   # crea un utente, stampa la password generata
sudo mogliagta-admin utenti                          # elenco con l'ultimo accesso
sudo mogliagta-admin password mauri                  # nuova password; chiude le sessioni aperte
sudo mogliagta-admin disattiva bepi                  # blocca e butta fuori dal gioco
sudo mogliagta-admin attiva bepi
sudo mogliagta-admin elimina bepi
```

Chi non ha un account preme **Richiedi accesso** nella pagina di login e lascia nome, email, uno username che vorrebbe e due righe di presentazione. Le richieste si guardano così:

```bash
sudo mogliagta-admin richieste            # quelle in attesa, con lo username suggerito
sudo mogliagta-admin approva 3            # crea l'utente dalla richiesta 3 e stampa le credenziali
sudo mogliagta-admin approva 3 luca.b     # ...scegliendo tu lo username
sudo mogliagta-admin rifiuta 4
```

Username e password li mandi tu alla persona (email, WhatsApp, a voce). Per ricevere un avviso a ogni nuova richiesta, in `/etc/mogliagta.env` togli il `#` davanti a `NOTIFY_EMAIL` (serve un sendmail funzionante) oppure a `TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID`, poi `sudo systemctl restart mogliagta`.

## Aggiornare il gioco

Dopo ogni push su GitHub:

```bash
sudo bash /opt/mogliagta/deploy/update.sh
```

Scarica, ricompila e riavvia. Chi sta giocando perde la connessione per qualche secondo e si ricollega da solo.

## Controlli e problemi

| Cosa | Comando |
|---|---|
| Stato del servizio | `systemctl status mogliagta` |
| Log in diretta (accessi, ingressi, uscite) | `journalctl -u mogliagta -f` |
| Il server risponde? | `curl http://127.0.0.1:8787/salute` |
| Log di Apache | `/var/log/apache2/mogliagta-error.log` |
| Rinnovo del certificato | automatico (timer di certbot) |

- **"Il gioco non è ancora compilato"**: `cd /opt/mogliagta && sudo npm run build`.
- **La chat va, la voce no tra due persone**: quasi sempre è la rete; installa coturn (`WITH_TURN=1`).
- **Porta 8787 già occupata**: cambia `PORT` in `/etc/mogliagta.env`, poi rilancia `install.sh` (aggiorna anche Apache).

## Sicurezza in breve

- Password salvate solo come hash scrypt; sessione in un cookie firmato `HttpOnly`, `Secure`, `SameSite=Lax`, valido 30 giorni.
- Cambiare password o disattivare un utente invalida subito le sue sessioni (il gioco lo butta fuori entro 30 secondi).
- Limiti ai tentativi di login (per IP e per utente) e alle richieste di accesso; campo trappola contro i bot.
- Una sola sessione di gioco per utente: se entra da un altro dispositivo, la vecchia si chiude.
- Il servizio gira come utente `mogliagta` senza privilegi e può scrivere solo in `/var/lib/mogliagta`.

## La versione su GitHub Pages

La pubblicazione automatica su GitHub Pages continua a funzionare: lì il gioco è pubblico e in single player, senza login (non c'è il server). Se vuoi che il gioco si possa usare solo con le credenziali, va spenta in *Settings → Pages* del repository oppure togliendo il job `deploy` da `.github/workflows/pages.yml`.
