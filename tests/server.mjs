// Test del server: accesso, richieste, sessioni, multiplayer, chat e inoltro WebRTC.
// Uso: npm run build && npm run test:server
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'moglia-test-'));
const PORT = 18000 + Math.floor(Math.random() * 1000);
const BASE = `http://127.0.0.1:${PORT}`;
const env = { ...process.env, DATA_DIR: DATA, PORT: String(PORT) };
const admin = (...a) => execFileSync('node', [path.join(root, 'server/admin.mjs'), ...a], { env, encoding: 'utf8' });
let srv;
const fail = (m) => { console.error('✗ ' + m); srv?.kill(); process.exit(1); };
const ok = (m) => console.log('✓ ' + m);

admin('aggiungi', 'anna', 'Anna', 'Rossi');
admin('password', 'anna', 'password-anna');
admin('aggiungi', 'bepi');
admin('password', 'bepi', 'password-bepi');

srv = spawn('node', [path.join(root, 'server/server.mjs')], { env, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res, rej) => { srv.stdout.on('data', (d) => { if (/in ascolto/.test(d)) res(); }); srv.on('exit', () => rej(new Error('server uscito'))); setTimeout(() => rej(new Error('timeout avvio')), 15000); });

const post = (p, body, headers = {}) => fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), redirect: 'manual' });

let r = await fetch(BASE + '/', { redirect: 'manual' });
if (r.status !== 302 || r.headers.get('location') !== '/accesso') fail('senza accesso / deve portare a /accesso, invece ' + r.status);
r = await fetch(BASE + '/accesso'); const page = await r.text();
if (!page.includes('Richiedi accesso')) fail('pagina di accesso senza "Richiedi accesso"');
ok('pagina di accesso e gioco protetto');

r = await post('/api/login', { username: 'anna', password: 'sbagliata' });
if (r.status !== 401) fail('password sbagliata accettata');
r = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'username=anna&password=password-anna' });
if (r.ok) fail('login accettato senza JSON (protezione CSRF)');
const login = async (u, p) => { const x = await post('/api/login', { username: u, password: p }); if (!x.ok) fail('login fallito per ' + u); return x.headers.get('set-cookie').split(';')[0]; };
const ca = await login('Anna', 'password-anna');
const cb = await login('bepi', 'password-bepi');
r = await fetch(BASE + '/', { headers: { cookie: ca, 'accept-encoding': 'gzip' } });
const html = await r.text();
if (!r.ok || !html.includes('Moglia')) fail('il gioco non viene servito dopo il login');
const me = await (await fetch(BASE + '/api/me', { headers: { cookie: ca } })).json();
if (me.user !== 'anna' || me.nome !== 'Anna Rossi') fail('/api/me sbagliato: ' + JSON.stringify(me));
ok('login, sessione e gioco compresso');

r = await post('/api/richiesta', { nome: 'Carla Bianchi', email: 'carla@example.com', username: 'carla', messaggio: 'Sono la cugina' });
if (!r.ok) fail('richiesta di accesso rifiutata');
r = await post('/api/richiesta', { nome: 'X', email: 'non-una-mail' });
if (r.ok) fail('richiesta con email non valida accettata');
if (!admin('richieste').includes('Carla Bianchi')) fail('la richiesta non compare tra quelle in attesa');
const appr = admin('approva', '1');
const pw = appr.match(/Password:\s+(\S+)/)[1];
if (!appr.includes('Username:  carla')) fail('username della richiesta non usato');
await login('carla', pw);
ok('richiesta di accesso, approvazione e primo login');

// ---- multiplayer ----
function client(cookie) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`, { headers: { cookie } });
  const q = []; const waiters = [];
  ws.on('message', (d) => { const m = JSON.parse(d); const i = waiters.findIndex((w) => w.f(m)); if (i >= 0) waiters.splice(i, 1)[0].res(m); else q.push(m); });
  const wait = (f, ms = 5000) => { const i = q.findIndex(f); if (i >= 0) return Promise.resolve(q.splice(i, 1)[0]); return new Promise((res, rej) => { waiters.push({ f, res }); setTimeout(() => rej(new Error('timeout')), ms); }); };
  return { ws, wait, send: (o) => ws.send(JSON.stringify(o)), open: new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); }) };
}
const anon = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
await new Promise((res) => { anon.on('error', res); anon.on('unexpected-response', res); });
ok('WebSocket rifiutato senza sessione');

const A = client(ca); await A.open; A.send({ t: 'hello', char: 1 });
const wa = await A.wait((m) => m.t === 'welcome');
if (wa.players.length !== 0 || !wa.iceServers?.length) fail('welcome di A sbagliato');
const B = client(cb); await B.open; B.send({ t: 'hello', char: 3 });
const wb = await B.wait((m) => m.t === 'welcome');
if (wb.players.length !== 1 || wb.players[0].nome !== 'Anna Rossi' || wb.players[0].char !== 1) fail('B non vede A: ' + JSON.stringify(wb.players));
const join = await A.wait((m) => m.t === 'join');
if (join.p.id !== wb.id) fail('A non riceve l\'ingresso di B');
ok('ingresso di due giocatori');

A.send({ t: 's', x: 12.5, z: -40, y: 0, h: 1.2, c: 'sportiva', col: '#ff0000', st: 0.2, sp: 14, tk: 1 });
const snap = await B.wait((m) => m.t === 'snap' && m.p.some((p) => p[0] === wa.id));
const pa = snap.p.find((p) => p[0] === wa.id);
if (pa[1] !== 12.5 || pa[5] !== 'sportiva' || pa[6] !== '#ff0000' || pa[9] !== 1) fail('stato di A non inoltrato: ' + JSON.stringify(pa));
A.send({ t: 's', x: 1, z: 1, c: 'astronave', col: 'rosso' });
const snap2 = await B.wait((m) => m.t === 'snap' && m.p.some((p) => p[0] === wa.id && p[1] === 1));
if (snap2.p.find((p) => p[0] === wa.id)[5] !== null) fail('veicolo non valido non filtrato');
ok('posizioni e veicoli inoltrati (e ripuliti)');

B.send({ t: 'chat', m: 'Ciao Anna, ci vediamo in piazza!' });
const chat = await A.wait((m) => m.t === 'chat');
if (chat.nome !== 'bepi' || chat.m !== 'Ciao Anna, ci vediamo in piazza!') fail('chat non arrivata');
ok('chat');

A.send({ t: 'rtc', to: wb.id, d: { sdp: { type: 'offer', sdp: 'v=0' } } });
const rtc = await B.wait((m) => m.t === 'rtc');
if (rtc.from !== wa.id || rtc.d.sdp.type !== 'offer') fail('segnalazione WebRTC non inoltrata');
A.send({ t: 'mic', on: true });
const mic = await B.wait((m) => m.t === 'mic');
if (mic.id !== wa.id || !mic.on) fail('stato microfono non inoltrato');
ok('segnalazione per la voce');

const A2 = client(ca); await A2.open; A2.send({ t: 'hello', char: 1 });
await A.wait((m) => m.t === 'kick');
await A2.wait((m) => m.t === 'welcome');
ok('stesso utente da un altro dispositivo: la vecchia sessione esce');

admin('disattiva', 'bepi');
r = await fetch(BASE + '/api/me', { headers: { cookie: cb } });
if (r.status !== 401) fail('sessione ancora valida dopo la disattivazione');
ok('utente disattivato: sessione revocata');

for (const c of [A2, B]) c.ws.close();
srv.kill();
fs.rmSync(DATA, { recursive: true, force: true });
console.log('Tutti i test del server sono passati.');
