# Richieste di Federico

Elenco di tutto quello che è stato chiesto. Lo stato va aggiornato man mano.

## Fatto

- [x] Allineare il repo a `main` (comune intero, frazioni, fotorilievi di
      Piazza Marconi, meteo reale, veicoli e persone nuove).
- [x] Facciate: finestre con cornice, vetro e davanzale; persiane; portoni;
      zoccolo e cornicione; balconi; vetrine, tende e insegne dei negozi.
- [x] Prestazioni e mobile: qualità automatica (`low` per il rendering
      software, `mobile` per il touch, `high` per il resto), pixel ratio e ombre
      ridotte su telefono, pulsanti touch per telefono, camera e radio, camera
      più larga sui telefoni.
- [x] POI corretti: oltre ai nodi OSM ora si leggono anche negozi e servizi
      mappati sugli edifici e sulle aree (Municipio, Famila, chiesa, cimitero,
      distributori, ristoranti...). Ortofrutta Bergamini è un POI locale in
      `data/poi-locali.json`.
- [x] Dialetto: selettore Italiano / Dialeto nella schermata iniziale; frase
      "te sé dentar"; bestemmie tipiche nei brontolii del dialetto.
- [x] Fumbo: personaggio selezionabile con cardigan marrone, dolcevita giallo,
      cuffia gialla invernale, jeans, borsello e sigaretta sempre accesa.
- [x] Fumbo NPC: quando non è il personaggio scelto, cammina avanti e indietro
      davanti all'Ortofrutta Bergamini ed entra ed esce dal negozio (dentro
      sparisce alla porta e ricompare dopo qualche secondo). Se gli passi
      vicino dice "Qua get?".
- [x] Negozio: palazzo arancione **ad angolo** su via XX Settembre e sulla
      piazza, con timpano e tetto a falde, cornici bianche, persiane, vetrina,
      porta, **tenda bianca larga**, insegna e balcone sul lato piazza.
      L'edificio grigio generico che si vedeva in mezzo è stato nascosto e
      sostituito da questo. L'interno visitabile è stato tolto: con la stanza
      dentro l'edificio l'ingresso dava bug di collisione e telecamera.
      Fumbo ora **resta fuori** dal negozio e passeggia davanti alla porta.
- [x] **Dialetto predefinito** all'avvio; l'italiano resta scegliibile dal
      selettore o con `?lang=it`.
- [x] Divertimento: missione **Giro dei bar** con **Campari Soda a ogni tappa**
      (la telecamera ondeggia per qualche secondo), **pedoni ubriachi** che
      camminano storti e borbottano, e il Maranga con etichetta e treppiedi.
- [x] Correzioni dialetto: "amìs" → "amig", "N'altra gira!" → "N'atar gir!",
      "Ma dai!" → "Ma aluraa!", tolto "Dio sborà!".
- [x] Chiese e POI reali: la chiesa di **San Giovanni Battista** ora è un
      edificio vero (way OSM 161219026) con campanile, cella campanaria e croce;
      aggiunti POI locali per scuola A. Martini, biblioteca (Mondo 3),
      carabinieri, farmacie Berni e Roveda, chiesa di Santa Croce a Bondanello e
      piscina. Le posizioni segnate "approssimata" in `data/poi-locali.json`
      vanno verificate sul posto.
- [x] **Il Maranga**: NPC con berretto rosso, giubbotto nero, felpa arancione,
      barba grigia e treppiedi; gira per i bar e chiede "Ghet na sigareta?" con
      scelta Sì / No. Fumbo invece dice "Qua get?" quando gli passi vicino.
- [x] Dialetto: tolto "Dio sborà!" dai brontolii; "Ma dai!" corretto in
      "Ma aluraa!".
- [x] Materiali per le facciate: trovati riferimenti CC0 utili (ambientCG,
      Poly Haven, OSM Texture Library) per intonaci, mattoni e pietra. Non
      ancora integrati.
- [x] **Fisica**: le auto hanno le sospensioni (rollio e beccheggio smorzati,
      anche in aria), gli urti contro i muri perdono più velocità e fanno
      ruotare l'auto di striscio invece di incollarla; il pedone ha un po'
      d'inerzia in partenza e in frenata.
- [x] **Pugni**: si menano le mani con J, il clic del mouse (a cursore
      bloccato) o il pulsante 👊 sul telefono. Dopo tre colpi il pedone va a
      terra, poi si rialza e scappa; qualcuno risponde coi pugni. A ogni
      pedone steso arrivano 25 € e un grado di ricercato, e chi vede la scena
      scappa. Fumbo e il Maranga si offendono ma non cadono.
- [x] **Ortofrutta sulla mappa**: il negozio non è più un palazzo nuovo
      appoggiato sopra la mappa, ma il piano terra del palazzo OSM (way 771)
      su via Venti Settembre, con zoccolo ocra, vetrine, tenda, porta, ceste
      di frutta e insegna. Tutto lo stabile è marrone/ocra. Il test controlla
      che il negozio non invada la carreggiata e che via Venti Settembre sia
      libera.
- [x] **Fumbo fuori**: passeggia sul marciapiede davanti alla porta e alle
      vetrine, non entra mai nel palazzo (controllo di collisione e test).
- [x] **Ferrari e Porsche**: due nuovi tipi di auto con forme e colori
      dedicati, in giro per il paese e molto veloci (fino a 82 m/s), con
      frenata prima delle curve.
- [x] **Gaspo**: l'omino con cuffia nera, occhiali da sole, maglietta bianca,
      pantaloni neri e **birra verde sempre in mano**. Sta **davanti al
      Panificio Ada**, non alla rotonda; avvicinandoti ti sfida, premi E per
      accettare. Parte una gara a 3 tappe con una Ferrari davanti a te e
      Gaspo che va forte (circa 77 s sul percorso): difficile ma fattibile.
      L'HUD mostra a che tappa è Gaspo. La sfida si può avviare anche dal
      telefono. La birra è gialla e ben visibile nella mano destra.
- [x] **Officina Gasparini fuori dalla rotonda**: l'insegna e il cerchio
      dell'officina non compaiono più se l'officina non è mappata su OSM.
      La riparazione resta possibile solo dove c'è un'officina vera.
- [x] **Vignette più piccole**: i fumetti di Fumbo, Maranga, Gaspo e dei
      pedoni sono stati rimpiccioliti (non occupano più mezzo schermo).
- [x] **Pugni tra giocatori online**: in multiplayer un pugno colpisce anche
      gli altri giocatori; il colpo passa dal server, fa barcollare il
      bersaglio e toglie salute. Aggiunta la battuta "Al ta dat sò!".

## Da fare, in ordine

1. **Facciate vere (dopo)**
   - Riprendere il discorso facciate quando il resto è a posto.
   - Le facciate fotografiche si possono fare solo con foto scattate da
     Federico: Street View non è utilizzabile per licenza.
   - I tetti con il colore reale dall'ortofoto AGEA sono pronti ma opzionali
     (`npm run roofs`); i tetti interessano poco.

2. **Divertimento**
   - Prendere spunto dai gameplay simili (GTA): più missioni, inseguimenti,
     attività e cose da fare in giro per il paese.
   - Ogni personaggio dovrebbe avere un suo modo di giocare (Fumbo: fumo,
     negozio, giro lento).

3. **Rifiniture**
   - Altri negozi/POI con interni, se servono.
   - Dettagli delle facciate e dei tetti da riprendere con calma.
