// Server di MogliaGTA: pagina di accesso, gioco riservato agli utenti, multiplayer, chat
// e segnalazione per la voce (WebRTC). Si avvia con `npm start`.
//
// Variabili d'ambiente (sul server stanno in /etc/mogliagta.env):
//   PORT=8080  HOST=127.0.0.1          dove ascolta (Apache gli fa da proxy)
//   DATA_DIR=/var/lib/mogliagta      utenti, richieste di accesso, segreto delle sessioni
//   GAME_FILE=dist/index.html          il gioco compilato
//   TRUST_PROXY=1                      legge IP e https da X-Forwarded-* (dietro Apache)
//   MAX_PLAYERS=32
//   NOTIFY_EMAIL=...                   avvisa via sendmail a ogni nuova richiesta di accesso
//   TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID   in alternativa (o in più) avvisa su Telegram
//   TURN_URLS, TURN_SECRET             server TURN (coturn, use-auth-secret) per la voce dietro NAT difficili
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import * as store from './store.mjs';
import { loginPage } from './pages.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '127.0.0.1';
const GAME_FILE = path.resolve(ROOT, process.env.GAME_FILE || 'dist/index.html');
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const MAX_PLAYERS = Number(process.env.MAX_PLAYERS || 32);
const COOKIE = 'mogliagta_sess';
const log = (...a) => console.log(new Date().toISOString(), ...a);

// ---------------- il gioco, tenuto in memoria e compresso ----------------
let game = null;
function loadGame() {
  let st; try { st = fs.statSync(GAME_FILE); } catch { return null; }
  if (game && game.mtime === st.mtimeMs) return game;
  const raw = fs.readFileSync(GAME_FILE);
  game = { mtime: st.mtimeMs, raw, gz: zlib.gzipSync(raw, { level: 9 }), etag: '"' + crypto.createHash('sha1').update(raw).digest('base64url').slice(0, 20) + '"' };
  log(`gioco caricato: ${(raw.length / 1024).toFixed(0)} KB, compresso ${(game.gz.length / 1024).toFixed(0)} KB`);
  return game;
}

