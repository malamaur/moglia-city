import * as THREE from 'three';
import { GeoBuilder, canvasTex, noise, rng, signedArea, simplifyPoly, Grid, pointInPoly, makeLabel } from './util.js';

const DRIVABLE = new Set(['primary', 'secondary', 'tertiary', 'secondary_link', 'residential', 'unclassified', 'living_street', 'service']);
const WALK = new Set([...DRIVABLE, 'pedestrian', 'footway', 'path', 'cycleway', 'track']);

export function buildWorld(D, scene) {
  const R = rng(42);
  const QUAL = D.quality || 'high'; // high | mobile | low
  const [ex0, ez0, ex1, ez1] = D.ext;
  const PAD = 400;
  const W = {
    D, ext: D.ext,
    segGrid: new Grid(ex0 - PAD, ez0 - PAD, ex1 + PAD, ez1 + PAD, 16), // building wall segments
    bldGrid: new Grid(ex0 - PAD, ez0 - PAD, ex1 + PAD, ez1 + PAD, 32), // building polygons
    roadGrid: new Grid(ex0 - PAD, ez0 - PAD, ex1 + PAD, ez1 + PAD, 24), // road segments
    segs: [], blds: [], roadSegs: [], gv: D.gv, adj: [], walkAdj: [], places: [],
  };

  // ---------- textures ----------
  const grassTex = canvasTex(256, 256, (c, w, h) => { noise(c, w, h, '#7d9a55', 0.22, 9000, R); }); grassTex.repeat.set(1, 1);
  const asphaltTex = canvasTex(256, 256, (c, w, h) => { noise(c, w, h, '#5a5d61', 0.25, 12000, R); });
  const walkTex = canvasTex(128, 128, (c, w, h) => {
    noise(c, w, h, '#b7b2a8', 0.15, 3000, R);
    c.strokeStyle = 'rgba(0,0,0,0.18)'; c.lineWidth = 2;
    for (let i = 0; i <= w; i += 32) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, h); c.stroke(); c.beginPath(); c.moveTo(0, i); c.lineTo(w, i); c.stroke(); }
  });
  // Facciate: 8 varianti per i piani alti, 6 per il piano terra, 3 per i capannoni.
  // Il colore per edificio resta applicato via vertex color, cosi' la stessa
  // variante cambia aspetto da un palazzo all'altro.
  const UP = [
    { wx: 34, wy: 24, ww: 60, wh: 76, shutters: '#3f5f3a', open: true },
    { wx: 28, wy: 28, ww: 72, wh: 68, shutters: '#5a4432', open: false },
    { wx: 40, wy: 22, ww: 48, wh: 82, shutters: null, balcony: true },
    { wx: 26, wy: 30, ww: 76, wh: 64, shutters: '#7b8a93', open: true, brick: true },
    { wx: 46, wy: 26, ww: 36, wh: 78, shutters: '#6b4f36', open: false },
    { wx: 30, wy: 24, ww: 68, wh: 72, shutters: '#2f4a5a', open: true, balcony: true },
    { wx: 38, wy: 34, ww: 52, wh: 58, shutters: null, brick: true },
    { wx: 24, wy: 26, ww: 80, wh: 74, shutters: '#4f5f3a', open: true },
  ];
  const wallTexs = UP.map((v, i) => canvasTex(128, 128, (c, w, h) => {
    noise(c, w, h, v.brick ? '#e4d6c4' : '#f5f0e8', 0.09, 1400 + i * 37, R);
    if (v.brick) {
      c.strokeStyle = 'rgba(120,70,50,0.16)'; c.lineWidth = 1;
      for (let y = 0; y < h; y += 7) {
        c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke();
        for (let x = (y / 7) % 2 ? 8 : 0; x < w; x += 16) { c.beginPath(); c.moveTo(x, y); c.lineTo(x, y + 7); c.stroke(); }
      }
    }
    // cornicione e fascia sotto il tetto
    c.fillStyle = 'rgba(255,255,255,0.40)'; c.fillRect(0, 0, w, 5);
    c.fillStyle = 'rgba(0,0,0,0.12)'; c.fillRect(0, 5, w, 2);
    c.fillStyle = 'rgba(0,0,0,0.10)'; c.fillRect(0, 124, w, 4);
    // cornice della finestra
    c.fillStyle = '#efe7d8'; c.fillRect(v.wx - 3, v.wy - 3, v.ww + 6, v.wh + 6);
    c.fillStyle = '#26313a'; c.fillRect(v.wx, v.wy, v.ww, v.wh);
    c.fillStyle = 'rgba(150,180,200,0.16)'; c.fillRect(v.wx + 3, v.wy + 3, (v.ww - 6) / 2, v.wh - 6);
    c.fillStyle = '#d8d0c0';
    c.fillRect(v.wx + v.ww / 2 - 1, v.wy + 2, 2, v.wh - 4);
    c.fillRect(v.wx + 2, v.wy + v.wh / 2 - 1, v.ww - 4, 2);
    if (v.shutters) {
      c.fillStyle = v.shutters;
      if (v.open) {
        c.fillRect(v.wx - 17, v.wy, 14, v.wh); c.fillRect(v.wx + v.ww + 3, v.wy, 14, v.wh);
        c.strokeStyle = 'rgba(0,0,0,0.30)';
        for (let y = v.wy + 3; y < v.wy + v.wh; y += 4) {
          c.beginPath(); c.moveTo(v.wx - 16, y); c.lineTo(v.wx - 4, y);
          c.moveTo(v.wx + v.ww + 4, y); c.lineTo(v.wx + v.ww + 16, y); c.stroke();
        }
      } else {
        c.fillRect(v.wx + 2, v.wy + 2, v.ww - 4, v.wh - 4);
        c.strokeStyle = 'rgba(0,0,0,0.30)';
        for (let y = v.wy + 5; y < v.wy + v.wh - 2; y += 4) { c.beginPath(); c.moveTo(v.wx + 3, y); c.lineTo(v.wx + v.ww - 3, y); c.stroke(); }
      }
    }
    if (v.balcony) {
      c.fillStyle = 'rgba(28,32,34,0.78)'; c.fillRect(v.wx - 12, v.wy + v.wh + 2, v.ww + 24, 3);
      c.fillStyle = 'rgba(28,32,34,0.60)';
      for (let x = v.wx - 11; x < v.wx + v.ww + 12; x += 4) c.fillRect(x, v.wy + v.wh - 9, 1, 11);
    }
    c.fillStyle = 'rgba(0,0,0,0.14)'; c.fillRect(v.wx - 5, v.wy + v.wh + 4, v.ww + 10, 2);
  }));

  // Piano terra: due campate da 3.3 m in una texture 256x128.
  const GR = [
    { door: false, shop: true, awning: '#8c3b32' },
    { door: true, shop: false, awning: null },
    { door: false, shop: false, garage: true },
    { door: true, shop: true, awning: '#2f5a4a' },
    { door: true, shop: false, awning: null, arch: true },
    { door: false, shop: true, awning: '#3a4a6a' },
  ];
  const gndTexs = GR.map((v, i) => canvasTex(256, 128, (c, w, h) => {
    noise(c, w, h, '#f3ece0', 0.09, 1800 + i * 41, R);
    c.fillStyle = 'rgba(0,0,0,0.18)'; c.fillRect(0, 112, w, 16); // zoccolo
    const bay = (x0, isDoor) => {
      // cornice
      c.fillStyle = '#e8e0d0'; c.fillRect(x0 + 6, 10, 76, 102);
      if (isDoor) {
        c.fillStyle = '#5b3a22'; c.fillRect(x0 + 12, 18, 64, 94);
        c.fillStyle = '#4a2e1a';
        c.fillRect(x0 + 15, 22, 27, 40); c.fillRect(x0 + 50, 22, 27, 40);
        c.fillRect(x0 + 15, 66, 27, 42); c.fillRect(x0 + 50, 66, 27, 42);
        c.fillStyle = '#c9a54a'; c.fillRect(x0 + 52, 84, 3, 8);
        if (v.arch) { c.fillStyle = '#d8cbb4'; c.beginPath(); c.arc(x0 + 44, 20, 32, Math.PI, 0); c.fill(); }
      } else if (v.garage) {
        c.fillStyle = '#8d8d88'; c.fillRect(x0 + 12, 22, 64, 90);
        for (let y = 26; y < 110; y += 6) { c.fillStyle = 'rgba(0,0,0,0.18)'; c.fillRect(x0 + 12, y, 64, 2); }
      } else {
        c.fillStyle = '#26313a'; c.fillRect(x0 + 12, 26, 64, 72);
        c.fillStyle = 'rgba(160,190,210,0.20)'; c.fillRect(x0 + 15, 29, 58, 30);
        c.fillStyle = '#d8d0c0'; c.fillRect(x0 + 42, 26, 3, 72);
        c.fillStyle = '#4a2e1a'; c.fillRect(x0 + 12, 96, 64, 16);
      }
      if (v.awning && !isDoor) {
        c.fillStyle = v.awning; c.fillRect(x0 + 4, 6, 80, 12);
        c.fillStyle = 'rgba(255,255,255,0.25)'; for (let x = x0 + 6; x < x0 + 84; x += 12) c.fillRect(x, 6, 6, 12);
      }
    };
    bay(0, v.door);
    bay(128, !v.door || v.shop);
    if (v.door && v.shop) { /* seconda campata gia' negozio */ }
  }));

  const IN = [
    { metal: true }, { metal: false, door: true }, { metal: true, door: true },
  ];
  const indTexs = IN.map((v, i) => canvasTex(128, 128, (c, w, h) => {
    c.fillStyle = v.metal ? '#d2d4d2' : '#dcd8ce'; c.fillRect(0, 0, w, h);
    if (v.metal) for (let x = 0; x < w; x += 8) { c.fillStyle = 'rgba(0,0,0,0.10)'; c.fillRect(x, 0, 3, h); }
    else for (let y = 0; y < h; y += 24) { c.fillStyle = 'rgba(0,0,0,0.08)'; c.fillRect(0, y, w, 1); }
    c.fillStyle = '#7d9fb0'; c.fillRect(10, 16, 108, 22);
    c.fillStyle = 'rgba(0,0,0,0.25)'; for (let x = 10; x < 118; x += 18) c.fillRect(x, 16, 2, 22);
    if (v.door) { c.fillStyle = '#9a9a95'; c.fillRect(30, 58, 68, 66); for (let y = 62; y < 124; y += 6) { c.fillStyle = 'rgba(0,0,0,0.16)'; c.fillRect(30, y, 68, 2); } }
  }));
  // Facciate "pulite" per gli edifici che ricevono finestre e portoni in 3D:
  // qui non si disegnano finestre, altrimenti si vedrebbero doppie.
  const PLAIN = [
    { base: '#f2eee7', brick: false, stone: false },
    { base: '#ece6dc', brick: false, stone: false },
    { base: '#ece4d6', brick: true, stone: false },
    { base: '#f1ede5', brick: false, stone: true },
  ];
  const plainTexs = PLAIN.map((v, i) => canvasTex(128, 128, (c, w, h) => {
    noise(c, w, h, v.base, 0.075, 1200 + i * 29, R);
    if (v.brick) {
      c.strokeStyle = 'rgba(120,70,50,0.14)'; c.lineWidth = 1;
      for (let y = 0; y < h; y += 7) {
        c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke();
        for (let x = (y / 7) % 2 ? 8 : 0; x < w; x += 16) { c.beginPath(); c.moveTo(x, y); c.lineTo(x, y + 7); c.stroke(); }
      }
    }
    if (v.stone) {
      c.strokeStyle = 'rgba(105,90,70,0.10)'; c.lineWidth = 1;
      for (let y = 0; y < h; y += 22) {
        c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke();
        for (let x = (y / 22) % 2 ? 14 : 0; x < w; x += 30) { c.beginPath(); c.moveTo(x, y); c.lineTo(x, y + 22); c.stroke(); }
      }
    }
    c.fillStyle = 'rgba(255,255,255,0.35)'; c.fillRect(0, 0, w, 4);
    c.fillStyle = 'rgba(0,0,0,0.12)'; c.fillRect(0, 4, w, 2);
    c.fillStyle = 'rgba(0,0,0,0.10)'; c.fillRect(0, 124, w, 4);
  }));
  const plainGndTexs = [0, 1, 2].map(i => canvasTex(256, 128, (c, w, h) => {
    noise(c, w, h, '#eae3d7', 0.075, 1500 + i * 37, R);
    c.fillStyle = 'rgba(0,0,0,0.22)'; c.fillRect(0, 106, w, 22);      // zoccolo
    c.fillStyle = 'rgba(255,255,255,0.25)'; c.fillRect(0, 0, w, 5);    // fascia
    c.fillStyle = 'rgba(0,0,0,0.06)';
    for (let y = 36; y < 104; y += 34) c.fillRect(0, y, w, 2);         // fughe
  }));

  // Texture del tetto volutamente neutra (grigio chiaro): il colore vero, campionato
  // dall'ortofoto, arriva dal vertex color. Incollare la foto sul tetto low-poly
  // sembrava una macchia: meglio colore reale + disegno pulito.
  const roofTex = canvasTex(128, 128, (c, w, h) => {
    noise(c, w, h, '#c6c0b7', 0.14, 3000, R);
    for (let y = 0; y < h; y += 16) { c.fillStyle = 'rgba(45,28,22,0.30)'; c.fillRect(0, y, w, 3); }
    for (let y = 0; y < h; y += 16) for (let x = (y / 16) % 2 ? 0 : 8; x < w; x += 16) { c.fillStyle = 'rgba(45,28,22,0.20)'; c.fillRect(x, y, 2, 16); }
  });
  const flatRoofTex = canvasTex(64, 64, (c, w, h) => noise(c, w, h, '#e2e0db', 0.16, 1500, R));
  W.tex = { grassTex };

  // Colori dei tetti campionati dall'ortofoto AGEA 2024 (CC BY 4.0) da
  // tools/orto2roofs.py. Se il file manca si usano i colori procedurali.
  const RF = D.roofs && D.roofs.colors ? D.roofs : null;

  // ---------- ground ----------
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), new THREE.MeshLambertMaterial({ map: grassTex }));
  grassTex.repeat.set(9000 / 14, 9000 / 14);
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

  // fields: stripes of crops outside the town to evoke the Po plain
  const fieldB = new GeoBuilder();
  const fieldCols = ['#9aa35a', '#b5a865', '#7f9a4e', '#a59a5c', '#8fa957', '#c2b37a', '#6f8f45'].map(c => new THREE.Color(c));

  // ---------- areas ----------
  const areaCol = { park: '#6f9a4a', pitch: '#4f8f3c', pool: '#4aa3c8', parking: '#8a8a86', cemetery: '#8b9b7a', wood: '#4f733a', farm: '#a8a35a', farmyard: '#a39978', industrial: '#a29d93', residential: null, square: '#c9bfae', water: '#3f7fa3' };
  const areaB = new GeoBuilder(); const waterB = new GeoBuilder();
  W.parkPolys = [];
  for (const a of D.areas) {
    const col = areaCol[a.k]; if (!col) continue;
    const p = a.p; const contour = []; for (let i = 0; i < p.length; i += 2) contour.push(new THREE.Vector2(p[i], p[i + 1]));
    if (contour.length < 3) continue;
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    const y = a.k === 'water' ? 0.03 : 0.025 + (a.k === 'parking' || a.k === 'square' ? 0.01 : 0);
    const b = a.k === 'water' ? waterB : areaB; const c = new THREE.Color(col);
    for (const t of tris) {
      const A = contour[t[0]], B = contour[t[1]], C = contour[t[2]];
      const pts = [[A.x, y, A.y, A.x / 8, A.y / 8], [B.x, y, B.y, B.x / 8, B.y / 8], [C.x, y, C.y, C.x / 8, C.y / 8]];
      const ny = (B.y - A.y) * (C.x - A.x) - (B.x - A.x) * (C.y - A.y);
      if (ny >= 0) b.tri(pts[0], pts[1], pts[2], c); else b.tri(pts[0], pts[2], pts[1], c);
    }
    if (a.k === 'park' || a.k === 'wood' || a.k === 'cemetery') W.parkPolys.push(a);
  }
  const areaMesh = new THREE.Mesh(areaB.build(), new THREE.MeshLambertMaterial({ vertexColors: true, map: grassTex.clone() }));
  areaMesh.material.map.repeat.set(1, 1); areaMesh.receiveShadow = true; scene.add(areaMesh);

  // ---------- ribbons (roads, canals, rail) ----------
  function ribbon(b, p, w, y, col, uvs = 0.15, joints = true) {
    const hw = w / 2;
    for (let i = 0; i < p.length - 2; i += 2) {
      const x0 = p[i], z0 = p[i + 1], x1 = p[i + 2], z1 = p[i + 3];
      const dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz); if (l < 0.01) continue;
      const nx = -dz / l * hw, nz = dx / l * hw;
      const A = [x0 + nx, y, z0 + nz, (x0 + nx) * uvs, (z0 + nz) * uvs], B = [x0 - nx, y, z0 - nz, (x0 - nx) * uvs, (z0 - nz) * uvs];
      const C = [x1 - nx, y, z1 - nz, (x1 - nx) * uvs, (z1 - nz) * uvs], E = [x1 + nx, y, z1 + nz, (x1 + nx) * uvs, (z1 + nz) * uvs];
      upQuad(b, A, B, C, E, col);
    }
    if (joints) for (let i = 0; i < p.length; i += 2) disc(b, p[i], p[i + 1], hw, y, col, uvs);
  }
  function upTri(b, A, B, C, col) {
    const ny = (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]);
    if (ny >= 0) b.tri(A, B, C, col); else b.tri(A, C, B, col);
  }
  function upQuad(b, A, B, C, E, col) { upTri(b, A, B, C, col); upTri(b, A, C, E, col); }
  function disc(b, x, z, r, y, col, uvs) {
    const n = 10; const c = [x, y, z, x * uvs, z * uvs];
    for (let k = 0; k < n; k++) {
      const a0 = k / n * Math.PI * 2, a1 = (k + 1) / n * Math.PI * 2;
      const P = [x + Math.cos(a0) * r, y, z + Math.sin(a0) * r], Q = [x + Math.cos(a1) * r, y, z + Math.sin(a1) * r];
      P.push(P[0] * uvs, P[2] * uvs); Q.push(Q[0] * uvs, Q[2] * uvs);
      upTri(b, c, P, Q, col);
    }
  }

  // water lines & rail
  const railB = new GeoBuilder();
  for (const l of D.lines) {
    if (l.k === 'water') {
      ribbon(areaB2(), l.p, l.w + 3, 0.028, new THREE.Color('#5e7f45'));
      ribbon(waterB, l.p, l.w, 0.035, new THREE.Color('#3f7fa3'));
    } else ribbon(railB, l.p, l.w, 0.03, new THREE.Color('#8c8577'), 0.3);
  }
  function areaB2() { return areaB; }
  const waterMesh = new THREE.Mesh(waterB.build(), new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 90, specular: 0x88aacc }));
  waterMesh.receiveShadow = true; scene.add(waterMesh);
  scene.add(new THREE.Mesh(railB.build(), new THREE.MeshLambertMaterial({ vertexColors: true })));
  // rebuild area mesh with canal banks included
  areaMesh.geometry.dispose(); areaMesh.geometry = areaB.build();

  // ---------- buildings (needed before roads for sidewalk decision) ----------
  const palette = ['#efe3c8', '#f2d9a8', '#e8c49a', '#f0cfb8', '#e5b48f', '#f3e7d0', '#ddc9a3', '#f1dcc0', '#e9d2a0', '#d9a882', '#f4ead9', '#e7c7a5',
    '#f2efe8', '#e6e1d6', '#e8cfc4', '#d8d2c4', '#ede0c8', '#e0d4c8', '#efe6d6', '#dcd6c8'].map(c => new THREE.Color(c));

  // La griglia stradale serve gia' qui: da essa dipende quali muri sono visti
  // dalla strada e quindi ricevono finestre, portoni e cornicioni in 3D.
  D.roads.forEach((r, ri) => {
    const p = r.p;
    for (let i = 0; i < p.length - 2; i += 2) {
      W.roadSegs.push([p[i], p[i + 1], p[i + 2], p[i + 3], ri]);
      W.roadGrid.addBox(p[i], p[i + 1], p[i + 2], p[i + 3], W.roadSegs.length - 1);
    }
  });
  const facadeTmp = [];
  const roadFacing = (mx, mz, nx, nz) => {
    const px = mx + nx * 5, pz = mz + nz * 5;
    W.roadGrid.query(px, pz, 12, facadeTmp);
    for (const si of facadeTmp) {
      const s = W.roadSegs[si];
      if (((s[0] + s[2]) / 2 - mx) * nx + ((s[1] + s[3]) / 2 - mz) * nz <= 0) continue;
      if (segDist(px, pz, s) < 10) return true;
    }
    return false;
  };
  // edificio che contiene il punto (per agganciare negozi e insegne a quello giusto)
  const buildingAt = (x, z) => {
    W.bldGrid.query(x, z, 0.1, facadeTmp);
    for (const bi of facadeTmp) {
      const b = W.blds[bi];
      if (x > b.minx && x < b.maxx && z > b.minz && z < b.maxz && pointInPoly(x, z, b.p)) return b;
    }
    return null;
  };

  const wallBs = wallTexs.map(() => new GeoBuilder()), gndBs = gndTexs.map(() => new GeoBuilder()), indBs = indTexs.map(() => new GeoBuilder());
  const plainBs = plainTexs.map(() => new GeoBuilder()), plainGndBs = plainGndTexs.map(() => new GeoBuilder());
  const roofB = new GeoBuilder(), flatB = new GeoBuilder();
  const white = new THREE.Color(1, 1, 1);
  for (let bi = 0; bi < D.buildings.length; bi++) {
    const bd = D.buildings[bi];
    let p = simplifyPoly(bd.p);
    if (p.length < 6) continue;
    if (signedArea(p) > 0) { const q = []; for (let i = p.length - 2; i >= 0; i -= 2) q.push(p[i], p[i + 1]); p = q; }
    const n = p.length / 2, h = bd.h;
    const kind = bd.k;
    const isInd = kind === 'i';
    const hidden = !!bd.hidden;
    // Dettagli 3D solo nel centro abitato: le frazioni lontane restano leggere.
    let bx0 = 1e9, bz0 = 1e9, bx1 = -1e9, bz1 = -1e9;
    for (let i = 0; i < n; i++) {
      const x = p[i * 2], z = p[i * 2 + 1];
      if (x < bx0) bx0 = x; if (x > bx1) bx1 = x;
      if (z < bz0) bz0 = z; if (z > bz1) bz1 = z;
    }
    const detailR = QUAL === 'mobile' ? 1000 : 1600;
    const nearTown = Math.hypot((bx0 + bx1) / 2, (bz0 + bz1) / 2) < detailR;
    // Se almeno un muro dà sulla strada l'edificio riceve dettagli 3D su tutti i
    // lati (altrimenti il retro resterebbe un muro cieco con la texture pulita).
    const facades = [], walls = [];
    let roadWalls = 0;
    if (QUAL !== 'low' && nearTown && !hidden && !isInd && kind !== 'x' && kind !== 'c' && h >= 3) {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const x0 = p[i * 2], z0 = p[i * 2 + 1], x1 = p[j * 2], z1 = p[j * 2 + 1];
        const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz);
        if (L < 2.5) continue;
        const tx = dx / L, tz = dz / L, nx = -tz, nz = tx;
        const w = { tx, tz, nx, nz, L, mx: (x0 + x1) / 2, mz: (z0 + z1) / 2 };
        walls.push(w);
        if (roadFacing(w.mx, w.mz, nx, nz)) roadWalls++;
      }
    }
    const detailed = roadWalls > 0;
    if (detailed) facades.push(...walls);
    const wb = isInd ? indBs[Math.floor(R() * indBs.length)]
      : detailed ? plainBs[Math.floor(R() * plainBs.length)]
        : wallBs[Math.floor(R() * wallBs.length)];
    const gb = detailed ? plainGndBs[Math.floor(R() * plainGndBs.length)] : gndBs[Math.floor(R() * gndBs.length)];
    let col = isInd ? new THREE.Color().setHSL(0.08 + R() * 0.5, 0.05 + R() * 0.12, 0.78 + R() * 0.12) : palette[Math.floor(R() * palette.length)].clone();
    if (kind === 'x') col = new THREE.Color('#9a8f80');
    if (kind === 'c') col = new THREE.Color('#e6cfa8');
    if (bd.col) col = new THREE.Color(bd.col);
    // colore misurato: si divide per il tono medio dell'intonaco, così a schermo si vede quello vero
    if (bd.mis) { const t = new THREE.Color('#efe8dd'); col.setRGB(col.r / t.r, col.g / t.g, col.b / t.b); }
    // colore reale del tetto campionato dall'ortofoto
    const roofHex = bd.tc || (RF && RF.colors[bd.src ?? bi]); // tc: colore del tetto dal rilievo
    const roofCol = roofHex ? new THREE.Color(roofHex) : null;
    const gableCol = bd.roof === 'gable' ? col : null; // due falde con timpani, altrimenti padiglione
    let minx = 1e9, minz = 1e9, maxx = -1e9, maxz = -1e9, cx = 0, cz = 0;
    let u = 0;
    for (let i = 0; i < n; i++) {
      const x0 = p[i * 2], z0 = p[i * 2 + 1], j = (i + 1) % n, x1 = p[j * 2], z1 = p[j * 2 + 1];
      const l = Math.hypot(x1 - x0, z1 - z0);
      const su = isInd ? 1 / 4 : 1 / 3.3, sv = isInd ? 1 / 8 : 1 / 3.1;
      const vOff = isInd ? 0 : 0;
      if (hidden) { /* drawn by a landmark */ }
      else if (!isInd && kind !== 'x' && h > 5) {
        const g = 3.1, gs = 1 / 6.6;
        gb.quad([x0, 0, z0, u * gs, 0], [x1, 0, z1, (u + l) * gs, 0], [x1, g, z1, (u + l) * gs, 1], [x0, g, z0, u * gs, 1], col);
        wb.quad([x0, g, z0, u * su, 0], [x1, g, z1, (u + l) * su, 0], [x1, h, z1, (u + l) * su, (h - g) * sv], [x0, h, z0, u * su, (h - g) * sv], col);
      } else wb.quad([x0, 0, z0, u * su, vOff], [x1, 0, z1, (u + l) * su, vOff], [x1, h, z1, (u + l) * su, h * sv], [x0, h, z0, u * su, h * sv], col);
      u += l;
      W.segs.push([x0, z0, x1, z1]);
      W.segGrid.addBox(x0, z0, x1, z1, W.segs.length - 1);
      minx = Math.min(minx, x0); maxx = Math.max(maxx, x0); minz = Math.min(minz, z0); maxz = Math.max(maxz, z0); cx += x0; cz += z0;
    }
    cx /= n; cz /= n;
    const rec = { src: bi, p, h, minx, minz, maxx, maxz, cx, cz, n: bd.n, a: bd.a, k: kind, facades: detailed ? facades : null };
    W.blds.push(rec); W.bldGrid.addBox(minx, minz, maxx, maxz, W.blds.length - 1);

    // roof
    if (hidden) continue;
    const pitched = !bd.flat && (kind === 'r' || kind === 'c' || kind === 'f') && h >= 3;
    const obb = pitched ? fitOBB(p) : null;
    if (pitched && n === 4 && isRect(p)) hipRoof(roofB, p, h, roofCol || white, gableCol);
    else if (obb && obb.ratio > 0.86) hipRoof(roofB, obb.p, h, roofCol || white, gableCol);
    else {
      const contour = []; for (let i = 0; i < n; i++) contour.push(new THREE.Vector2(p[i * 2], p[i * 2 + 1]));
      const tris = THREE.ShapeUtils.triangulateShape(contour, []);
      const tb = (pitched && kind !== 'x') ? roofB : flatB;
      const rc = roofCol ? roofCol.clone() : ((pitched && kind !== 'x') ? new THREE.Color().setHSL(0.03, 0.25, 0.62 + R() * 0.12) : (kind === 'x' ? new THREE.Color('#7b7166') : new THREE.Color().setHSL(0, 0, 0.75 + R() * 0.2)));
      const ry = h + (pitched ? 0.05 : 0);
      for (const t of tris) {
        const A = contour[t[0]], B = contour[t[1]], C = contour[t[2]];
        upTri(tb, [A.x, ry, A.y, A.x / 3, A.y / 3], [B.x, ry, B.y, B.x / 3, B.y / 3], [C.x, ry, C.y, C.x / 3, C.y / 3], rc);
      }
    }
  }
  function fitOBB(p) {
    const n = p.length / 2; let best = null;
    const area = Math.abs(signedArea(p));
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n; const a = Math.atan2(p[j * 2 + 1] - p[i * 2 + 1], p[j * 2] - p[i * 2]);
      const c = Math.cos(a), s = Math.sin(a);
      let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
      for (let k = 0; k < n; k++) { const x = p[k * 2], z = p[k * 2 + 1]; const u = x * c + z * s, v = -x * s + z * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      const A = (u1 - u0) * (v1 - v0);
      if (!best || A < best.A) best = { A, c, s, u0, u1, v0, v1 };
    }
    const { c, s: sn, u0, u1, v0, v1 } = best;
    const back = (u, v) => [u * c - v * sn, u * sn + v * c];
    const q = [back(u0, v0), back(u1, v0), back(u1, v1), back(u0, v1)].flat();
    return { p: q, ratio: area / best.A };
  }
  function isRect(p) {
    for (let i = 0; i < 4; i++) {
      const a = i, b = (i + 1) % 4, c = (i + 2) % 4;
      const ux = p[b * 2] - p[a * 2], uz = p[b * 2 + 1] - p[a * 2 + 1], vx = p[c * 2] - p[b * 2], vz = p[c * 2 + 1] - p[b * 2 + 1];
      const cos = (ux * vx + uz * vz) / (Math.hypot(ux, uz) * Math.hypot(vx, vz));
      if (Math.abs(cos) > 0.25) return false;
    }
    return true;
  }
  function hipRoof(b, p, h, c, gable = null) {
    // corners A B C D; make AB a long side
    let P = []; for (let i = 0; i < 4; i++) P.push([p[i * 2], p[i * 2 + 1]]);
    const d01 = Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]), d12 = Math.hypot(P[2][0] - P[1][0], P[2][1] - P[1][1]);
    if (d12 > d01) P = [P[1], P[2], P[3], P[0]];
    const [A, B, C, Dd] = P;
    const L = Math.max(d01, d12), S = Math.min(d01, d12);
    const M1 = [(A[0] + Dd[0]) / 2, (A[1] + Dd[1]) / 2], M2 = [(B[0] + C[0]) / 2, (B[1] + C[1]) / 2];
    const ux = (M2[0] - M1[0]) / L, uz = (M2[1] - M1[1]) / L;
    const ins = gable ? -0.35 : Math.min(S / 2, L / 2 - 0.01);
    const R1 = [M1[0] + ux * ins, M1[1] + uz * ins], R2 = [M2[0] - ux * ins, M2[1] - uz * ins];
    const rh = h + Math.min(S * 0.28, 4.5);
    const o = 0.35; // eave overhang
    const cxm = (A[0] + C[0]) / 2, czm = (A[1] + C[1]) / 2;
    const ex = (q) => { const dx = q[0] - cxm, dz = q[1] - czm, l = Math.hypot(dx, dz); return [q[0] + dx / l * o, q[1] + dz / l * o]; };
    const a = ex(A), bb = ex(B), cc = ex(C), dd = ex(Dd);
    const V = (q, y) => [q[0], y, q[1], q[0] / 2.2, (q[1] + y) / 2.2];
    const ye = h - 0.15;
    // orient each face outward/up
    const face = (pts) => { if (pts.length === 3) upTri(b, pts[0], pts[1], pts[2], c); else upQuad(b, pts[0], pts[1], pts[2], pts[3], c); };
    face([V(a, ye), V(bb, ye), V(R2, rh), V(R1, rh)]);
    face([V(cc, ye), V(dd, ye), V(R1, rh), V(R2, rh)]);
    if (gable) {
      // timpani: muro color facciata nel piano della parete (due versi, il materiale è a faccia singola)
      for (const [P0, P1, M] of [[Dd, A, M1], [B, C, M2]]) {
        const t = [V(P0, ye), V(P1, ye), V(M, rh - 0.05)];
        flatB.tri(t[0], t[1], t[2], gable); flatB.tri(t[2], t[1], t[0], gable);
      }
    } else {
      face([V(dd, ye), V(a, ye), V(R1, rh)]);
      face([V(bb, ye), V(cc, ye), V(R2, rh)]);
    }
    // flat cap under eaves so you can't see inside
    upQuad(b, V(a, h - 0.01), V(bb, h - 0.01), V(cc, h - 0.01), V(dd, h - 0.01), new THREE.Color('#8a6a55'));
  }

  const roofMat = new THREE.MeshLambertMaterial({ map: roofTex, vertexColors: true, side: THREE.DoubleSide });
  const flatMat = new THREE.MeshLambertMaterial({ map: flatRoofTex, vertexColors: true });
  const addWallMesh = (builder, tex) => {
    const mesh = new THREE.Mesh(builder.build(), new THREE.MeshLambertMaterial({ map: tex, vertexColors: true }));
    mesh.castShadow = true; mesh.receiveShadow = true; scene.add(mesh);
  };
  for (let i = 0; i < wallBs.length; i++) addWallMesh(wallBs[i], wallTexs[i]);
  for (let i = 0; i < gndBs.length; i++) addWallMesh(gndBs[i], gndTexs[i]);
  for (let i = 0; i < indBs.length; i++) addWallMesh(indBs[i], indTexs[i]);
  for (let i = 0; i < plainBs.length; i++) addWallMesh(plainBs[i], plainTexs[i]);
  for (let i = 0; i < plainGndBs.length; i++) addWallMesh(plainGndBs[i], plainGndTexs[i]);
  for (const [b, m] of [[roofB, roofMat], [flatB, flatMat]]) {
    const mesh = new THREE.Mesh(b.build(), m); mesh.castShadow = true; mesh.receiveShadow = true; scene.add(mesh);
  }

  // ---------- roads ----------
  const roadB = new GeoBuilder(), walkB = new GeoBuilder(), markB = new GeoBuilder();
  const asphalt = new THREE.Color(1, 1, 1), gravel = new THREE.Color('#c8b89a'), markCol = new THREE.Color('#f2f2ea');
  const tmp = [];
  const nearBuildings = (x, z) => { W.bldGrid.query(x, z, 28, tmp); return tmp.length > 0; };
  // sort: minor first so that major roads draw over them (same height, same colour anyway)
  D.roads.forEach((r, ri) => {
    const p = r.p; const isPath = r.t === 'path' || r.t === 'footway' || r.t === 'cycleway' || r.t === 'track';
    if (isPath) { ribbon(walkB, p, r.w, 0.05, r.t === 'track' ? gravel : new THREE.Color('#d9d2c4'), 0.25); return; }
    // sidewalks only where there are buildings nearby
    for (let i = 0; i < p.length - 2; i += 2) {
      const mx = (p[i] + p[i + 2]) / 2, mz = (p[i + 1] + p[i + 3]) / 2;
      if (r.t !== 'service' && nearBuildings(mx, mz)) ribbon(walkB, [p[i], p[i + 1], p[i + 2], p[i + 3]], r.w + 3.6, 0.05, white, 0.25);
    }
    ribbon(roadB, p, r.w, 0.07, r.t === 'pedestrian' ? new THREE.Color('#d8cdb8') : asphalt, 0.16);
    if (['primary', 'secondary', 'tertiary'].includes(r.t)) {
      // dashed centre line
      let acc = 0;
      for (let i = 0; i < p.length - 2; i += 2) {
        const x0 = p[i], z0 = p[i + 1], dx = p[i + 2] - x0, dz = p[i + 3] - z0, l = Math.hypot(dx, dz);
        const ux = dx / l, uz = dz / l, nx = -uz * 0.08, nz = ux * 0.08;
        for (let s = (7 - acc % 7) % 7; s < l; s += 7) {
          const e = Math.min(s + 3, l);
          const ax = x0 + ux * s, az = z0 + uz * s, bx = x0 + ux * e, bz = z0 + uz * e;
          upQuad(markB, [ax + nx, 0.085, az + nz], [ax - nx, 0.085, az - nz], [bx - nx, 0.085, bz - nz], [bx + nx, 0.085, bz + nz], markCol);
        }
        acc += l;
        // edge lines
        for (const sd of [1, -1]) {
          const off = (r.w / 2 - 0.35) * sd, ox = -uz * off, oz = ux * off;
          const ax = x0 + ox, az = z0 + oz, bx = x0 + dx + ox, bz = z0 + dz + oz;
          upQuad(markB, [ax + nx, 0.085, az + nz], [ax - nx, 0.085, az - nz], [bx - nx, 0.085, bz - nz], [bx + nx, 0.085, bz + nz], markCol);
        }
      }
    }
  });
  const roadMesh = new THREE.Mesh(roadB.build(), new THREE.MeshLambertMaterial({ map: asphaltTex, vertexColors: true }));
  roadMesh.receiveShadow = true; scene.add(roadMesh);
  const walkMesh = new THREE.Mesh(walkB.build(), new THREE.MeshLambertMaterial({ map: walkTex, vertexColors: true }));
  walkMesh.receiveShadow = true; scene.add(walkMesh);
  scene.add(new THREE.Mesh(markB.build(), new THREE.MeshLambertMaterial({ vertexColors: true })));

  // ---------- dettagli delle facciate ----------
  // Finestre, persiane, davanzali, portoni, zoccoli e cornicioni in 3D sui muri
  // che danno sulla strada. Gli edifici fuori mano restano con la texture dipinta.
  {
    const Y = new THREE.Vector3(0, 1, 0);
    const frameCol = new THREE.Color('#e6dfd1');
    const glassCol = new THREE.Color('#ffffff'); // il colore lo dà la texture
    const plinthCol = new THREE.Color('#b9ad9a');

    // Vetro: riflesso del cielo e croce del telaio, così la finestra non è un buco nero.
    const glassTex = canvasTex(64, 64, (c, w, h) => {
      const g = c.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#5f7080'); g.addColorStop(0.45, '#2b363f'); g.addColorStop(1, '#1a2228');
      c.fillStyle = g; c.fillRect(0, 0, w, h);
      c.fillStyle = 'rgba(190,215,230,0.22)';
      c.beginPath(); c.moveTo(0, 0); c.lineTo(w * 0.62, 0); c.lineTo(0, h * 0.82); c.closePath(); c.fill();
      c.fillStyle = '#d8d0c0'; c.fillRect(w / 2 - 1.5, 0, 3, h); c.fillRect(0, h / 2 - 1.5, w, 3);
    }, false);
    // Persiana: doghe orizzontali, tinta dal colore dell'istanza.
    const shutterTex = canvasTex(32, 64, (c, w, h) => {
      c.fillStyle = '#e8e8e8'; c.fillRect(0, 0, w, h);
      c.fillStyle = 'rgba(0,0,0,0.20)'; for (let y = 4; y < h; y += 6) c.fillRect(2, y, w - 4, 2);
      c.fillStyle = 'rgba(255,255,255,0.30)'; c.fillRect(0, 0, w, 3);
    });
    // Portone: pannelli e maniglia, tinto col legno dell'istanza.
    const doorTex = canvasTex(64, 128, (c, w, h) => {
      c.fillStyle = '#e0d8c8'; c.fillRect(0, 0, w, h);
      c.fillStyle = 'rgba(0,0,0,0.20)'; c.fillRect(7, 10, w - 14, h * 0.38); c.fillRect(7, h * 0.55, w - 14, h * 0.34);
      c.fillStyle = '#c9a54a'; c.fillRect(w - 16, h * 0.52, 6, 10);
    });
    const SHUT = ['#3f5f3a', '#5a4432', '#2f4a5a', '#6b4f36', '#7b8a93', '#4d5f3a'];
    const WOOD = ['#5b3a22', '#4a2e1a', '#3f5a4a', '#6a4a2f'];
    const SHOP = ['#8c3b32', '#2f5a4a', '#3a4a6a', '#b8862f', '#6a4a2f'];
    const boxes = { frame: [], glass: [], sill: [], shutter: [], door: [], doorFrame: [], cornice: [], plinth: [], balcony: [], rail: [], awning: [] };
    const add = (arr, x, y, z, ry, sx, sy, sz, col) => arr.push([x, y, z, ry, sx, sy, sz, col]);
    let winCount = 0;

    // negozi OSM: quale facciata e in che punto della facciata
    const poiFor = new Map();
    for (const poi of D.pois) {
      if (!poi.n) continue;
      let best = -1, bd = 1e9;
      const inside = buildingAt(poi.x, poi.z);
      if (inside && inside.facades) best = W.blds.indexOf(inside);
      if (best < 0) {
        W.bldGrid.query(poi.x, poi.z, 12, facadeTmp);
        for (const bi of facadeTmp) {
          const b = W.blds[bi];
          if (!b.facades) continue;
          const d = Math.hypot(b.cx - poi.x, b.cz - poi.z);
          if (d < bd) { bd = d; best = bi; }
        }
        if (best < 0 || bd > 25) continue;
      }
      const b = W.blds[best];
      let f = null, u = 0, fd = 1e9;
      for (const w of b.facades) {
        const uu = Math.max(-w.L / 2 + 1.5, Math.min(w.L / 2 - 1.5, (poi.x - w.mx) * w.tx + (poi.z - w.mz) * w.tz));
        const d = Math.hypot(w.mx + w.tx * uu - poi.x, w.mz + w.tz * uu - poi.z);
        if (d < fd) { fd = d; f = w; u = uu; }
      }
      if (f) poiFor.set(best, { f, u });
    }

    for (let bi = 0; bi < W.blds.length; bi++) {
      const b = W.blds[bi];
      if (!b.facades) continue;
      const shop = poiFor.get(bi) || null;
      for (const f of b.facades) {
        const { tx, tz, nx, nz, L, mx, mz } = f;
        const ry = Math.atan2(nx, nz);
        add(boxes.cornice, mx + nx * 0.18, b.h - 0.12, mz + nz * 0.18, ry, L, 0.24, 0.38, frameCol);
        add(boxes.plinth, mx + nx * 0.08, 0.16, mz + nz * 0.08, ry, L, 0.32, 0.16, plinthCol);

        let floor = 0;
        for (let y = 3.1 + 1.55; y + 0.9 < b.h - 0.05; y += 3.0, floor++) {
          const margin = 1.3, step = 3.15;
          const nWin = Math.max(0, Math.floor((L - margin * 2) / step) + 1);
          for (let k = 0; k < nWin; k++) {
            const u = -L / 2 + margin + k * step;
            const wx = mx + tx * u, wz = mz + tz * u;
            add(boxes.frame, wx + nx * 0.02, y, wz + nz * 0.02, ry, 1.34, 1.74, 0.10, frameCol);
            add(boxes.glass, wx + nx * 0.08, y, wz + nz * 0.08, ry, 1.02, 1.42, 0.04, glassCol);
            add(boxes.sill, wx + nx * 0.10, y - 0.90, wz + nz * 0.10, ry, 1.46, 0.10, 0.26, frameCol);
            if (R() < (QUAL === 'mobile' ? 0.38 : 0.64)) {
              const sc = new THREE.Color(SHUT[Math.floor(R() * SHUT.length)]);
              for (const sg of [-1, 1]) {
                const off = sg * 0.90;
                add(boxes.shutter, wx + tx * off + nx * 0.07, y, wz + tz * off + nz * 0.07, ry, 0.46, 1.44, 0.06, sc);
              }
            }
            if (floor >= 1 && QUAL !== 'mobile' && R() < 0.10) {
              add(boxes.balcony, wx + nx * 0.45, y - 0.95, wz + nz * 0.45, ry, 1.85, 0.12, 0.95, frameCol);
              add(boxes.rail, wx + nx * 0.90, y - 0.45, wz + nz * 0.90, ry, 1.85, 0.90, 0.06, new THREE.Color('#3c3f40'));
            }
            if (++winCount >= 100000) break;
          }
          if (winCount >= 100000) break;
        }

        const nDoor = Math.max(1, Math.round(L / 8));
        const doorU = [];
        for (let k = 0; k < nDoor; k++) {
          const u = -L / 2 + (k + 0.5) * (L / nDoor);
          if (shop && shop.f === f && Math.abs(u - shop.u) < 2.4) continue;
          doorU.push(u);
          const wx = mx + tx * u, wz = mz + tz * u;
          const dCol = new THREE.Color(WOOD[Math.floor(R() * WOOD.length)]);
          add(boxes.doorFrame, wx + nx * 0.03, 1.20, wz + nz * 0.03, ry, 1.42, 2.40, 0.10, frameCol);
          add(boxes.door, wx + nx * 0.08, 1.14, wz + nz * 0.08, ry, 1.18, 2.28, 0.12, dCol);
        }
        // finestre del piano terra, tra un portone e l'altro
        const gm = 1.1, gs = 3.4;
        const nG = Math.max(0, Math.floor((L - gm * 2) / gs) + 1);
        for (let k = 0; k < nG; k++) {
          const u = -L / 2 + gm + k * gs;
          let nearDoor = false;
          for (const du of doorU) if (Math.abs(u - du) < 1.6) { nearDoor = true; break; }
          if (nearDoor) continue;
          if (shop && shop.f === f && Math.abs(u - shop.u) < 2.6) continue;
          const wx = mx + tx * u, wz = mz + tz * u;
          add(boxes.frame, wx + nx * 0.02, 1.75, wz + nz * 0.02, ry, 1.22, 1.42, 0.10, frameCol);
          add(boxes.glass, wx + nx * 0.08, 1.75, wz + nz * 0.08, ry, 0.92, 1.12, 0.04, glassCol);
          add(boxes.sill, wx + nx * 0.10, 0.99, wz + nz * 0.10, ry, 1.34, 0.10, 0.26, frameCol);
        }
        // vetrina del negozio, con tenda sopra
        if (shop && shop.f === f) {
          const u = shop.u;
          const wx = mx + tx * u, wz = mz + tz * u;
          add(boxes.frame, wx + nx * 0.02, 1.62, wz + nz * 0.02, ry, 2.45, 2.05, 0.10, frameCol);
          add(boxes.glass, wx + nx * 0.08, 1.62, wz + nz * 0.08, ry, 2.16, 1.76, 0.04, glassCol);
          add(boxes.sill, wx + nx * 0.10, 0.58, wz + nz * 0.10, ry, 2.58, 0.10, 0.26, frameCol);
          add(boxes.awning, wx + nx * 0.55, 2.92, wz + nz * 0.55, ry, 2.9, 0.12, 1.1, new THREE.Color(SHOP[Math.floor(R() * SHOP.length)]));
        }
      }
      if (winCount >= 100000) break;
    }

    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const build = (arr, tex) => {
      if (!arr.length) return;
      const mat = new THREE.MeshLambertMaterial({ color: '#ffffff', map: tex || null });
      const mesh = new THREE.InstancedMesh(boxGeo, mat, arr.length);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
      for (let i = 0; i < arr.length; i++) {
        const it = arr[i];
        q.setFromAxisAngle(Y, it[3]);
        m.compose(p.set(it[0], it[1], it[2]), q, s.set(it[4], it[5], it[6]));
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, it[7]);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.receiveShadow = true;
      scene.add(mesh);
    };
    build(boxes.frame); build(boxes.glass, glassTex); build(boxes.sill);
    build(boxes.shutter, shutterTex); build(boxes.doorFrame); build(boxes.door, doorTex);
    build(boxes.cornice); build(boxes.plinth); build(boxes.balcony); build(boxes.rail); build(boxes.awning);
    W.facadeInstances = Object.fromEntries(Object.entries(boxes).map(([k, v]) => [k, v.length]));
  }

  // ---------- insegne dei negozi OSM ----------
  // Il nome viene da OSM e va sulla facciata piu' vicina al punto di interesse.
  if (QUAL !== 'low') {
    const tmpPoi = [];
    const signs = [];
    for (const poi of D.pois) {
      if (!poi.n) continue;
      let best = buildingAt(poi.x, poi.z);
      if (best && !best.facades) best = null;
      if (!best) {
        W.bldGrid.query(poi.x, poi.z, 14, tmpPoi);
        let bd = 1e9;
        for (const bi of tmpPoi) {
          const b = W.blds[bi];
          if (!b.facades) continue;
          const d = Math.hypot(b.cx - poi.x, b.cz - poi.z);
          if (d < bd) { bd = d; best = b; }
        }
        if (!best || bd > 30) continue;
      }
      let f = null, fd = 1e9;
      for (const w of best.facades) {
        const d = Math.hypot(w.mx - poi.x, w.mz - poi.z);
        if (d < fd) { fd = d; f = w; }
      }
      if (f) signs.push({ poi, f });
    }
    for (const { poi, f } of signs) {
      const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = 'rgba(22,26,30,0.92)'; ctx.fillRect(0, 0, 512, 96);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 3; ctx.strokeRect(4, 4, 504, 88);
      ctx.fillStyle = '#fff'; ctx.font = '700 40px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      let txt = poi.n;
      if (ctx.measureText(txt).width > 480) {
        while (txt.length > 4 && ctx.measureText(txt + '…').width > 480) txt = txt.slice(0, -1);
        txt += '…';
      }
      ctx.fillText(txt, 256, 50);
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      const w = Math.min(2.8, Math.max(1.2, f.L - 0.8));
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.185), new THREE.MeshBasicMaterial({ map: tex }));
      const u = Math.max(-f.L / 2 + w / 2, Math.min(f.L / 2 - w / 2, (poi.x - f.mx) * f.tx + (poi.z - f.mz) * f.tz));
      mesh.position.set(f.mx + f.tx * u + f.nx * 0.20, 3.55, f.mz + f.tz * u + f.nz * 0.20);
      mesh.rotation.y = Math.atan2(f.nx, f.nz);
      scene.add(mesh);
    }
    W.signCount = signs.length;
  }

  // ---------- road graph ----------
  const nv = D.gv.length / 2;
  for (let i = 0; i < nv; i++) { W.adj.push([]); W.walkAdj.push([]); }
  D.roads.forEach((r, ri) => {
    const ids = r.i; if (!ids) return;
    for (let k = 0; k < ids.length - 1; k++) {
      const a = ids[k], b = ids[k + 1];
      if (WALK.has(r.t)) { W.walkAdj[a].push({ to: b, r: ri }); W.walkAdj[b].push({ to: a, r: ri }); }
      if (DRIVABLE.has(r.t)) {
        W.adj[a].push({ to: b, r: ri });
        if (!r.o) W.adj[b].push({ to: a, r: ri });
      }
    }
  });
  W.driveVerts = []; for (let i = 0; i < nv; i++) if (W.adj[i].length) W.driveVerts.push(i);
  W.nearestDriveVert = (x, z, filter) => {
    let best = -1, bd = 1e18;
    for (const i of W.driveVerts) {
      if (filter && !filter(i)) continue;
      const d = (D.gv[i * 2] - x) ** 2 + (D.gv[i * 2 + 1] - z) ** 2; if (d < bd) { bd = d; best = i; }
    }
    return best;
  };

  // ---------- trees ----------
  const treePos = [];
  const roadTmp = [];
  const freeSpot = (x, z, rr) => {
    W.bldGrid.query(x, z, 2, tmp);
    for (const bi of tmp) { const b = W.blds[bi]; if (x > b.minx - rr && x < b.maxx + rr && z > b.minz - rr && z < b.maxz + rr && pointInPolyPad(x, z, b, rr)) return false; }
    W.roadGrid.query(x, z, 12, roadTmp);
    for (const si of roadTmp) { const s = W.roadSegs[si]; const w = D.roads[s[4]].w; if (segDist(x, z, s) < w / 2 + 2.2 + rr) return false; }
    return true;
  };
  function pointInPolyPad(x, z, b, rr) { return pointInPoly(x, z, b.p) || rr > 0 && (pointInPoly(x + rr, z, b.p) || pointInPoly(x - rr, z, b.p) || pointInPoly(x, z + rr, b.p) || pointInPoly(x, z - rr, b.p)); }
  for (const a of W.parkPolys) {
    let minx = 1e9, minz = 1e9, maxx = -1e9, maxz = -1e9;
    for (let i = 0; i < a.p.length; i += 2) { minx = Math.min(minx, a.p[i]); maxx = Math.max(maxx, a.p[i]); minz = Math.min(minz, a.p[i + 1]); maxz = Math.max(maxz, a.p[i + 1]); }
    const area = (maxx - minx) * (maxz - minz); const cnt = Math.min(400, area / (a.k === 'wood' ? 40 : 160));
    for (let k = 0; k < cnt; k++) {
      const x = minx + R() * (maxx - minx), z = minz + R() * (maxz - minz);
      if (pointInPoly(x, z, a.p) && freeSpot(x, z, 1)) treePos.push([x, z, a.k === 'cemetery' ? 2 : 0]);
    }
  }
  for (const pt of D.pois) if (pt.a === 'tree') treePos.push([pt.x, pt.z, 0]);
  // poplar rows along country roads and scattered farm trees
  D.roads.forEach(r => {
    if (!['primary', 'secondary', 'tertiary', 'unclassified', 'track'].includes(r.t)) return;
    const p = r.p;
    for (let i = 0; i < p.length - 2; i += 2) {
      const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], l = Math.hypot(dx, dz);
      for (let s = 0; s < l; s += 9 + R() * 6) {
        if (R() < 0.55) continue;
        const sd = R() < 0.5 ? 1 : -1, off = r.w / 2 + 4 + R() * 2;
        const x = p[i] + dx * s / l - dz / l * off * sd, z = p[i + 1] + dz * s / l + dx / l * off * sd;
        W.bldGrid.query(x, z, 40, tmp); if (tmp.length) continue;
        if (freeSpot(x, z, 1)) treePos.push([x, z, 1]);
      }
    }
  });
  // densita' costante al crescere del mondo (comune + frazioni), con un tetto
  const AREA = (ex1 - ex0) * (ez1 - ez0);
  const TREE_TRIES = Math.min(9000, Math.round(AREA / 3000));
  for (let k = 0; k < TREE_TRIES; k++) {
    const x = ex0 + R() * (ex1 - ex0), z = ez0 + R() * (ez1 - ez0);
    W.bldGrid.query(x, z, 25, tmp); if (tmp.length && R() < 0.85) continue;
    if (R() < 0.6 && freeSpot(x, z, 1.5)) treePos.push([x, z, R() < 0.3 ? 1 : 0]);
  }
  // fields
  const FIELD_N = Math.min(1200, Math.round(AREA / 41800));
  for (let k = 0; k < FIELD_N; k++) {
    const cx = ex0 - 300 + R() * (ex1 - ex0 + 600), cz = ez0 - 300 + R() * (ez1 - ez0 + 600);
    W.bldGrid.query(cx, cz, 80, tmp); if (tmp.length) continue;
    const ang = R() * Math.PI, w = 60 + R() * 140, hh = 40 + R() * 120;
    const ca = Math.cos(ang), sa = Math.sin(ang); const c = fieldCols[Math.floor(R() * fieldCols.length)];
    const P = [[-w, -hh], [w, -hh], [w, hh], [-w, hh]].map(([a, b]) => [cx + a * ca - b * sa, 0.012, cz + a * sa + b * ca]);
    for (const q of P) q.push(q[0] / 6, q[2] / 6);
    upQuad(fieldB, P[0], P[1], P[2], P[3], c);
  }
  const fieldMesh = new THREE.Mesh(fieldB.build(), new THREE.MeshLambertMaterial({ vertexColors: true, map: canvasTex(64, 64, (c, w, h) => { c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); for (let y = 0; y < h; y += 8) { c.fillStyle = 'rgba(0,0,0,0.12)'; c.fillRect(0, y, w, 3); } }) }));
  fieldMesh.receiveShadow = true; scene.add(fieldMesh);

  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 3, 6); trunkGeo.translate(0, 1.5, 0);
  const crownGeo = new THREE.IcosahedronGeometry(2.4, 1); crownGeo.translate(0, 4.6, 0);
  const poplarGeo = new THREE.CylinderGeometry(0.2, 1.5, 9, 7); poplarGeo.translate(0, 7, 0);
  const cypressGeo = new THREE.ConeGeometry(0.9, 7, 7); cypressGeo.translate(0, 5, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: '#6b4f36' }), treePos.length);
  const groups = [[], [], []]; treePos.forEach(t => groups[t[2]].push(t));
  const crowns = [
    new THREE.InstancedMesh(crownGeo, new THREE.MeshLambertMaterial({ color: '#4d7a35', flatShading: true }), groups[0].length),
    new THREE.InstancedMesh(poplarGeo, new THREE.MeshLambertMaterial({ color: '#5d8a3a', flatShading: true }), groups[1].length),
    new THREE.InstancedMesh(cypressGeo, new THREE.MeshLambertMaterial({ color: '#2f5a2c', flatShading: true }), groups[2].length),
  ];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), pv = new THREE.Vector3();
  const tc = new THREE.Color();
  treePos.forEach((t, i) => {
    const s = 0.75 + R() * 0.6; q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), R() * 6.28);
    m4.compose(pv.set(t[0], 0, t[1]), q, sv.set(s, s, s)); trunks.setMatrixAt(i, m4);
  });
  groups.forEach((g, gi) => g.forEach((t, i) => {
    const s = 0.75 + R() * 0.6; q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), R() * 6.28);
    m4.compose(pv.set(t[0], 0, t[1]), q, sv.set(s, s * (0.9 + R() * 0.3), s)); crowns[gi].setMatrixAt(i, m4);
    crowns[gi].setColorAt(i, tc.setHSL(0.24 + R() * 0.08, 0.35 + R() * 0.2, 0.28 + R() * 0.12));
  }));
  for (const m of [trunks, ...crowns]) { m.castShadow = true; m.receiveShadow = true; scene.add(m); }
  W.trees = treePos;

  // ---------- named places ----------
  const places = [];
  for (const b of W.blds) if (b.n) places.push({ name: b.n, x: b.cx, z: b.cz, h: b.h, a: b.a });
  for (const pt of D.pois) if (pt.n) places.push({ name: pt.n, x: pt.x, z: pt.z, h: 6, a: pt.a });
  for (const pl of places) {
    pl.frazione = typeof pl.a === 'string' && pl.a.startsWith('place:');
    // frazioni e località: etichetta più grande e alta, visibile da lontano
    const lab = pl.frazione ? makeLabel(pl.name, { size: 56, scale: 0.11, bg: 'rgba(122,40,16,0.82)' }) : makeLabel(pl.name, { size: 40, scale: 0.055 });
    lab.position.set(pl.x, pl.frazione ? 34 : pl.h + 4, pl.z); scene.add(lab); pl.label = lab;
    pl.v = W.nearestDriveVert(pl.x, pl.z);
    pl.rx = D.gv[pl.v * 2]; pl.rz = D.gv[pl.v * 2 + 1];
  }
  W.places = places;

  // ---------- collision helpers ----------
  const qs = [];
  // push circle out of building walls; returns {hit, nx, nz}
  W.collideCircle = (pos, r) => {
    let hit = false, hnx = 0, hnz = 0;
    for (let it = 0; it < 2; it++) {
      W.segGrid.query(pos.x, pos.z, r + 0.5, qs);
      for (const si of qs) {
        const s = W.segs[si];
        const dx = s[2] - s[0], dz = s[3] - s[1], l2 = dx * dx + dz * dz;
        let t = ((pos.x - s[0]) * dx + (pos.z - s[1]) * dz) / l2; t = Math.max(0, Math.min(1, t));
        const px = s[0] + dx * t, pz = s[1] + dz * t; let ox = pos.x - px, oz = pos.z - pz; const d = Math.hypot(ox, oz);
        if (d < r) {
          // outward normal of wall (polys are oriented so (-dz, dx) is outward)
          const l = Math.sqrt(l2); let nx = -dz / l, nz = dx / l;
          if (d > 1e-4 && (t <= 0 || t >= 1)) { nx = ox / d; nz = oz / d; }
          else if (ox * nx + oz * nz < 0 && d > 1e-4) { /* inside: keep outward */ }
          const pen = (t <= 0 || t >= 1) ? r - d : r - (ox * nx + oz * nz);
          if (pen > 0) { pos.x += nx * pen; pos.z += nz * pen; hit = true; hnx = nx; hnz = nz; }
        }
      }
    }
    return { hit, nx: hnx, nz: hnz };
  };
  W.insideBuilding = (x, z) => {
    W.bldGrid.query(x, z, 0.1, qs);
    for (const bi of qs) { const b = W.blds[bi]; if (x > b.minx && x < b.maxx && z > b.minz && z < b.maxz && pointInPoly(x, z, b.p)) return b; }
    return null;
  };
  // 2D ray vs walls: returns fraction t in [0,1]
  W.rayWalls = (x0, z0, x1, z1) => {
    let best = 1; const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, rr = Math.hypot(x1 - x0, z1 - z0) / 2 + 1;
    W.segGrid.query(mx, mz, rr, qs);
    const rx = x1 - x0, rz = z1 - z0;
    for (const si of qs) {
      const s = W.segs[si]; const sx = s[2] - s[0], sz = s[3] - s[1];
      const den = rx * sz - rz * sx; if (Math.abs(den) < 1e-9) continue;
      const t = ((s[0] - x0) * sz - (s[1] - z0) * sx) / den, u = ((s[0] - x0) * rz - (s[1] - z0) * rx) / den;
      if (t >= 0 && t < best && u >= 0 && u <= 1) best = t;
    }
    return best;
  };
  W.roadAt = (x, z, maxd = 14) => {
    W.roadGrid.query(x, z, maxd, qs); let best = null, bd = maxd;
    for (const si of qs) { const s = W.roadSegs[si]; const d = segDist(x, z, s); if (d < bd && D.roads[s[4]].n) { bd = d; best = D.roads[s[4]]; } }
    return best;
  };
  W.onRoad = (x, z) => {
    W.roadGrid.query(x, z, 8, qs);
    for (const si of qs) { const s = W.roadSegs[si]; const r = D.roads[s[4]]; if (segDist(x, z, s) < r.w / 2 + 0.3) return r; }
    return null;
  };
  return W;
}

export function segDist(x, z, s) {
  const dx = s[2] - s[0], dz = s[3] - s[1], l2 = dx * dx + dz * dz || 1;
  let t = ((x - s[0]) * dx + (z - s[1]) * dz) / l2; t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - s[0] - dx * t, z - s[1] - dz * t);
}
