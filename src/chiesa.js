// Campanile e croce della chiesa di San Giovanni Battista, in centro a Moglia.
// La chiesa è nella sagoma OSM (way 161219026); qui si aggiunge quello che la
// sagoma non dice: campanile, cella campanaria, tetto e croce.
import * as THREE from 'three';

export function buildChiesa(D, W, scene) {
  const b = W.blds.find(x => /San Giovanni Battista/i.test(x.n || ''));
  if (!b) return null;
  const M = (c) => new THREE.MeshLambertMaterial({ color: c });
  const box = (w, h, d, mat, x, y, z, ry = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z); m.rotation.y = ry;
    m.castShadow = true; m.receiveShadow = true; scene.add(m); return m;
  };

  // campanile all'angolo sud-ovest, appena fuori dalla sagoma, verso la via
  const tx = b.minx + 1.5, tz = b.maxz + 1.5, H = 21;
  box(3.4, H, 3.4, M('#e7dfd0'), tx, H / 2, tz);
  box(3.9, 0.30, 3.9, M('#f2eee4'), tx, H - 0.15, tz);
  box(3.9, 0.24, 3.9, M('#f2eee4'), tx, 0.14, tz);
  // cella campanaria: aperture scure sui quattro lati
  for (const [dx, dz] of [[0, 1.72], [0, -1.72], [1.72, 0], [-1.72, 0]]) {
    box(dx ? 0.12 : 1.4, 2.2, dz ? 0.12 : 1.4, M('#262626'), tx + dx, H - 3.4, tz + dz);
  }
  // tetto a piramide e croce
  const roof = new THREE.Mesh(new THREE.ConeGeometry(2.95, 3.2, 4), M('#b5651d'));
  roof.position.set(tx, H + 1.6, tz); roof.rotation.y = Math.PI / 4;
  roof.castShadow = true; scene.add(roof);
  const metal = M('#3a3a3a');
  box(0.12, 1.5, 0.12, metal, tx, H + 3.6, tz);
  box(0.72, 0.12, 0.12, metal, tx, H + 3.9, tz);

  // croce sulla sommità della chiesa
  const rh = Math.min(Math.min(b.maxx - b.minx, b.maxz - b.minz) * 0.28, 4.5);
  box(0.12, 1.5, 0.12, metal, b.cx, b.h + rh + 0.9, b.cz);
  box(0.7, 0.12, 0.12, metal, b.cx, b.h + rh + 1.2, b.cz);

  return { tower: [tx, tz], church: b };
}
