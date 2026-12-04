// Test end-to-end del multiplayer: due browser fanno l'accesso, entrano in paese, si vedono,
// si scrivono in chat e si parlano (microfono finto di Chrome).
// Uso: npm run build && npm run test:online
import { chromium } from 'playwright';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'moglia-online-'));
const PORT = 19000 + Math.floor(Math.random() * 1000);
const BASE = `http://127.0.0.1:${PORT}`;
const env = { ...process.env, DATA_DIR: DATA, PORT: String(PORT) };
const admin = (...a) => execFileSync('node', [path.join(root, 'server/admin.mjs'), ...a], { env, encoding: 'utf8' });
admin('aggiungi', 'anna', 'Anna'); admin('password', 'anna', 'password-anna');
admin('aggiungi', 'bepi', 'Bepi'); admin('password', 'bepi', 'password-bepi');

const srv = spawn('node', [path.join(root, 'server/server.mjs')], { env, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res, rej) => { srv.stdout.on('data', (d) => { if (/in ascolto/.test(d)) res(); }); setTimeout(() => rej(new Error('timeout avvio')), 15000); });

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});
const errors = [];
const fail = async (m) => { console.error('✗ ' + m); if (errors.length) console.error(errors.join('\n')); await browser.close(); srv.kill(); process.exit(1); };
const ok = (m) => console.log('✓ ' + m);
const wait = async (page, fn, arg, ms = 60000) => { try { return await page.waitForFunction(fn, arg, { timeout: ms, polling: 250 }); } catch (e) { await fail('attesa scaduta: ' + fn.toString().slice(0, 120)); } };

async function player(user, pw, charIdx) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 700 }, permissions: ['microphone'] });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(user + ': ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/open-meteo|Failed to load resource/.test(m.text())) errors.push(user + ': ' + m.text()); });
  await page.route('**/api.open-meteo.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ current: { time: '2026-12-04T12:00', temperature_2m: 6, weather_code: 1, cloud_cover: 20, precipitation: 0, rain: 0, snowfall: 0, wind_speed_10m: 5, wind_direction_10m: 70, visibility: 20000 } }) }));
  await page.goto(BASE + '/');
  if (!page.url().endsWith('/accesso')) await fail('senza login non si arriva alla pagina di accesso');
  await page.fill('#u', user); await page.fill('#p', pw); await page.click('#fLogin .go');
  await page.waitForURL(BASE + '/', { timeout: 20000 });
  await page.waitForSelector('#play', { state: 'visible', timeout: 90000 });
  await wait(page, () => document.body.classList.contains('online') && document.getElementById('netbar').style.display === 'flex');
  await page.evaluate((i) => document.querySelectorAll('.char')[i].click(), charIdx);
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, user + '-intro.png') });
  await page.click('#play');
  await wait(page, () => window.__game.NET.connected);
  return page;
}

const a = await player('anna', 'password-anna', 1);
ok('Anna: accesso con username e password, barra online nella schermata iniziale');
const b = await player('bepi', 'password-bepi', 3);
ok('Bepi: accesso ed entrata in paese');

await wait(a, () => window.__game.NET.players.size === 1 && [...window.__game.NET.players.values()][0].seen);
await wait(b, () => window.__game.NET.players.size === 1 && [...window.__game.NET.players.values()][0].seen);
// Anna si sposta: Bepi deve vederla arrivare nel punto giusto
await a.evaluate(() => { const g = window.__game; g.P.x += 25; g.P.z += 10; });
const target = await a.evaluate(() => ({ x: window.__game.P.x, z: window.__game.P.z }));
await wait(b, (t) => { const p = [...window.__game.NET.players.values()][0]; return p && Math.hypot(p.x - t.x, p.z - t.z) < 1.5; }, target);
const seen = await b.evaluate(() => { const p = [...window.__game.NET.players.values()][0]; return { name: p.name, char: p.char, vis: p.person.visible }; });
if (seen.name !== 'Anna' || seen.char !== 1 || !seen.vis) await fail('Bepi non vede Anna correttamente: ' + JSON.stringify(seen));
ok('i due giocatori si vedono e le posizioni arrivano (' + seen.name + ', omino ' + seen.char + ')');

