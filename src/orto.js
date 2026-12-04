// Ortofrutta Bergamini, Via XX Settembre 16.
// Il negozio non è un edificio nuovo: sta al piano terra del palazzo che c'è
// già su OpenStreetMap (way 771). Così la sagoma è quella vera della mappa e
// non si costruiscono volumi che invadono via XX Settembre.
// La posizione del POI viene da data/poi-locali.json.
import * as THREE from 'three';
import { rng } from './util.js';

const R = rng(731);

function pointInPoly(x, z, p) {
  let ok = false; const n = p.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const xi = p[i * 2], zi = p[i * 2 + 1], xj = p[j * 2], zj = p[j * 2 + 1];
    if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) ok = !ok;
  }
  return ok;
}

function makeEdges(p) {
  const n = p.length / 2, out = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const x0 = p[i * 2], z0 = p[i * 2 + 1], x1 = p[j * 2], z1 = p[j * 2 + 1];
    const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz);
    if (L < 0.4) continue;
    const tx = dx / L, tz = dz / L;
    let nx = -tz, nz = tx;
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    // normale verso l'esterno: se il punto appena fuori è dentro il palazzo, girala
    if (pointInPoly(mx + nx * 0.45, mz + nz * 0.45, p)) { nx = -nx; nz = -nz; }
    out.push({ x0, z0, x1, z1, dx, dz, L, tx, tz, nx, nz, mx, mz });
  }
  return out;
}

function edgeDist(px, pz, e) {
  const t = Math.max(0, Math.min(1, ((px - e.x0) * e.dx + (pz - e.z0) * e.dz) / (e.L * e.L)));
  return { d: Math.hypot(px - (e.x0 + e.dx * t), pz - (e.z0 + e.dz * t)), t };
}

export function prepareOrtofrutta(D) {
  const poi = (D.pois || []).find(p => p.n === 'Ortofrutta Bergamini');
  if (!poi) return null;
  // il palazzo più vicino al POI: prima quello che lo contiene, poi quello con
  // il muro più vicino. Il bbox da solo non basta (qui è un isolato intero).
  let bld = null, bestScore = 1e9, bestInside = false;
  for (const b of D.buildings || []) {
    const p = b.p, xs = p.filter((_, i) => i % 2 === 0), zs = p.filter((_, i) => i % 2 === 1);
    const minx = Math.min(...xs), maxx = Math.max(...xs), minz = Math.min(...zs), maxz = Math.max(...zs);
    if (poi.x < minx - 8 || poi.x > maxx + 8 || poi.z < minz - 8 || poi.z > maxz + 8) continue;
    const edges = makeEdges(p);
    let d = 1e9;
    for (const e of edges) d = Math.min(d, edgeDist(poi.x, poi.z, e).d);
    const inside = pointInPoly(poi.x, poi.z, p);
    const score = (inside ? 0 : d) + Math.abs((maxx - minx) * (maxz - minz)) * 1e-6;
    if (score < bestScore) { bestScore = score; bld = b; bestInside = inside; }
  }
  if (!bld) return null;
  // tutto lo stabile prende il colore marrone/ocra dell'Ortofrutta
  bld.col = '#b5651d';
  const edges = makeEdges(bld.p);

  // muro della porta: il più vicino al POI
  let door = null, doorD = 1e9, doorT = 0.5;
  for (const e of edges) {
    if (e.L < 2) continue;
    const r = edgeDist(poi.x, poi.z, e);
    if (r.d < doorD) { doorD = r.d; door = e; doorT = r.t; }
  }
  // facciata principale: il muro lungo più vicino al POI
  let front = null, frontD = 1e9;
  for (const e of edges) {
    if (e === door || e.L < 4) continue;
    const r = edgeDist(poi.x, poi.z, e);
    if (r.d < frontD) { frontD = r.d; front = e; }
  }
  // facciata laterale: un altro muro lungo vicino alla facciata principale
  let side = null, sideD = 1e9;
  if (front) for (const e of edges) {
    if (e === door || e === front || e.L < 4) continue;
    const d = Math.hypot(e.mx - front.mx, e.mz - front.mz);
    const dot = Math.abs(e.nx * front.nx + e.nz * front.nz);
    if (d < 9 && dot < 0.6 && d < sideD) { sideD = d; side = e; }
  }
  return { poi, bld, edges, door, front, side, doorD, doorT, bestInside };
}

