// Test di fumo: apre il gioco in un Chrome headless, preme "Gioca", cammina, sale in auto e guida.
// Fallisce se la pagina genera errori JavaScript o se il giocatore non si muove.
// Uso: npm test   (richiede `npx playwright install chromium` la prima volta)
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const url = 'file://' + path.join(root, 'dist', 'index.html');
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

// tiene premuto un tasto finché il giocatore non si è spostato di almeno `min` metri (o scade il tempo):
// il rendering software in CI è lento, quindi non si può contare su una durata fissa
async function holdUntilMoved(key, min, timeout = 20000) {
  const a = await pos(); await page.keyboard.down(key);
  const t0 = Date.now(); let b = a;
  while (Date.now() - t0 < timeout) { await page.waitForTimeout(250); b = await pos(); if (Math.hypot(b.x - a.x, b.z - a.z) >= min) break; }
  await page.keyboard.up(key); return Math.hypot(b.x - a.x, b.z - a.z);
}
const fail = async (msg) => { console.error('✗ ' + msg); await browser.close(); process.exit(1); };

// il meteo reale non deve dipendere dalla rete durante il test: si risponde con una pioggia simulata
await page.route('**/api.open-meteo.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
  body: JSON.stringify({ current: { time: '2026-11-22T12:45', temperature_2m: 7.4, weather_code: 63, cloud_cover: 100, precipitation: 2.1, rain: 2.1, snowfall: 0, wind_speed_10m: 14, wind_direction_10m: 70, visibility: 9000 } }) }));
await page.addInitScript(() => { try { localStorage.removeItem('moglia_light'); } catch (_) {} });
await page.goto(url);
await page.waitForSelector('#play', { state: 'visible', timeout: 60000 });

// scelta dell'omino (Moglia Online)
const chr = await page.evaluate(() => {
  const cards = document.querySelectorAll('.char');
  if (cards[2]) cards[2].click();
  return { n: cards.length, idx: window.__game.charIdx, name: window.__game.CHARACTERS[window.__game.charIdx].name };
});
if (chr.n < 4 || chr.idx !== 2) await fail('selezione personaggio non funzionante: ' + JSON.stringify(chr));
console.log('✓ scelta omino:', chr.name);

await page.click('#play');
await page.waitForTimeout(1000);
const applied = await page.evaluate(() => ({ maxHp: window.__game.maxHp, garage: window.__game.garage.name, osm: window.__game.garage.osm }));
if (applied.maxHp !== 110) await fail('statistiche del personaggio non applicate: ' + JSON.stringify(applied));
if (!/Gasparini/.test(applied.garage)) await fail('officina non impostata su Officina Gasparini: ' + applied.garage);
console.log('✓ omino applicato · officina:', applied.garage, applied.osm ? '(OSM)' : '(fallback progetto)');

const startCar = await page.evaluate(() => {
  const g = window.__game, c = g.starterCar;
  return c ? { d: Math.hypot(c.x - g.P.x, c.z - g.P.z), type: c.type } : null;
});
if (!startCar || startCar.d > 12) await fail('nessun mezzo di trasporto davanti al giocatore: ' + JSON.stringify(startCar));
console.log('✓ mezzo pronto davanti al giocatore:', startCar.type, Math.round(startCar.d) + ' m');

const pos = () => page.evaluate(() => ({ x: window.__game.P.x, z: window.__game.P.z, car: !!window.__game.P.car }));
// davanti al giocatore c'è l'auto di partenza e può passare il traffico: se avanti è bloccato si provano le altre direzioni
let walked = 0;
for (const k of ['KeyW', 'KeyS', 'KeyA', 'KeyD']) { walked = await holdUntilMoved(k, 1.5, 15000); if (walked >= 1.5) break; }
if (walked < 1.5) await fail('il personaggio non cammina: ' + JSON.stringify(await page.evaluate(() => { const g = window.__game; return { x: g.P.x, z: g.P.z, car: !!g.P.car, fps: g.fps, near: g.vehicles.filter(v => Math.hypot(v.x - g.P.x, v.z - g.P.z) < 6).map(v => v.type) }; })));
console.log('✓ si cammina');

