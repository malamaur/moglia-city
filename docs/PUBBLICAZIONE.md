# Pubblicare Moglia City sul server DigitalOcean

Il gioco online gira come servizio Node.js (`server/server.mjs`) dietro ad Apache, che fa da proxy e gestisce il certificato HTTPS. Il server Node mostra la pagina di accesso, consegna il gioco solo a chi ha fatto login e tiene in piedi il multiplayer, la chat e la segnalazione della voce.

```
browser ──https──▶ Apache (443) ──▶ Node 127.0.0.1:8787 ──▶ /var/lib/moglia-city (utenti, richieste)
        ◀──wss /ws──┘                    │
browser ◀───────── voce WebRTC diretta tra giocatori (o via coturn) ─────────▶ browser
```

## Cosa serve prima

- Un **sottodominio** che punta all'IP del droplet (record DNS di tipo A), ad esempio `mogliacity.tuodominio.it`. Senza dominio e HTTPS il gioco funziona, ma la voce no: i browser danno il microfono solo alle pagine in https.
- Apache già installato (sul droplet c'è, perché serve i siti PHP).
- Node.js 20 o più recente. Ubuntu 26.04 lo ha nei pacchetti; lo script lo installa se manca.

## Installazione (una volta)

Collegati al server in SSH e lancia:

```bash
sudo git clone https://github.com/malamaur/moglia-city.git /opt/moglia-city
cd /opt/moglia-city
sudo bash deploy/install.sh mogliacity.tuodominio.it tua@email.it
```

Lo script:

1. installa i pacchetti che mancano (Node.js, certbot);
2. crea l'utente di sistema `moglia` e la cartella dati `/var/lib/moglia-city`;
3. installa le dipendenze e compila il gioco (`dist/index.html`);
4. crea `/etc/moglia-city.env` (porta 8787, solo in locale) partendo da `deploy/moglia-city.env.example`;
5. attiva il servizio `moglia-city` (systemd, riparte da solo se si ferma);
6. crea il comando `moglia-admin`;
7. aggiunge il sito Apache `moglia-city.conf` con il proxy per il WebSocket e chiede il certificato a Let's Encrypt.

Gli altri siti del server non vengono toccati: è un VirtualHost in più, con il suo `ServerName`.

### Voce tra reti difficili (facoltativo)

La voce passa direttamente da un giocatore all'altro. Su 4G o reti aziendali a volte la connessione diretta non riesce: in quel caso serve un server TURN che faccia da ponte. Per installare anche coturn:

```bash
sudo WITH_TURN=1 bash deploy/install.sh mogliacity.tuodominio.it tua@email.it
```

Apre le porte 3478 (TCP/UDP) e 49160-49200 (UDP) se ufw è attivo. Se usi il firewall di DigitalOcean (Cloud Firewall), aprile anche lì.

## Gestire gli accessi

Le credenziali le crei tu: nessuno può registrarsi da solo.

```bash
sudo moglia-admin aggiungi mauri Mauri Malagoli   # crea un utente, stampa la password generata
sudo moglia-admin utenti                          # elenco con l'ultimo accesso
sudo moglia-admin password mauri                  # nuova password; chiude le sessioni aperte
sudo moglia-admin disattiva bepi                  # blocca e butta fuori dal gioco
sudo moglia-admin attiva bepi
sudo moglia-admin elimina bepi
```

Chi non ha un account preme **Richiedi accesso** nella pagina di login e lascia nome, email, uno username che vorrebbe e due righe di presentazione. Le richieste si guardano così:

```bash
sudo moglia-admin richieste            # quelle in attesa, con lo username suggerito
sudo moglia-admin approva 3            # crea l'utente dalla richiesta 3 e stampa le credenziali
sudo moglia-admin approva 3 luca.b     # ...scegliendo tu lo username
sudo moglia-admin rifiuta 4
```

Username e password li mandi tu alla persona (email, WhatsApp, a voce). Per ricevere un avviso a ogni nuova richiesta, in `/etc/moglia-city.env` togli il `#` davanti a `NOTIFY_EMAIL` (serve un sendmail funzionante) oppure a `TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID`, poi `sudo systemctl restart moglia-city`.

## Aggiornare il gioco

Dopo ogni push su GitHub:

```bash
sudo bash /opt/moglia-city/deploy/update.sh
```

Scarica, ricompila e riavvia. Chi sta giocando perde la connessione per qualche secondo e si ricollega da solo.

## Controlli e problemi

| Cosa | Comando |
|---|---|
| Stato del servizio | `systemctl status moglia-city` |
| Log in diretta (accessi, ingressi, uscite) | `journalctl -u moglia-city -f` |
| Il server risponde? | `curl http://127.0.0.1:8787/salute` |
| Log di Apache | `/var/log/apache2/moglia-city-error.log` |
| Rinnovo del certificato | automatico (timer di certbot) |

- **"Il gioco non è ancora compilato"**: `cd /opt/moglia-city && sudo npm run build`.
- **La chat va, la voce no tra due persone**: quasi sempre è la rete; installa coturn (`WITH_TURN=1`).
- **Porta 8787 già occupata**: cambia `PORT` in `/etc/moglia-city.env`, poi rilancia `install.sh` (aggiorna anche Apache).

## Sicurezza in breve

- Password salvate solo come hash scrypt; sessione in un cookie firmato `HttpOnly`, `Secure`, `SameSite=Lax`, valido 30 giorni.
- Cambiare password o disattivare un utente invalida subito le sue sessioni (il gioco lo butta fuori entro 30 secondi).
- Limiti ai tentativi di login (per IP e per utente) e alle richieste di accesso; campo trappola contro i bot.
- Una sola sessione di gioco per utente: se entra da un altro dispositivo, la vecchia si chiude.
- Il servizio gira come utente `moglia` senza privilegi e può scrivere solo in `/var/lib/moglia-city`.

## La versione su GitHub Pages

La pubblicazione automatica su GitHub Pages continua a funzionare: lì il gioco è pubblico e in single player, senza login (non c'è il server). Se vuoi che il gioco si possa usare solo con le credenziali, va spenta in *Settings → Pages* del repository oppure togliendo il job `deploy` da `.github/workflows/pages.yml`.