export function buildOrtofrutta(D, W, scene, prep) {
  if (!prep || !prep.door) return null;
  const { poi, door, front, side } = prep;
  const group = new THREE.Group();
  scene.add(group);
  const M = (c) => new THREE.MeshLambertMaterial({ color: c });
  const ochre = M('#b5651d'), trim = M('#efe9dc'), darkTrim = M('#6b4a3a');
  const glass = M('#2f4a3c'), frame = M('#f1ede4'), doorMat = M('#3a2c22');
  const crateMat = M('#a87c52');

  const at = (e, s, out) => ({
    x: e.x0 + e.tx * s + e.nx * out,
    z: e.z0 + e.tz * s + e.nz * out,
    ry: Math.atan2(e.nx, e.nz),
  });
  const add = (geo, mat, p, y) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(p.x, y, p.z); m.rotation.y = p.ry;
    m.castShadow = true; m.receiveShadow = true; group.add(m); return m;
  };
  const boxAt = (w, h, d, mat, e, s, out, y) => add(new THREE.BoxGeometry(w, h, d), mat, at(e, s, out), y);

  // zoccolo colorato al piano terra sui muri del negozio (compreso l'angolo)
  const band = new Set([door, front, side].filter(Boolean));
  for (const e of prep.edges) if (e.L >= 0.5 && Math.hypot(e.mx - poi.x, e.mz - poi.z) < 3.6) band.add(e);
  for (const e of band) {
    boxAt(e.L - 0.05, 3.28, 0.30, ochre, e, e.L / 2, 0.15, 1.64);
    boxAt(e.L, 0.16, 0.42, trim, e, e.L / 2, 0.13, 3.34);
    boxAt(e.L, 0.42, 0.34, darkTrim, e, e.L / 2, 0.10, 0.21);
  }

  // vetrine sulla facciata principale
  const windowAt = (e, s, w = 2.6, h = 1.9) => {
    boxAt(w + 0.18, h + 0.18, 0.10, frame, e, s, 0.37, 1.58);
    boxAt(w, h, 0.08, glass, e, s, 0.44, 1.58);
    boxAt(0.08, h, 0.06, frame, e, s, 0.50, 1.58);
    boxAt(w + 0.18, 0.12, 0.24, trim, e, s, 0.47, 0.58);
  };
  if (front) {
    windowAt(front, Math.min(2.1, front.L * 0.25));
    windowAt(front, Math.max(front.L - 2.1, front.L * 0.7));
    // tenda bianca larga sopra le vetrine
    const aw = Math.min(6.6, front.L - 1);
    boxAt(aw, 0.14, 1.25, M('#f0ece4'), front, front.L / 2, 0.76, 2.76);
    boxAt(aw, 0.28, 0.06, M('#e2dccf'), front, front.L / 2, 1.38, 2.62);
    // insegna sul lato strada (world.js ne mette già una sul lato della porta)
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = 'rgba(28,32,30,0.94)'; ctx.fillRect(0, 0, 512, 96);
    ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 3; ctx.strokeRect(4, 4, 504, 88);
    ctx.fillStyle = '#fff'; ctx.font = '700 38px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('Ortofrutta Bergamini', 256, 50);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(4.6, front.L - 1.2), 0.68), new THREE.MeshBasicMaterial({ map: tex }));
    const sp = at(front, front.L / 2, 0.28); sign.position.set(sp.x, 3.92, sp.z); sign.rotation.y = sp.ry;
    group.add(sign);
  }
  if (side && side.L >= 5) windowAt(side, side.L / 2, 2.8, 2.0);

  // porta sul muro più vicino al POI
  const doorS = Math.max(1.0, Math.min(door.L - 1.0, prep.doorT * door.L));
  boxAt(1.45, 2.45, 0.12, frame, door, doorS, 0.37, 1.23);
  boxAt(1.25, 2.30, 0.10, doorMat, door, doorS, 0.44, 1.18);
  boxAt(0.08, 2.30, 0.05, M('#efe9dc'), door, doorS + 0.42, 0.50, 1.18);

  // ceste di frutta fuori dalla porta e sotto le vetrine
  const crate = (e, s, out, colors) => {
    const p = at(e, s, out);
    add(new THREE.BoxGeometry(0.62, 0.26, 0.44), crateMat, p, 0.13);
    for (let i = 0; i < 6; i++) {
      const fm = M(colors[i % colors.length]);
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.065, 0), fm);
      m.position.set(p.x - 0.2 + (i % 3) * 0.14, 0.31, p.z - 0.06 + Math.floor(i / 3) * 0.13);
      m.castShadow = true; group.add(m);
    }
  };
  crate(door, Math.max(0.5, doorS - 1.05), 0.95, ['#e67e22', '#c0392b']);
  if (front) {
    crate(front, Math.min(2.1, front.L * 0.25) - 0.9, 1.0, ['#e67e22', '#f1c40f']);
    crate(front, Math.max(front.L - 2.1, front.L * 0.7) + 0.9, 1.0, ['#c0392b', '#7cb342']);
  }

  // percorso di Fumbo: solo fuori, sul marciapiede davanti alla porta e alle
  // vetrine. Tutti i punti stanno almeno 2 m fuori dal muro, così non entra.
  const doorOut = at(door, doorS, 1.8);
  const npcPath = [
    { x: doorOut.x, z: doorOut.z, wait: 2.5 },
    { ...at(door, door.L - 0.08, 2.2), wait: 1.5 },
    { ...at(front, 0.7, 2.1), wait: 2 },
    { ...at(front, 2.6, 2.3), wait: 2.5 },
    { ...at(front, 4.4, 2.1), wait: 2 },
    { ...at(front, 6.2, 2.3), wait: 2.5 },
    { ...at(front, front.L - 0.6, 2.1), wait: 3 },
    { ...at(front, 4.4, 2.3), wait: 2 },
    { ...at(front, 1.8, 2.1), wait: 2 },
  ].map(p => ({ x: p.x, z: p.z, wait: p.wait }));

  group.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(group);
  const footprints = [];
  group.traverse((o) => {
    if (!o.isMesh) return;
    const b = new THREE.Box3().setFromObject(o);
    footprints.push({ minx: b.min.x, maxx: b.max.x, minz: b.min.z, maxz: b.max.z });
  });
  return {
    doorOut: { x: doorOut.x, z: doorOut.z },
    poi, npcPath, bounds, footprints,
    walls: { door, front, side },
    doorWall: door, frontWall: front,
    group,
  };
}