await page.evaluate(() => {
  // mette un'auto all'inizio del rettilineo più lungo di una strada principale, orientata lungo la strada
  const g = window.__game, D = g.W.D; let seg = null, bl = 0;
  for (const r of D.roads) if (r.t === 'primary' || r.t === 'secondary') for (let i = 0; i < r.p.length - 2; i += 2) {
    const l = Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]); if (l > bl) { bl = l; seg = r.p.slice(i, i + 4); }
  }
  const car = g.vehicles.find(v => !v.ai) || g.vehicles[0]; car.ai = null; car.vf = 0;
  car.x = seg[0]; car.z = seg[1]; car.h = Math.atan2(seg[2] - seg[0], seg[3] - seg[1]);
  g.P.x = car.x + 1; g.P.z = car.z; g.toggleCar();
});
if (!(await pos()).car) await fail('non si riesce a salire in auto');
console.log('✓ si sale in auto');
{
  // con il rendering software il tempo di gioco scorre lento: si verifica che l'auto acceleri
  await page.keyboard.down('KeyW'); const t0 = Date.now(); let sp = 0;
  while (Date.now() - t0 < 30000) { await page.waitForTimeout(250); sp = await page.evaluate(() => window.__game.P.car.speed); if (sp > 2) break; }
  await page.keyboard.up('KeyW');
  if (sp <= 2) await fail("l'auto non accelera");
}
console.log('✓ si guida');

// --- funzioni in stile GTA V ---
const radio = await page.evaluate(() => {
  const g = window.__game, before = g.station; g.radioSwitch();
  return { before, after: g.station, stations: g.STATIONS.length };
});
if (radio.stations < 2 || radio.after === radio.before) await fail('la radio non cambia stazione');
console.log('✓ radio in auto');

const gar = await page.evaluate(() => {
  const g = window.__game, before = g.P.car.spec.maxV;
  g.tuneCar(g.P.car, 1); g.paintCar(g.P.car, '#ff00ff');
  return { tuned: g.P.car.spec.maxV > before, hex: g.P.car.mesh.userData.bodyMats[0].color.getHexString() };
});
if (!gar.tuned || gar.hex !== 'ff00ff') await fail('officina: elaborazione o vernice non applicate');
console.log('✓ officina e personalizzazione');

const crash = await page.evaluate(() => {
  const g = window.__game, c = g.P.car;
  const before = c.health;
  g.damageCar(c, 40, true);
  const after = c.health;
  g.repairCar(c);
  return { before, after, repaired: c.health, mass: c.mass };
});
if (!(crash.after < crash.before) || crash.repaired !== 100 || !(crash.mass > 500)) await fail('danni/riparazione auto: ' + JSON.stringify(crash));
console.log('✓ danni, massa e riparazione auto');

await page.evaluate(() => window.__game.crime(2));
const wanted = await page.evaluate(async () => {
  const g = window.__game, t0 = performance.now();
  while (performance.now() - t0 < 30000 && !g.cops.length) await new Promise(r => setTimeout(r, 300));
  return { lvl: g.wanted.level, cops: g.cops.length };
});
if (wanted.lvl < 2 || wanted.cops < 1) await fail('ricercato o polizia non attivi: ' + JSON.stringify(wanted));
console.log('✓ ricercato e inseguimento');
await page.evaluate(() => window.__game.clearWanted());
await page.waitForTimeout(500);

// il rendering software può essere lentissimo: si aspetta che il sole cambi davvero
const day = await page.evaluate(async () => {
  const g = window.__game; const wait = async (cond) => { const t0 = performance.now(); while (performance.now() - t0 < 8000 && !cond()) await new Promise(r => setTimeout(r, 100)); };
  g.setTod(23); await wait(() => g.sunIntensity < 0.5); const night = g.sunIntensity;
  g.setTod(12); await wait(() => g.sunIntensity > 1.5); const noon = g.sunIntensity;
  return { night, noon };
});
if (!(day.night < day.noon)) await fail('ciclo giorno/notte non cambia il sole: ' + JSON.stringify(day));
console.log('✓ ciclo giorno/notte');

// luce e meteo reali, poi "sempre giorno"
const light = await page.evaluate(async () => {
  const g = window.__game; // sui server di GitHub il gioco gira in rendering software, molto lento: attese generose
  const wait = async (cond) => { const t0 = performance.now(); while (performance.now() - t0 < 60000 && !cond()) await new Promise(r => setTimeout(r, 200)); };
  g.setLightMode('reale', true); await wait(() => g.weatherState === 'ok' && g.rainOn);
  const real = { state: g.weatherState, label: g.weather && g.weather.label, rain: g.rainOn, clock: document.getElementById('clock').textContent };
  g.setLightMode('giorno', true); await wait(() => g.sunIntensity > 1.5 && !g.rainOn);
  const always = { sun: g.sunIntensity, rain: g.rainOn, y: g.sunDir.y, mode: g.lightMode };
  return { real, always };
});
if (light.real.state !== 'ok' || !light.real.rain) await fail('meteo reale non applicato: ' + JSON.stringify(light));
if (light.always.sun < 1.5 || light.always.rain || light.always.y < 0.5) await fail('modalità sempre giorno non funzionante: ' + JSON.stringify(light));
console.log('✓ meteo reale (' + light.real.label + ', ' + light.real.clock + ') e sempre giorno');