// ---------------- utilità HTTP ----------------
const SEC_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'x-frame-options': 'SAMEORIGIN',
  'permissions-policy': 'microphone=(self), camera=(), geolocation=()',
};
function send(res, status, body, type = 'text/plain; charset=utf-8', extra = {}) {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', ...SEC_HEADERS, ...extra });
  res.end(body);
}
const json = (res, status, obj, extra) => send(res, status, JSON.stringify(obj), 'application/json; charset=utf-8', extra);
function clientIp(req) {
  if (TRUST_PROXY && req.headers['x-forwarded-for']) return String(req.headers['x-forwarded-for']).split(',')[0].trim();
  return req.socket.remoteAddress || '?';
}
const isHttps = (req) => (TRUST_PROXY && req.headers['x-forwarded-proto'] === 'https') || !!req.socket.encrypted;
function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('='); if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
const sessionOf = (req) => store.readSession(cookies(req)[COOKIE]);
function readBody(req, max = 8192) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > max) { reject(new Error('troppo grande')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
// Solo JSON: un modulo di un altro sito non può inviare application/json senza preflight CORS,
// quindi basta questo (con SameSite=Lax) a evitare richieste fatte a nome dell'utente.
async function readJsonBody(req) {
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) throw new Error('formato');
  return JSON.parse(await readBody(req) || '{}');
}

// ---------------- limiti ai tentativi ----------------
const buckets = new Map();
function tooMany(key, max, windowMs) {
  const t = Date.now(); let b = buckets.get(key);
  if (!b || b.reset < t) { b = { n: 0, reset: t + windowMs }; buckets.set(key, b); }
  b.n++; return b.n > max;
}
setInterval(() => { const t = Date.now(); for (const [k, b] of buckets) if (b.reset < t) buckets.delete(k); }, 60e3).unref();

// ---------------- avvisi per le richieste di accesso ----------------
function notifyRequest(r) {
  const text = `Nuova richiesta di accesso a MogliaGTA (#${r.id})\n\nNome: ${r.nome}\nEmail: ${r.email}\nUsername desiderato: ${r.username || '-'}\nMessaggio: ${r.messaggio || '-'}\n\nPer approvarla sul server:\n  sudo mogliagta-admin approva ${r.id}`;
  const to = process.env.NOTIFY_EMAIL;
  if (to && fs.existsSync('/usr/sbin/sendmail')) {
    try {
      const p = spawn('/usr/sbin/sendmail', ['-t'], { stdio: ['pipe', 'ignore', 'ignore'] });
      p.on('error', (e) => log('sendmail non riuscito:', e.message));
      p.stdin.end(`To: ${to}\nSubject: MogliaGTA: richiesta di accesso da ${r.nome.replace(/[\r\n]/g, ' ')}\nContent-Type: text/plain; charset=utf-8\n\n${text}\n`);
    } catch (e) { log('sendmail non riuscito:', e.message); }
  }
  const tok = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_CHAT_ID;
  if (tok && chat) {
    fetch(`https://api.telegram.org/bot${tok}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text }) })
      .catch((e) => log('Telegram non raggiungibile:', e.message));
  }
}

// ---------------- ICE (STUN pubblico + TURN facoltativo) ----------------
function iceServers(user) {
  const list = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  const urls = (process.env.TURN_URLS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (urls.length && process.env.TURN_SECRET) {
    const username = Math.floor(Date.now() / 1000 + 12 * 3600) + ':' + user;
    const credential = crypto.createHmac('sha1', process.env.TURN_SECRET).update(username).digest('base64');
    list.push({ urls, username, credential });
  }
  return list;
}

// ---------------- HTTP ----------------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (p === '/salute') return send(res, 200, 'ok');

    if (p === '/accesso') {
      if (req.method !== 'GET') return send(res, 405, 'metodo non ammesso');
      if (sessionOf(req)) return send(res, 302, '', undefined, { location: '/' });
      return send(res, 200, loginPage(), 'text/html; charset=utf-8');
    }

    if (p === '/api/login' && req.method === 'POST') {
      const ip = clientIp(req);
      let b; try { b = await readJsonBody(req); } catch { return json(res, 400, { errore: 'Richiesta non valida.' }); }
      const user = store.normUser(b.username);
      if (tooMany('login:' + ip, 12, 15 * 60e3) || tooMany('login-u:' + user, 8, 15 * 60e3)) return json(res, 429, { errore: 'Troppi tentativi. Riprova tra un quarto d\'ora.' });
      const u = store.getUser(user);
      const ok = u && !u.disabled && store.checkPassword(String(b.password || ''), u.hash);
      if (!ok) { log(`accesso negato per "${user}" da ${ip}`); return json(res, 401, { errore: 'Username o password non corretti.' }); }
      const { token, exp } = store.makeSession(user);
      store.updateUser(user, (x) => { x.lastLogin = new Date().toISOString(); });
      log(`accesso di ${user} da ${ip}`);
      const cookie = `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Expires=${new Date(exp).toUTCString()}${isHttps(req) ? '; Secure' : ''}`;
      return json(res, 200, { ok: true, nome: u.name }, { 'set-cookie': cookie });
    }

    if (p === '/api/logout') {
      if (req.method !== 'POST') return send(res, 405, 'metodo non ammesso');
      return json(res, 200, { ok: true }, { 'set-cookie': `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` });
    }

    if (p === '/api/richiesta' && req.method === 'POST') {
      const ip = clientIp(req);
      let b; try { b = await readJsonBody(req); } catch { return json(res, 400, { errore: 'Richiesta non valida.' }); }
      if (b.sito) return json(res, 200, { ok: true }); // campo trappola per i bot
      const clean = (s, n) => String(s || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
      const r = { nome: clean(b.nome, 80), email: clean(b.email, 120), username: store.normUser(clean(b.username, 24)), messaggio: clean(b.messaggio, 600) };
      if (r.nome.length < 2) return json(res, 400, { errore: 'Scrivi il tuo nome.' });
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r.email)) return json(res, 400, { errore: 'L\'email non sembra valida.' });
      if (r.username && !store.USERNAME_RE.test(r.username)) return json(res, 400, { errore: 'Username: 2-24 caratteri tra lettere minuscole, numeri, punto e trattini.' });
      if (tooMany('req:' + ip, 4, 60 * 60e3)) return json(res, 429, { errore: 'Hai già inviato diverse richieste: aspetta una risposta.' });
      const pending = store.loadRequests().filter((x) => x.status === 'nuova');
      if (pending.length >= 200) return json(res, 503, { errore: 'Troppe richieste in attesa, riprova più avanti.' });
      if (pending.some((x) => x.email.toLowerCase() === r.email.toLowerCase())) return json(res, 200, { ok: true });
      const saved = store.addRequest({ ...r, ip });
      log(`richiesta di accesso #${saved.id} da ${r.nome} <${r.email}>`);
      notifyRequest(saved);
      return json(res, 200, { ok: true });
    }

    // da qui in poi serve essere entrati
    const sess = sessionOf(req);
    if (p === '/api/me') {
      if (!sess) return json(res, 401, { errore: 'non autenticato' });
      const giocatori = [...online.values()].filter((c) => c.hello).map((c) => c.name);
      return json(res, 200, { user: sess.user, nome: sess.name, online: giocatori.length, giocatori, max: MAX_PLAYERS });
    }
    if (p === '/api/ice') return sess ? json(res, 200, { iceServers: iceServers(sess.user) }) : json(res, 401, { errore: 'non autenticato' });

    if (p === '/' || p === '/index.html') {
      if (!sess) return send(res, 302, '', undefined, { location: '/accesso' });
      const g = loadGame();
      if (!g) return send(res, 503, 'Il gioco non è ancora compilato: esegui "npm run build".');
      if (req.headers['if-none-match'] === g.etag) return send(res, 304, '', undefined, { etag: g.etag, 'cache-control': 'private, no-cache' });
      const gz = /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
      return send(res, 200, gz ? g.gz : g.raw, 'text/html; charset=utf-8', { etag: g.etag, 'cache-control': 'private, no-cache', vary: 'accept-encoding, cookie', ...(gz ? { 'content-encoding': 'gzip' } : {}) });
    }
    if (p === '/favicon.ico') return send(res, 204, '');
    return send(res, 404, 'Non trovato');
  } catch (e) {
    log('errore', p, e);
    if (!res.headersSent) json(res, 500, { errore: 'Errore del server.' });
  }
});

