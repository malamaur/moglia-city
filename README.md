# MogliaGTA

**MogliaGTA** (prima *Moglia City*) è un mini open world 3D in terza persona, nel browser, ambientato nelle vie vere di **Moglia (MN)**. Si gira a piedi o in auto tra strade ed edifici ricostruiti dai dati OpenStreetMap, con traffico, pedoni e qualche missione a tempo.

Versione online con accesso riservato: **https://mogliagta.malamaur.it** (vedi [docs/PUBBLICAZIONE.md](docs/PUBBLICAZIONE.md)).

![Panificio Ada](docs/panificio-ada.png)

## Cosa c'è

- **Mappa reale**: 451 tratti di strada con nome e sensi unici, 3.278 edifici con la sagoma vera, canali, parchi, piazze e luoghi con nome, tutto da OpenStreetMap.
- **Facciate in 3D**: sui muri che danno sulla strada ogni edificio riceve finestre con vetri e cornici, persiane colorate, davanzali, portoni, zoccolo e cornicione; i negozi con nome OSM hanno l'insegna. Gli edifici fuori mano mantengono la texture dipinta.
- **Edifici ricostruiti a mano**: il Panificio Ada (con la casa in mattoni accanto) e il Municipio, modellati da foto.
- **Gameplay**: si cammina, si corre, si salta e si menano le mani (tre colpi e il pedone va a terra). Si sale su qualunque veicolo: utilitarie, berline, sportive, **Ferrari e Porsche**, furgoni, camion, autobus, motocarri, trattori e auto della Polizia Locale.
- **Fisica e incidenti**: urti con scambio di quantità di moto in base alla massa, danni alle auto, fumo dal cofano, incendio ed esplosione con detriti, segni delle gomme in derapata, rollio e beccheggio, stop e clacson. La salute dell'auto appare in HUD e si ripara in officina.
- **Vita in paese**: traffico che segue il grafo stradale e pedoni sui marciapiedi, che si scansano e brontolano in dialetto.
- **Missioni**: consegne del pane (Panificio Ada), taxi (Piazza Marconi), Giro di Moglia a tappe (Piazza della Libertà), Giro dei bar con Campari Soda e **Sfida di Gaspo**: l'omino con la birra sempre in mano, davanti al Panificio Ada, ti sfida a una gara in macchina con la sua Porsche nera. Difficile ma fattibile.
- **Ortofrutta Bergamini**: al piano terra del palazzo OSM su via Venti Settembre, con vetrine, tenda, ceste di frutta e insegna. Fumbo, quando non è il personaggio scelto, passeggia lì davanti e chiede "Qua ghet?".
- **Moglia Online**: si sceglie l'omino tra quattro personaggi con statistiche diverse (velocità, salute, sconti, soldi).
- **Multiplayer con accesso riservato**: sul server si entra con username e password creati dall'amministratore; chi non li ha preme *Richiedi accesso*. In paese si vedono gli altri giocatori con il nome sopra la testa, a piedi o in auto, anche sulla minimappa e sulla mappa grande. Ci si può anche **menare tra giocatori**: il pugno arriva dalla rete e fa barcollare il bersaglio.
- **Chat e voce**: `Invio` apre la chat (i messaggi compaiono anche come fumetto sopra il giocatore), `V` tenuto premuto parla a tutti. La voce viaggia diretta tra i browser (WebRTC) e si sente più piano man mano che ci si allontana.
- **Inseguimenti**: livello di ricercatezza a stelle, Polizia Locale che insegue, arresto e multa.
- **Radio in auto**: tre stazioni musicali generate proceduralmente (Radio Bassa, Moglia FM, Riso Dance).
- **Salute e armatura**: danni da incidente, kit di pronto soccorso, armatura dalle banche, KO e risveglio in piazza.
- **Officina Gasparini**: vernice, elaborazione motore e riparazioni; l'insegna compare solo dove l'officina è mappata su OpenStreetMap, niente più officina finta sulla rotonda.
- **Stunt jump e collezionabili**: cinque rampe in paese e 20 panini nascosti, molti dei quali nei negozi OSM reali.
- **Telefono, trucchi, giorno/notte, obiettivi**: contatti utili, trucchi digitati, ciclo solare e dieci obiettivi.
- **Traffico**: le auto tengono la destra e nelle rotonde girano in senso antiorario.
- **Tutto il comune**: oltre al capoluogo, Bondanello, Coazze, Trivellano, Gerra, Caselle, Ghetto, Pioppa e Valle San Martino, con il Secchia e la Chiavica di Bondanello. I nomi delle frazioni si vedono da lontano e sulla mappa; le consegne possono arrivare fin là.
- **Auto e persone più realistiche**: carrozzerie arrotondate ricavate da un profilo laterale, abitacolo in vetro con montanti, passaruota, cerchi a razze, fari, targhe italiane e scarichi; nuova *compatta sportiva* grigia con tetto e cerchi neri, che è anche l'auto di partenza. Persone con ginocchia e gomiti articolati, teste tonde, capelli corti o lunghi, cappotti, sciarpe e gonne.
- **Piazza Marconi e Municipio dalle foto**: Municipio con la facciata su via XX Settembre; bar Alice con la pensilina e i negozi, Intesa Sanpaolo ocra con lo zoccolo in pietra e la terrazza, palazzina verde col piano terra a mosaico, edificio in cemento a portico, fontana con la sfera nera, monumento "Moglia" sull'isola di via De Amicis e Bar Ristorante Yang con la porta a pagoda. Rifatti su foto del 22/11/2026 (`src/fotorilievi.js`); le sagome restano quelle di OpenStreetMap.
- **Luce e meteo reali**: in modalità *Moglia adesso* il sole sta dove sta davvero in quel momento sopra Moglia (calcolo astronomico) e il cielo segue il meteo attuale: nuvole, pioggia, neve, temporali con lampi, nebbia e vento. In alternativa *Sempre giorno* tiene luce diurna e sole fisso, *Ciclo di gioco* fa passare un giorno in 12 minuti. La scelta resta memorizzata.
- **Interfaccia**: minimappa con il nome della via, mappa completa del paese con i nomi delle strade, nebbia della Bassa, controlli touch per telefono; sui telefoni la schermata iniziale è compatta e il tasto "Gioca" è subito visibile.
- **Grafica in tre livelli**: post-elaborazione con bordi lisci (SMAA), bagliore, tone mapping Neutral e vignettatura (`postprocessing`), ombre morbide negli angoli (N8AO, solo in *Alta*) e cielo a gradiente con l'alone del sole. Si sceglie Bassa, Media o Alta nella schermata iniziale o con `G`; se il computer non regge la qualità scende da sola. Codice in `src/grafica.js`.
- **Lingua**: dialetto predefinito (`src/lang/mogliese.json`), con la versione italiana scegliibile dal selettore o con `?lang=it` (`src/lang/it.json`). La bozza dialettale va corretta con un parlante di Moglia. I nomi dei luoghi vengono da OSM e restano nella forma originale, così come la nota di licenza.