await page.evaluate(() => {
  const g = window.__game; if (g.P.car) { g.P.car.speed = 0; g.P.car.vf = 0; g.P.car.vel.set(0, 0); g.toggleCar(); }
});
await page.waitForTimeout(300);

const hurt = await page.evaluate(() => { const g = window.__game; g.damage(30); return { hp: g.hp, armor: g.armor }; });
if (hurt.hp >= 100) await fail('la salute non scende dopo un danno');
console.log('✓ salute e armatura');

// sui server lenti un fotogramma può durare più di un secondo: si riprova finché il panino è preso
const found = await page.evaluate(async () => {
  const g = window.__game; const t0 = performance.now();
  while (performance.now() - t0 < 30000 && g.stats.panini < 1) {
    const p = g.panini.find(q => !q.got); if (!p) return false;
    g.P.x = p.x; g.P.z = p.z; await new Promise(r => setTimeout(r, 400));
  }
  return true;
});
const panini = await page.evaluate(() => window.__game.stats.panini);
if (!found || panini < 1) await fail('collezionabile non raccolto');
console.log('✓ panini collezionabili');

const qual = await page.evaluate(async () => {
  const g = window.__game, seen = [];
  for (const q of ['bassa', 'media', 'alta']) { g.GFX.setQuality(q, false); await new Promise((r) => setTimeout(r, 300)); seen.push(g.GFX.level + (g.GFX.aoPass ? '+AO' : '')); }
  return seen;
});
if (qual.join() !== 'bassa,media,alta+AO') await fail('qualità grafica non applicata: ' + qual.join());
console.log('✓ qualità grafica: ' + qual.join(' → '));

const phone = await page.evaluate(() => { const g = window.__game; g.openPhone(); const open = document.getElementById('phone').style.display === 'block'; g.closePhone(); return open; });
if (!phone) await fail('telefono non si apre');
console.log('✓ telefono');

// pugni: un pedone messo davanti deve cadere dopo tre colpi e far scattare il ricercato
const punch = await page.evaluate(async () => {
  const g = window.__game;
  if (g.P.car) { g.P.car.vf = 0; g.P.car.vel.set(0, 0); g.toggleCar(); }
  const p = g.peds.find(x => !x.inCar && !x.waiting) || g.peds[0];
  for (const q of g.peds) if (q !== p) { q.ai = null; q.x += 500; q.z += 500; }
  p.ai = null; p.fleeT = 0; p.fightT = 0; p.down = 0; p.dodge = 0; p.wound = 0;
  g.P.y = 0; g.P.vx = g.P.vz = 0;
  p.x = g.P.x + 1.2; p.z = g.P.z;
  g.P.h = Math.atan2(p.x - g.P.x, p.z - g.P.z);
  g.punch();
  const first = p.wound || 0;
  const wait = async () => { const t0 = performance.now(); while (performance.now() - t0 < 12000 && g.punchState.t > 0.01) await new Promise(r => setTimeout(r, 100)); };
  for (let i = 0; i < 3; i++) {
    await wait();
    p.x = g.P.x + 1.2; p.z = g.P.z;
    g.P.h = Math.atan2(p.x - g.P.x, p.z - g.P.z);
    g.punch();
  }
  await new Promise(r => setTimeout(r, 400));
  return { first, down: p.down > 0, wanted: g.wanted.level };
});
if (punch.first < 1 || !punch.down || punch.wanted < 1) await fail('i pugni non funzionano: ' + JSON.stringify(punch));
console.log('✓ pugni: pedone a terra, ricercato', punch.wanted);
await page.evaluate(() => window.__game.clearWanted());

// Ortofrutta: deve stare al piano terra del palazzo della mappa, senza
// invadere la carreggiata di via Venti Settembre.
const orto = await page.evaluate(() => {
  const g = window.__game, o = g.orto;
  if (!o) return { ok: false, why: 'Ortofrutta non costruita' };
  const roads = g.W.D.roads.filter(r => /venti settembre/i.test(r.n || ''));
  if (!roads.length) return { ok: false, why: 'via Venti Settembre non trovata' };
  let minClear = 1e9, half = 2.75;
  const bad = [];
  for (const r of roads) {
    half = Math.max(half, (r.w || 5.5) / 2);
    for (let i = 0; i < r.p.length - 2; i += 2) {
      const x0 = r.p[i], z0 = r.p[i + 1], x1 = r.p[i + 2], z1 = r.p[i + 3];
      for (let k = 0; k <= 20; k++) {
        const t = k / 20, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
        if (Math.hypot(x - o.x, z - o.z) > 70) continue;
        for (const f of o.footprints) {
          const dx = Math.max(f.minx - x, 0, x - f.maxx), dz = Math.max(f.minz - z, 0, z - f.maxz);
          minClear = Math.min(minClear, Math.hypot(dx, dz));
        }
      }
      for (let k = 0; k <= 4; k++) {
        const t = k / 4, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
        if (Math.hypot(x - o.x, z - o.z) <= 50 && g.W.insideBuilding(x, z)) bad.push([Math.round(x), Math.round(z)]);
      }
    }
  }
  return { ok: true, minClear: Math.round(minClear * 10) / 10, half, bad, door: o.door, poi: { x: o.x, z: o.z } };
});
if (!orto.ok) await fail('Ortofrutta: ' + orto.why);
if (orto.minClear < orto.half) await fail('l\'Ortofrutta invade via Venti Settembre: ' + JSON.stringify(orto));
if (orto.bad.length) await fail('via Venti Settembre bloccata dai palazzi: ' + JSON.stringify(orto.bad.slice(0, 4)));
console.log('✓ Ortofrutta fuori dalla strada, via libera (' + orto.minClear + ' m dal centro strada)');