// ---------------- multiplayer ----------------
// Ogni giocatore manda il suo stato ~10 volte al secondo; il server lo inoltra a tutti in un'unica
// "istantanea" (snap) 10 volte al secondo. Traffico, pedoni e missioni restano locali a ogni giocatore.
const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
const online = new Map(); // id -> client
const chatLog = [];
let nextId = 1;
const num = (v, lo, hi, d = 0) => { v = Number(v); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
const VEHICLE_TYPES = new Set(['utilitaria', 'berlina', 'compatta', 'furgone', 'apecar', 'trattore', 'sportiva', 'camion', 'autobus', 'vigili']);

function broadcast(obj, except) {
  const s = JSON.stringify(obj);
  for (const c of online.values()) if (c !== except && c.ws.readyState === 1) c.ws.send(s);
}
function sendTo(c, obj) { if (c.ws.readyState === 1) c.ws.send(JSON.stringify(obj)); }
const info = (c) => ({ id: c.id, nome: c.name, user: c.user, char: c.char, mic: c.mic });

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname !== '/ws') { socket.destroy(); return; }
  const sess = sessionOf(req);
  if (!sess) { socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n'); socket.destroy(); return; }
  const host = req.headers.host, origin = req.headers.origin;
  if (origin && host && new URL(origin).host !== host) { socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, (ws) => onConnect(ws, req, sess));
});

