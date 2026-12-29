// Applica il rilievo (data/rilievo/*.json) ai dati della mappa durante la build.
// data/moglia.json non viene toccato: resta il derivato di OpenStreetMap.
import fs from 'node:fs';

const leggi = (f) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')).edifici : {});
const TETTI = { falde: 'gable', padiglione: 'hip', piano: 'flat' };

// stesso calcolo di area_baricentro() e dell'id in tools/rilievo/comune.py
export function idEdificio(p) {
  let a = 0, cx = 0, cz = 0; const n = p.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const x1 = p[i * 2] - p[0], z1 = p[i * 2 + 1] - p[1], x2 = p[j * 2] - p[0], z2 = p[j * 2 + 1] - p[1];
    const k = x1 * z2 - x2 * z1; a += k; cx += (x1 + x2) * k; cz += (z1 + z2) * k;
  }
  return [p[0] + cx / (3 * a), p[1] + cz / (3 * a)];
}

export function applicaRilievo(D, dir = 'data/rilievo') {
  const alt = leggi(dir + '/altezze.json'), fac = leggi(dir + '/facciate.json');
  const conti = { altezze: 0, corpi: 0, colori: 0, orfani: 0 };
  const voci = new Map();
  for (const [src, tipo] of [[alt, 'a'], [fac, 'f']]) for (const [id, r] of Object.entries(src)) {
    if (r.stato !== 'ok') continue;
    if (!voci.has(id)) voci.set(id, { x: r.x, z: r.z, area: r.area });
    voci.get(id)[tipo] = r;
  }
  if (!voci.size) return conti;
  // l'aggancio è sul baricentro con tolleranza: Python e JS possono arrotondare diversamente l'ultimo decimale
  const griglia = new Map();
  D.buildings.forEach((b, i) => {
    const [x, z] = idEdificio(b.p), k = Math.round(x) + ',' + Math.round(z);
    if (!griglia.has(k)) griglia.set(k, []);
    griglia.get(k).push([x, z, i]);
  });
  const nuovi = [];
  for (const v of voci.values()) {
    let best = -1, bd = 0.2;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const [x, z, bi] of griglia.get((Math.round(v.x) + i) + ',' + (Math.round(v.z) + j)) || []) {
        const d = Math.hypot(x - v.x, z - v.z); if (d < bd) { bd = d; best = bi; }
      }
    }
    if (best < 0) { conti.orfani++; continue; }
    const b = D.buildings[best], { a = {}, f = {} } = v;
    if (f.h || a.h) { b.h = f.h || a.h; conti.altezze++; }
    if (f.col) { b.col = f.col; b.mis = 1; conti.colori++; }
    if (f.tc) b.tc = f.tc;
    if (f.tetto) b.roof = TETTI[f.tetto];
    if (b.roof === 'flat') b.flat = true;
    if (a.parti && a.parti.length > 1 && !f.h) {
      // il corpo più grande prende il posto dell'edificio (l'indice serve a roofs.json), gli altri vanno in coda
      const [primo, ...altri] = a.parti;
      const comune = { k: b.k, src: best, ...(b.col && { col: b.col, mis: 1 }), ...(b.tc && { tc: b.tc }), ...(b.roof && { roof: b.roof }), ...(b.flat && { flat: true }) };
      b.p = primo.p; b.h = primo.h;
      for (const q of altri) nuovi.push({ ...comune, p: q.p, h: q.h });
      conti.corpi += a.parti.length;
    }
  }
  D.buildings.push(...nuovi);
  return conti;
}