// elenco di chi c'è online: Tab lo apre, ci sono tutti e due con la distanza
await b.keyboard.press('Tab');
await wait(b, () => { const r = [...document.querySelectorAll('#netlist .nrow')].map((x) => x.textContent); return document.getElementById('netlist').style.display === 'block' && r.length === 2 && r.some((x) => x.startsWith('Bepi (tu)')) && r.some((x) => x.startsWith('Anna') && / m$/.test(x)); });
const counter = await b.evaluate(() => document.getElementById('netpeople').textContent);
if (process.env.SHOTS) await b.screenshot({ path: path.join(process.env.SHOTS, 'bepi-lista.png') });
await b.keyboard.press('Tab');
await wait(b, () => document.getElementById('netlist').style.display === 'none');
ok('elenco di chi c\'è online (' + counter + ')');
const me = await (await fetch(BASE + '/api/me', { headers: { cookie: (await a.context().cookies()).map((c) => c.name + '=' + c.value).join('; ') } })).json();
if (!me.giocatori || !me.giocatori.includes('Anna') || !me.giocatori.includes('Bepi')) await fail('/api/me non elenca i giocatori: ' + JSON.stringify(me));
ok('nella schermata iniziale si vede chi è in paese: ' + me.giocatori.join(', '));

// Anna sale in auto: Bepi deve vedere un'auto al posto dell'omino
await a.evaluate(() => { const g = window.__game; const c = g.starterCar; g.P.x = c.x + 2; g.P.z = c.z; g.toggleCar(); });
await wait(b, () => { const p = [...window.__game.NET.players.values()][0]; return p && p.car && !p.person.visible; });
ok('veicolo del giocatore remoto visibile');

// chat: Bepi preme Invio, scrive (anche "PANE", che non deve attivare il trucco) e invia
const moneyBefore = await b.evaluate(() => window.__game.money);
await b.keyboard.press('Enter');
await wait(b, () => window.__game.NET.chatOpen);
await b.keyboard.type('Ciao Anna, PANE in piazza?');
await b.keyboard.press('Enter');
await wait(a, () => [...document.querySelectorAll('#chatlog .msg')].some((m) => m.textContent === 'Bepi: Ciao Anna, PANE in piazza?'));
const moneyAfter = await b.evaluate(() => window.__game.money);
if (moneyAfter !== moneyBefore) await fail('scrivendo in chat è scattato un trucco');
if (process.env.SHOTS) { await b.keyboard.press('Enter'); await b.waitForTimeout(300); await b.screenshot({ path: path.join(process.env.SHOTS, 'bepi-chat.png') }); await b.keyboard.press('Escape'); await a.screenshot({ path: path.join(process.env.SHOTS, 'anna-gioco.png') }); }
const bubble = await a.evaluate(() => !![...window.__game.NET.players.values()][0].bubble);
if (!bubble) await fail('nessun fumetto sopra Bepi');
ok('chat con fumetto, senza far scattare i trucchi');

// voce: primo V chiede il microfono, poi si tiene premuto per parlare
for (const p of [a, b]) { await p.keyboard.down('KeyV'); await p.keyboard.up('KeyV'); await wait(p, () => window.__game.NET.micReady); }
await wait(a, () => !!document.querySelector('audio') && [...window.__game.NET.peers.values()].some((x) => x.pc.connectionState === 'connected'));
await wait(b, () => [...window.__game.NET.peers.values()].some((x) => x.pc.connectionState === 'connected'));
await b.keyboard.down('KeyV');
await wait(a, () => [...window.__game.NET.players.values()][0].tk === 1);
const bytes = async (page) => page.evaluate(async () => { let n = 0; for (const x of window.__game.NET.peers.values()) { const s = await x.pc.getStats(); s.forEach((r) => { if (r.type === 'inbound-rtp' && r.kind === 'audio') n += r.bytesReceived; }); } return n; });
const b0 = await bytes(a); await a.waitForTimeout(2500); const b1 = await bytes(a);
await b.keyboard.up('KeyV');
if (!(b1 > b0)) await fail(`audio di Bepi non ricevuto da Anna (${b0} → ${b1} byte)`);
ok(`voce: Anna riceve l'audio di Bepi (${b1 - b0} byte in 2,5 s) e vede l'indicatore 🔊`);

// pugni tra giocatori: Anna mena Bepi, il colpo arriva dalla rete
const hpBefore = await b.evaluate(() => window.__game.hp);
await a.evaluate(() => { const g = window.__game; const p = [...g.NET.players.values()][0]; g.NET.hit(p.id); });
await wait(b, (h) => window.__game.hp < h, hpBefore);
const hpAfter = await b.evaluate(() => window.__game.hp);
if (hpAfter >= hpBefore) await fail('il pugno tra giocatori non arriva: ' + hpBefore + ' → ' + hpAfter);
ok('i giocatori si menano: Bepi ' + hpBefore + ' → ' + hpAfter + ' HP');

// uscita: Anna esce, Bepi la vede sparire
await a.evaluate(() => window.__game.NET.logout());
await wait(b, () => window.__game.NET.players.size === 0);
ok('uscita e scomparsa del giocatore');

if (errors.length) await fail('errori nelle pagine');
ok('nessun errore JavaScript');
await browser.close(); srv.kill(); fs.rmSync(DATA, { recursive: true, force: true });
console.log('Test online superato.');