function onConnect(ws, req, sess) {
  // una sola sessione di gioco per utente: la nuova scalza la vecchia
  for (const c of online.values()) if (c.user === sess.user) { sendTo(c, { t: 'kick', motivo: 'Sei entrato da un altro dispositivo.' }); c.ws.close(4000, 'altra sessione'); }
  if (online.size >= MAX_PLAYERS) { ws.send(JSON.stringify({ t: 'kick', motivo: `Il paese è pieno (${MAX_PLAYERS} giocatori). Riprova più tardi.` })); ws.close(4001, 'pieno'); return; }
  const c = { id: String(nextId++), ws, user: sess.user, name: sess.name, char: 0, mic: false, st: null, hello: false, ip: clientIp(req), rate: { n: 0, t: Date.now() }, chatT: 0, alive: true };
  online.set(c.id, c);
  log(`+ ${c.user} (#${c.id}) da ${c.ip} · online ${online.size}`);
  ws.on('pong', () => { c.alive = true; });
  ws.on('message', (data, isBin) => {
    if (isBin) return;
    const t = Date.now();
    if (t - c.rate.t > 1000) { c.rate = { n: 0, t }; }
    if (++c.rate.n > 80) return; // troppi messaggi in un secondo
    let m; try { m = JSON.parse(data.toString()); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    onMessage(c, m);
  });
  ws.on('close', () => {
    if (online.get(c.id) !== c) return;
    online.delete(c.id);
    log(`- ${c.user} (#${c.id}) · online ${online.size}`);
    if (c.hello) { broadcast({ t: 'leave', id: c.id }); broadcast({ t: 'sys', m: `${c.name} è uscito dal paese.` }); }
  });
}

function onMessage(c, m) {
  switch (m.t) {
    case 'hello': {
      c.char = num(m.char, 0, 15) | 0;
      const first = !c.hello; c.hello = true;
      if (first) {
        sendTo(c, { t: 'welcome', id: c.id, nome: c.name, user: c.user, players: [...online.values()].filter((o) => o !== c && o.hello).map(info), chat: chatLog.slice(-30), iceServers: iceServers(c.user), max: MAX_PLAYERS });
        broadcast({ t: 'join', p: info(c) }, c);
        broadcast({ t: 'sys', m: `${c.name} è entrato in paese.` }, c);
      } else broadcast({ t: 'char', id: c.id, char: c.char }, c);
      break;
    }
    case 's': {
      if (!c.hello) return;
      const car = VEHICLE_TYPES.has(m.c) ? m.c : null;
      c.st = [
        Math.round(num(m.x, -2e4, 2e4) * 100) / 100, Math.round(num(m.z, -2e4, 2e4) * 100) / 100, Math.round(num(m.y, -50, 200) * 100) / 100,
        Math.round(num(m.h, -10, 10) * 1000) / 1000, car, car && /^#[0-9a-f]{6}$/i.test(m.col) ? m.col : null,
        Math.round(num(m.st, -1, 1) * 100) / 100, Math.round(num(m.sp, -80, 80) * 10) / 10, m.tk ? 1 : 0,
      ];
      break;
    }
    case 'chat': {
      if (!c.hello) return;
      const text = String(m.m || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200);
      if (!text) return;
      const t = Date.now(); if (t - c.chatT < 600) return; c.chatT = t;
      const msg = { t: 'chat', id: c.id, nome: c.name, m: text, ts: t };
      chatLog.push(msg); if (chatLog.length > 60) chatLog.shift();
      broadcast(msg);
      break;
    }
    case 'hit': {
      // un giocatore mena un altro: si inoltra a tutti, il bersaglio si arrabbia
      if (!c.hello) return;
      const to = online.get(String(m.to));
      if (!to || to === c) return;
      const t = Date.now(); if (t - (c.hitT || 0) < 450) return; c.hitT = t;
      broadcast({ t: 'hit', from: c.id, to: to.id, nome: c.name });
      break;
    }
    case 'mic': {
      c.mic = !!m.on; broadcast({ t: 'mic', id: c.id, on: c.mic }, c);
      break;
    }
    case 'rtc': {
      // segnalazione WebRTC tra due giocatori: offerte, risposte e candidati ICE
      const to = online.get(String(m.to));
      if (!to || to === c || !m.d || typeof m.d !== 'object') return;
      sendTo(to, { t: 'rtc', from: c.id, d: m.d });
      break;
    }
  }
}

// istantanea dello stato di tutti, 10 volte al secondo
setInterval(() => {
  if (!online.size) return;
  const p = [];
  for (const c of online.values()) if (c.hello && c.st) p.push([c.id, ...c.st]);
  if (p.length) broadcast({ t: 'snap', p });
}, 100).unref();

// controllo periodico: connessioni morte, utenti disattivati o con la password cambiata
setInterval(() => {
  for (const c of online.values()) {
    if (!c.alive) { c.ws.terminate(); continue; }
    c.alive = false; try { c.ws.ping(); } catch {}
    const u = store.getUser(c.user);
    if (!u || u.disabled) { sendTo(c, { t: 'kick', motivo: 'Il tuo accesso è stato revocato.' }); c.ws.close(4002, 'revocato'); }
  }
}, 30e3).unref();

loadGame();
store.getSecret();
server.listen(PORT, HOST, () => log(`MogliaGTA in ascolto su http://${HOST}:${PORT} · dati in ${store.DATA_DIR}`));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { log('chiusura'); for (const c of online.values()) c.ws.close(1001, 'riavvio'); server.close(); setTimeout(() => process.exit(0), 500).unref(); });
