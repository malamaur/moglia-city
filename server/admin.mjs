#!/usr/bin/env node
// Gestione di utenti e richieste di accesso. Sul server si usa con:  sudo mogliagta-admin <comando>
// In locale:  npm run admin -- <comando>
import * as store from './store.mjs';

const HELP = `MogliaGTA · gestione accessi   (dati in ${store.DATA_DIR})

  utenti                          elenco degli utenti
  aggiungi <username> [nome...]   crea un utente con una password generata
  password <username> [nuova]     nuova password (generata se non la scrivi); chiude le sessioni aperte
  disattiva <username>            blocca l'accesso e butta fuori il giocatore
  attiva <username>               riattiva un utente
  elimina <username>              cancella l'utente

  richieste [tutte]               richieste di accesso in attesa (o tutte)
  approva <n> [username]          crea l'utente dalla richiesta n e stampa le credenziali
  rifiuta <n>                     segna la richiesta come rifiutata

Lo username: 2-24 caratteri tra lettere minuscole, numeri, punto, trattino e trattino basso.`;

const [cmd, ...args] = process.argv.slice(2);
const fmtDate = (s) => (s ? new Date(s).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }) : '-');
function credentials(user, pw, name) {
  console.log(`\n  Nome:      ${name}\n  Username:  ${user}\n  Password:  ${pw}\n`);
  console.log('Da consegnare alla persona insieme all\'indirizzo del gioco.');
}
function suggestUsername(r) {
  if (r.username && !store.getUser(r.username)) return r.username;
  const base = store.normUser(r.nome).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '').slice(0, 20) || 'giocatore';
  let u = base, i = 2; while (store.getUser(u)) u = base + i++;
  return u;
}

try {
  switch (cmd) {
    case 'utenti': case 'users': case 'list': {
      const users = store.loadUsers(); const names = Object.keys(users).sort();
      if (!names.length) { console.log('Nessun utente. Crea il primo con: aggiungi <username> [nome]'); break; }
      for (const n of names) { const u = users[n]; console.log(`${u.disabled ? '✗' : '✓'} ${n.padEnd(24)} ${String(u.name || '').padEnd(26)} ultimo accesso: ${fmtDate(u.lastLogin)}`); }
      break;
    }
    case 'aggiungi': case 'add': {
      const [user, ...nameParts] = args; if (!user) throw new Error('Manca lo username.');
      const pw = store.generatePassword(); const name = nameParts.join(' ') || user;
      store.addUser(user, pw, name); console.log(`Utente creato.`); credentials(store.normUser(user), pw, name);
      break;
    }
    case 'password': case 'passwd': {
      const [user, given] = args; if (!user) throw new Error('Manca lo username.');
      if (given && given.length < 8) throw new Error('La password deve avere almeno 8 caratteri.');
      const pw = given || store.generatePassword();
      const u = store.updateUser(user, (x) => { x.hash = store.hashPassword(pw); x.gen = (x.gen || 1) + 1; });
      console.log('Password cambiata, sessioni precedenti chiuse.'); credentials(store.normUser(user), pw, u.name);
      break;
    }
    case 'disattiva': case 'disable': {
      if (!args[0]) throw new Error('Manca lo username.');
      store.updateUser(args[0], (x) => { x.disabled = true; x.gen = (x.gen || 1) + 1; }); console.log(`"${store.normUser(args[0])}" disattivato.`);
      break;
    }
    case 'attiva': case 'enable': {
      if (!args[0]) throw new Error('Manca lo username.');
      store.updateUser(args[0], (x) => { x.disabled = false; }); console.log(`"${store.normUser(args[0])}" riattivato.`);
      break;
    }
    case 'elimina': case 'remove': case 'rm': {
      if (!args[0]) throw new Error('Manca lo username.');
      store.removeUser(args[0]); console.log(`"${store.normUser(args[0])}" eliminato.`);
      break;
    }
    case 'richieste': case 'requests': {
      const all = args[0] === 'tutte' || args[0] === 'all';
      const list = store.loadRequests().filter((r) => all || r.status === 'nuova');
      if (!list.length) { console.log(all ? 'Nessuna richiesta.' : 'Nessuna richiesta in attesa.'); break; }
      for (const r of list) {
        console.log(`#${r.id}  ${fmtDate(r.created)}  [${r.status}]  ${r.nome} <${r.email}>${r.username ? '  username: ' + r.username : ''}`);
        if (r.messaggio) console.log(`      "${r.messaggio}"`);
        if (r.status === 'nuova') console.log(`      → approva ${r.id} ${suggestUsername(r)}`);
      }
      break;
    }
    case 'approva': case 'approve': {
      const [id, wanted] = args; if (!id) throw new Error('Manca il numero della richiesta.');
      const r = store.loadRequests().find((x) => x.id === String(id)); if (!r) throw new Error(`Richiesta ${id} non trovata.`);
      if (r.status !== 'nuova') throw new Error(`La richiesta ${id} è già ${r.status}.`);
      const user = store.normUser(wanted || suggestUsername(r)); const pw = store.generatePassword();
      store.addUser(user, pw, r.nome);
      store.updateRequest(id, (x) => { x.status = 'approvata'; x.utente = user; x.chiusa = new Date().toISOString(); });
      console.log(`Richiesta #${id} approvata. Scrivi a ${r.email}:`); credentials(user, pw, r.nome);
      break;
    }
    case 'rifiuta': case 'reject': {
      if (!args[0]) throw new Error('Manca il numero della richiesta.');
      store.updateRequest(args[0], (x) => { x.status = 'rifiutata'; x.chiusa = new Date().toISOString(); }); console.log(`Richiesta #${args[0]} rifiutata.`);
      break;
    }
    default: console.log(HELP); if (cmd && cmd !== 'aiuto' && cmd !== 'help') process.exitCode = 1;
  }
} catch (e) { console.error('Errore: ' + e.message); process.exitCode = 1; }
