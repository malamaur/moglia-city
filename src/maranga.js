// Il Maranga: anziano col berretto rosso, giubbotto nero, felpa arancione,
// barba grigia. Gira per i bar, zoppica e chiede una sigaretta.
export function buildMaranga(scene, makePerson, R, bars, W) {
  const npc = makePerson(R, {
    shirt: '#d35400', pants: '#2b2b2e', hair: '#9a9a9a', skin: '#c98f6e',
    coat: true, coatColor: '#2b2b2e', turtleneck: '#d35400',
    beanie: '#b03a2e', beard: '#b8b8b8', skirt: false, scale: 0.98,
  });
  npc.userData.limp = true;

  // punti sui marciapiedi/strade davanti ai bar, non dentro i palazzi
  const path = (bars || []).map(b => {
    const v = W && W.nearestDriveVert ? W.nearestDriveVert(b.x, b.z) : -1;
    if (v >= 0) return { x: W.D.gv[v * 2], z: W.D.gv[v * 2 + 1] };
    return { x: b.x, z: b.z + 4.5 };
  });
  if (!path.length) path.push({ x: 114, z: 164 });
  npc.position.set(path[0].x, 0, path[0].z);
  scene.add(npc);
  return { npc, path, talker: { mesh: npc }, state: { i: 0, wait: 4 }, speed: 1.05 };
}