| Municipio | Mappa del paese |
|---|---|
| ![Municipio](docs/municipio.png) | ![Mappa](docs/mappa.png) |

## Comandi

All'avvio hai una compatta sportiva grigia davanti a te: premi `E` per salire e partire subito.

| Tasto | Azione |
|---|---|
| `W A S D` / frecce | cammina · guida |
| Mouse | guarda intorno (clic per bloccare il cursore) |
| `Shift` | corri |
| `J` / clic | mena le mani (tre colpi e il pedone va a terra) |
| `Spazio` | salta · freno a mano |
| `E` | sali / scendi da un veicolo · accetta la sfida di Gaspo |
| `H` | clacson |
| `R` | rimetti l'auto in strada |
| `Q` / `Z` | stazione radio successiva / precedente (in auto) |
| `K` | telefono (taxi, fornaio, polizia, meteo e luce, statistiche) |
| `L` | luce: Moglia adesso → sempre giorno → ciclo di gioco |
| `T` | avanza di due ore (passa al ciclo di gioco) |
| `M` | mappa del paese (rotella per lo zoom, trascina per spostarti) |
| `C` | cambia distanza della telecamera |
| `N` | nebbia |
| `U` | audio on/off |
| `G` | qualità grafica: bassa → media → alta |
| `Invio` | chat (solo online; `Esc` chiude) |
| `V` (tieni premuto) | parla con gli altri giocatori (solo online, serve https) |
| `Tab` | chi c'è online, con distanza e mezzo (solo online; anche clic su 👥) |

Trucchi: digita `PANE`, `SALUTE`, `LIBERTA`, `TURBO`, `SOLE` o `NOTTE`.

Le scelte di progetto, i luoghi OpenStreetMap usati e le cose ancora aperte sono in [docs/PROGETTO.md](docs/PROGETTO.md). Come pubblicarlo sul server DigitalOcean, con login e multiplayer: [docs/PUBBLICAZIONE.md](docs/PUBBLICAZIONE.md).

## Sviluppo

Servono Node.js 20 o successivo e, solo per rigenerare i dati della mappa, Python 3.

```bash
npm install
npm run dev      # http://localhost:8000, ricostruisce a ogni modifica
npm run build    # crea dist/index.html, un unico file autosufficiente
npm test         # test di fumo nel browser (la prima volta: npx playwright install chromium)
```

### Server online (login, multiplayer, chat, voce)

