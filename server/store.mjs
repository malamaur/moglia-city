// Archivio su file per utenti, richieste di accesso e segreto delle sessioni.
// Tutto sta in DATA_DIR (predefinito: ./server-data, sul server /var/lib/moglia-city).
// I file si rileggono quando cambiano, così i comandi di server/admin.mjs valgono subito
// anche con il server acceso.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || 'server-data');
const USERS = path.join(DATA_DIR, 'users.json');
const REQUESTS = path.join(DATA_DIR, 'requests.json');
const SECRET = path.join(DATA_DIR, 'session.secret');

export const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{1,23}$/;
export const normUser = (u) => String(u || '').trim().toLowerCase();

function ensureDir() { fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o750 }); }

function writeJson(file, data) {
  ensureDir();
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o640 });
  fs.renameSync(tmp, file);
}

const cache = new Map();
function readJson(file, fallback) {
  let st; try { st = fs.statSync(file); } catch { return structuredClone(fallback); }
  const c = cache.get(file);
  if (c && c.mtime === st.mtimeMs && c.size === st.size) return c.data;
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  cache.set(file, { mtime: st.mtimeMs, size: st.size, data });
  return data;
}

// ---------- segreto per firmare i cookie di sessione ----------
let secret = null;
export function getSecret() {
  if (secret) return secret;
  ensureDir();
  try { secret = fs.readFileSync(SECRET); } catch {
    secret = crypto.randomBytes(48);
    fs.writeFileSync(SECRET, secret, { mode: 0o600 });
  }
  return secret;
}

// ---------- password ----------
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(pw), salt, 64, { N: 16384, r: 8, p: 1 });
  return 'scrypt$' + salt.toString('base64') + '$' + hash.toString('base64');
}
export function checkPassword(pw, stored) {
  const [kind, s, h] = String(stored || '').split('$');
  if (kind !== 'scrypt' || !s || !h) return false;
  const want = Buffer.from(h, 'base64');
  const got = crypto.scryptSync(String(pw), Buffer.from(s, 'base64'), want.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(want, got);
}
// password facile da dettare: tre parole-sillaba e un numero (es. "pane-tiro-mela-48")
export function generatePassword() {
  const syl = ['ba', 'be', 'bo', 'ca', 'ce', 'co', 'da', 'de', 'di', 'fa', 'fi', 'ga', 'go', 'la', 'le', 'li', 'lo', 'ma', 'me', 'mi', 'mo', 'na', 'ne', 'no', 'pa', 'pe', 'po', 'ra', 're', 'ri', 'ro', 'sa', 'se', 'so', 'ta', 'te', 'ti', 'to', 'va', 've', 'vi', 'za', 'zo'];
  const word = () => syl[crypto.randomInt(syl.length)] + syl[crypto.randomInt(syl.length)];
  return [word(), word(), word(), word()].join('-') + '-' + crypto.randomInt(10, 100);
}

// ---------- utenti ----------
export function loadUsers() { return readJson(USERS, {}); }
export function saveUsers(u) { writeJson(USERS, u); }
export function getUser(name) { const u = loadUsers()[normUser(name)]; return u || null; }
export function addUser(name, password, display) {
  name = normUser(name);
  if (!USERNAME_RE.test(name)) throw new Error('Username non valido: 2-24 caratteri tra lettere minuscole, numeri, punto, trattino e trattino basso.');
  const users = structuredClone(loadUsers());
  if (users[name]) throw new Error(`L'utente "${name}" esiste già.`);
  users[name] = { name: display || name, hash: hashPassword(password), gen: 1, disabled: false, created: new Date().toISOString() };
  saveUsers(users);
  return users[name];
}
export function updateUser(name, fn) {
  name = normUser(name);
  const users = structuredClone(loadUsers());
  if (!users[name]) throw new Error(`L'utente "${name}" non esiste.`);
  fn(users[name]);
  saveUsers(users);
  return users[name];
}
export function removeUser(name) {
  name = normUser(name);
  const users = structuredClone(loadUsers());
  if (!users[name]) throw new Error(`L'utente "${name}" non esiste.`);
  delete users[name];
  saveUsers(users);
}

// ---------- sessioni (cookie firmato, nessuno stato sul server) ----------
// Il campo "gen" dell'utente entra nella firma: cambiando password o disattivando l'utente
// tutte le sue sessioni aperte smettono di valere.
const b64 = (s) => Buffer.from(s).toString('base64url');
export function makeSession(user, days = 30) {
  const u = getUser(user); if (!u) throw new Error('utente sconosciuto');
  const exp = Date.now() + days * 86400e3;
  const body = b64(JSON.stringify({ u: normUser(user), g: u.gen, e: exp }));
  const sig = crypto.createHmac('sha256', getSecret()).update(body).digest('base64url');
  return { token: body + '.' + sig, exp };
}
export function readSession(token) {
  if (!token || typeof token !== 'string') return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const want = crypto.createHmac('sha256', getSecret()).update(body).digest();
  let got; try { got = Buffer.from(sig, 'base64url'); } catch { return null; }
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  let d; try { d = JSON.parse(Buffer.from(body, 'base64url').toString()); } catch { return null; }
  if (!d || d.e < Date.now()) return null;
  const u = getUser(d.u);
  if (!u || u.disabled || u.gen !== d.g) return null;
  return { user: d.u, name: u.name || d.u };
}

// ---------- richieste di accesso ----------
export function loadRequests() { return readJson(REQUESTS, []); }
export function saveRequests(r) { writeJson(REQUESTS, r); }
export function addRequest(req) {
  const list = structuredClone(loadRequests());
  const id = String((list.reduce((m, r) => Math.max(m, +r.id || 0), 0)) + 1);
  const r = { id, ...req, status: 'nuova', created: new Date().toISOString() };
  list.push(r);
  saveRequests(list.slice(-500));
  return r;
}
export function updateRequest(id, fn) {
  const list = structuredClone(loadRequests());
  const r = list.find((x) => x.id === String(id));
  if (!r) throw new Error(`Richiesta ${id} non trovata.`);
  fn(r); saveRequests(list); return r;
}
