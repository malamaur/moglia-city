---
name: rilievo
description: Rileva altezze, forme e colori veri degli edifici di Moglia coordinando gli agenti rilievo-altezze, rilievo-facciate e rilievo-verificatore. Uso: /rilievo altezze, /rilievo foto, /rilievo Via Garibaldi.
argument-hint: "[altezze | foto | nome di una via]"
---

Richiesta: $ARGUMENTS

1. Lancia `npm run rilievo:stato` per sapere da dove si parte.
2. Scegli in base alla richiesta:
   - **altezze**, oppure `data/rilievo/altezze.json` non esiste: agente `rilievo-altezze`. Finisce prima di passare alle facciate.
   - **foto**: agente `rilievo-facciate` sulle foto in `foto/` non ancora citate in `data/rilievo/facciate.json`.
   - **una via**: `python3 tools/rilievo/verifica.py zona "NOME"`, poi `rilievo-facciate` sulle foto di quella via. Se mancano foto, dai all'utente l'elenco degli edifici da fotografare.
   - **niente**: di' lo stato e proponi il passo più utile.
3. Un solo `rilievo-facciate` alla volta: scrivono tutti nello stesso file. Con molte foto dai lotti da 10-15.
4. Alla fine sempre `rilievo-verificatore`, passandogli cosa è cambiato ma non le conclusioni degli altri agenti. Se trova errori, falli correggere all'agente giusto e ripeti.
5. Riassumi: quanti edifici rilevati, cosa resta da verificare, cosa serve dall'utente.

Il gioco applica solo le voci con stato `ok`. Un dato mancante è accettabile, uno inventato no.