```bash
npm run build
npm run admin -- aggiungi mauri Mauri   # crea un utente in server-data/ e stampa la password
npm start                               # http://localhost:8080
npm run test:server                     # accesso, richieste, sessioni, WebSocket
npm run test:online                     # due browser che si vedono, si scrivono e si parlano
```

Aperto da file o da GitHub Pages il gioco resta single player: la parte online si accende solo quando la pagina arriva dal server e c'è una sessione valida.
```

`dist/index.html` contiene il gioco, Three.js e la mappa: si può aprire con un doppio clic o caricare su qualunque hosting statico.

### Prova motori (Three.js / Godot 4 / Unity WebGL)

La stessa città OSM può essere esportata e caricata in motori diversi per confrontare i tempi:

```bash
npm run glb          # data/moglia.json -> spike/moglia.glb (4,7 MB, 67.528 triangoli)
npm run spike:three  # misura il caricamento in Three.js (Chromium headless)
npm run spike:godot  # misura il caricamento in Godot 4 (serve Godot installato)
```

Risultati e limiti della prova in [docs/ENGINE-SPIKE.md](docs/ENGINE-SPIKE.md). Per Unity ci sono solo istruzioni e script in [spike/unity/README.md](spike/unity/README.md): il motore non è installato e non è stato misurato.

### Aggiornare o allargare la mappa

```bash
npm run fetch-osm                                   # scarica data/moglia.osm dal riquadro predefinito
BBOX=10.880,44.915,10.945,44.952 npm run fetch-osm  # riquadro più ampio (ovest,sud,est,nord)
npm run data                                        # converte in data/moglia.json
```

Il convertitore usa un seme casuale fisso, quindi a parità di dati OSM produce sempre lo stesso file.

## Struttura

```
src/
  main.js               ciclo di gioco, input, giocatore, traffico, pedoni, missioni, HUD, minimappa
  world.js              costruzione della città: terreno, strade, edifici, alberi, collisioni, grafo stradale
  landmarks.js          edifici modellati a mano (Panificio Ada, Municipio)
  entities.js           modelli low-poly di veicoli e persone
  util.js               geometria, texture procedurali, griglia spaziale
  fotorilievi.js        edifici e arredi di Piazza Marconi ricostruiti dalle foto
  sky.js                posizione reale del sole e meteo attuale (Open-Meteo)
  index.template.html   pagina, HUD e stili (testi via data-i18n)
  lang/it.json          tutti i testi di gioco, in italiano (predefinito)
  lang/mogliese.json    bozza dialettale, attivabile con ?lang=mogliese
data/moglia.json        mappa in formato compatto (generata da tools/osm2json.py)
tools/                  download e conversione dei dati OpenStreetMap
tests/smoke.mjs         test automatico nel browser
docs/PROGETTO.md        requisiti, luoghi OSM verificati, decisioni e cose aperte
build.mjs               build e server di sviluppo (esbuild)
```

### Aggiungere un edificio riconoscibile

1. In `src/landmarks.js` scrivi una coppia `prepareX(D)` / `buildX(D, W, scene, prep)`, sul modello di `prepareMunicipio` / `buildMunicipio`.
2. `prepareX` trova l'edificio nei dati (per nome o per vicinanza a un punto) e lo marca `hidden: true`: la geometria generica non viene disegnata, ma la sagoma resta per le collisioni.
3. `buildX` costruisce il modello in un sistema locale allineato alla facciata: X lungo la facciata, Z verso la strada.
4. Richiama le due funzioni in `src/main.js`, accanto alle altre.

## Pubblicazione su GitHub Pages

Il workflow `.github/workflows/pages.yml`, a ogni push su `main`, compila il gioco, esegue il test e pubblica `dist/` su GitHub Pages. Per attivarlo: **Settings → Pages → Source: GitHub Actions**.

## Licenze

- **Codice**: MIT, vedi [LICENSE](LICENSE).
- **Dati cartografici** (`data/`): © OpenStreetMap contributors, disponibili con licenza [Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/). `data/moglia.json` è un database derivato e resta sotto ODbL. Chi lo modifica e lo ridistribuisce deve mantenere l'attribuzione e la stessa licenza.
- **Altezze e corpi di fabbrica** (`data/rilievo/altezze.json`): Regione Lombardia, [Database Geo-Topografico](https://www.geoportale.regione.lombardia.it/), licenza [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), rilievo 2010, elaborati da `tools/rilievo/altezze.py`. Dove il dato manca restano stime generate dal codice, come le facciate generiche.
- **Meteo**: dati di [Open-Meteo.com](https://open-meteo.com), licenza [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Il servizio è gratuito e senza chiave per uso non commerciale; se non risponde il gioco usa solo il sole reale con cielo sereno.
- [Three.js](https://threejs.org) è distribuito con licenza MIT.