const fumbo = await page.evaluate(() => window.__game.fumbo);
if (!fumbo || (fumbo.visible && fumbo.inside)) await fail('Fumbo è dentro il palazzo: ' + JSON.stringify(fumbo));
const fumboMove = await page.evaluate(() => {
  const g = window.__game, a = g.fumbo; let moved = 0, inside = false;
  for (let i = 0; i < 320; i++) {
    g.stepFumbo(0.08);
    const b = g.fumbo; if (!b) break;
    moved = Math.max(moved, Math.hypot(b.x - a.x, b.z - a.z));
    if (b.inside) inside = true;
  }
  return { moved: Math.round(moved * 10) / 10, inside };
});
if (fumboMove.inside || fumboMove.moved < 1) await fail('Fumbo non si muove fuori dal negozio: ' + JSON.stringify(fumboMove));
console.log('✓ Fumbo cammina fuori dal negozio (' + fumboMove.moved + ' m)');

const race = await page.evaluate(async () => {
  const g = window.__game;
  if (g.P.car) { g.P.car.vf = 0; g.P.car.vel.set(0, 0); g.toggleCar(); }
  if (!g.mission) {
    g.startMissionById('race');
    await new Promise(r => setTimeout(r, 400));
  }
  // Gaspo parte quando il giocatore è in auto: per la simulazione si sale
  if (!g.P.car && g.raceCar) { g.P.x = g.raceCar.x + 1; g.P.z = g.raceCar.z; g.toggleCar(); }
  const m = g.mission, g0 = g.gaspo, gr = g.gaspoRace;
  return { id: m && m.id, steps: m && m.total, ferrari: !!(g.raceCar && g.raceCar.type === 'ferrari'), gaspo: !!g0, beer: !!(g0 && g0.beer), rival: !!gr, legs: gr && gr.legs };
});
if (race.id !== 'race' || race.steps < 2 || !race.ferrari) await fail('missione sfida Ferrari non avviata: ' + JSON.stringify(race));
if (!race.gaspo || !race.beer || !race.rival || race.legs < 2) await fail('Gaspo o la sua auto non ci sono: ' + JSON.stringify(race));
console.log('✓ sfida in paese: Ferrari e', race.steps, 'tappe');
const gaspoSim = await page.evaluate(() => {
  const g = window.__game; if (!g.gaspoRace) return { active: false, ended: true, i: 0 };
  let i = 0;
  for (; i < 4000 && g.gaspoRace; i++) g.stepGaspo(0.08);
  return { active: !!g.gaspoRace, ended: !g.mission, i };
});
if (gaspoSim.active) await fail('Gaspo si incastra nel percorso della sfida: ' + JSON.stringify(gaspoSim));
console.log('✓ Gaspo completa il percorso della sfida');

const supercars = await page.evaluate(() => {
  const v = window.__game.vehicles;
  const f = v.filter(x => x.type === 'ferrari'), p = v.filter(x => x.type === 'porsche');
  return { ferrari: f.length, porsche: p.length, maxV: Math.max(0, ...f.map(x => x.spec.maxV), ...p.map(x => x.spec.maxV)) };
});
if (supercars.ferrari < 1 || supercars.porsche < 1 || supercars.maxV < 70) await fail('Ferrari/Porsche mancanti o lente: ' + JSON.stringify(supercars));
console.log('✓ Ferrari e Porsche in giro', JSON.stringify(supercars));

const counts = await page.evaluate(() => ({ veicoli: window.__game.vehicles.length, pedoni: window.__game.peds.length, missioni: window.__game.givers.length, panini: window.__game.panini.length, stunt: window.__game.stunts.length }));
console.log('✓ mondo popolato', JSON.stringify(counts));
if (errors.length) await fail('errori nella pagina:\n' + errors.join('\n'));
console.log('✓ nessun errore JavaScript');
await browser.close();
