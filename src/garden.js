// The walled garden: stream through the middle, sand garden on the far bank
// ringed by stepping stones, planted stroll garden on the near bank with a
// path from the closed gate to a little bridge.
import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { makeStoneGeometry, makeStoneMaterial, createStone } from './stones.js';
import { curbGeometry, wallRun, gate, bridge, lantern } from './structures.js';
import { Planting } from './plants.js';
import {
  GARDEN, WATER_LEVEL, BRIDGE, GATE, makeTerrain, makeStreamGeometry, groundHeight,
  streamZ, streamDZ, streamW, pathCurve, pathDist,
} from './terrain.js';

export function buildGarden(scene, sky, { bedW, bedD }) {
  const group = new THREE.Group();
  scene.add(group);
  const rng = mulberry32(2024);
  const { x0, x1, z0, z1, wallH: H, wallT: T } = GARDEN;

  // ---- ground ----
  group.add(makeTerrain());

  // ---- sand bed kerb ----
  const curbMat = makeStoneMaterial('granite', 7, { lichen: 0.25, colA: '#86827b', colB: '#77736d', speckAmt: 0.8, mottle: 1.2 });
  const cw = 0.16, ch = 0.24, top = 0.045, hw = bedW / 2, hd = bedD / 2;
  const curbRun = (ax, az, bx, bz, seedBase) => {
    const L = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(L / 1.35)), bl = L / n;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const m = new THREE.Mesh(curbGeometry(bl - 0.012, cw, ch, seedBase + i), curbMat);
      m.position.set(ax + (bx - ax) * t, top - ch / 2, az + (bz - az) * t);
      m.rotation.y = -Math.atan2(bz - az, bx - ax);
      m.castShadow = true; m.receiveShadow = true;
      group.add(m);
    }
  };
  const o = cw / 2;
  curbRun(-hw - cw, hd + o, hw + cw, hd + o, 100);
  curbRun(-hw - cw, -hd - o, hw + cw, -hd - o, 200);
  curbRun(-hw - o, -hd, -hw - o, hd, 300);
  curbRun(hw + o, -hd, hw + o, hd, 400);

  // ---- walls: high, with low arched culverts where the stream passes through ----
  const arch = (zc) => ({ width: 1.5, bottom: -0.85, spring: WATER_LEVEL + 0.22, rise: 0.32, culvert: 1 });
  const hx = T / 2;
  const left = wallRun(new THREE.Vector3(x0 - hx, 0, z1 + T), new THREE.Vector3(x0 - hx, 0, z0 - T), H, T,
    [{ ...arch(), at: (z1 + T) - streamZ(x0), culvert: -1 }]);
  const right = wallRun(new THREE.Vector3(x1 + hx, 0, z0 - T), new THREE.Vector3(x1 + hx, 0, z1 + T), H, T,
    [{ ...arch(), at: streamZ(x1) - (z0 - T), culvert: -1 }]);
  const back = wallRun(new THREE.Vector3(x1 + T, 0, z0 - hx), new THREE.Vector3(x0 - T, 0, z0 - hx), H, T);
  const front = wallRun(new THREE.Vector3(x0 - T, 0, z1 + hx), new THREE.Vector3(x1 + T, 0, z1 + hx), H, T,
    [{ rect: true, at: GATE.x - (x0 - T), width: 2.0, bottom: -0.1, top: 2.85 }]);
  group.add(left, right, back, front);
  group.add(gate(GATE.x, z1 + hx, H, T, -1));

  // ---- bridge ----
  group.add(bridge(BRIDGE.x, BRIDGE.zS, BRIDGE.zN, BRIDGE.width));

  // ---- lantern by the bridge ----
  const lx = -3.0, lz = 7.0;
  group.add(lantern(lx, groundHeight(lx, lz) - 0.02, lz, 1));

  // ---- stepping stones (instanced variants) ----
  const stoneSets = new Map();
  const addStepStone = (x, z, size, rot) => {
    const v = Math.floor(rng() * 6);
    if (!stoneSets.has(v)) stoneSets.set(v, { geo: makeStoneGeometry('flat', 3000 + v, 18), items: [] });
    const set = stoneSets.get(v);
    const h = set.geo.userData.height * size;
    set.items.push([x, groundHeight(x, z) + 0.045 - h, z, size, rot]);
  };
  // ring around the sand garden
  const rx = hw + 0.78, rz0 = -hd - 0.72, rz1 = hd + 0.72;
  const loop = new THREE.CurvePath();
  const rc = 0.6;
  const P = (x, z) => new THREE.Vector2(x, z);
  loop.add(new THREE.LineCurve(P(-rx + rc, rz1), P(rx - rc, rz1)));
  loop.add(new THREE.QuadraticBezierCurve(P(rx - rc, rz1), P(rx, rz1), P(rx, rz1 - rc)));
  loop.add(new THREE.LineCurve(P(rx, rz1 - rc), P(rx, rz0 + rc)));
  loop.add(new THREE.QuadraticBezierCurve(P(rx, rz0 + rc), P(rx, rz0), P(rx - rc, rz0)));
  loop.add(new THREE.LineCurve(P(rx - rc, rz0), P(-rx + rc, rz0)));
  loop.add(new THREE.QuadraticBezierCurve(P(-rx + rc, rz0), P(-rx, rz0), P(-rx, rz0 + rc)));
  loop.add(new THREE.LineCurve(P(-rx, rz0 + rc), P(-rx, rz1 - rc)));
  loop.add(new THREE.QuadraticBezierCurve(P(-rx, rz1 - rc), P(-rx, rz1), P(-rx + rc, rz1)));
  const ringN = Math.round(loop.getLength() / 0.56);
  loop.getSpacedPoints(ringN).slice(0, ringN).forEach((p) => {
    if (Math.abs(p.x - BRIDGE.x) < 0.45 && p.y > 0) return; // bridge lands here
    addStepStone(p.x + (rng() - 0.5) * 0.06, p.y + (rng() - 0.5) * 0.06, 0.42 + rng() * 0.1, rng() * Math.PI * 2);
  });
  // stones set in the gravel path
  const pl = pathCurve.getLength();
  const pn = Math.round(pl / 0.62);
  for (let i = 1; i < pn; i++) {
    const p = pathCurve.getPointAt(i / pn);
    if (p.z > z1 - 0.9) continue;
    const t = pathCurve.getTangentAt(i / pn);
    const off = (rng() - 0.5) * 0.12;
    addStepStone(p.x - t.z * off, p.z + t.x * off, 0.48 + rng() * 0.12, rng() * Math.PI * 2);
  }
  const stepMat = makeStoneMaterial('flat', 3100, { lichen: 0.35, colA: '#7c7870', colB: '#64605a' });
  const d = new THREE.Object3D();
  for (const { geo, items } of stoneSets.values()) {
    const im = new THREE.InstancedMesh(geo, stepMat, items.length);
    items.forEach(([x, y, z, s, r], i) => {
      d.position.set(x, y, z); d.rotation.set(0, r, 0); d.scale.setScalar(s); d.updateMatrix(); im.setMatrixAt(i, d.matrix);
    });
    im.castShadow = true; im.receiveShadow = true;
    group.add(im);
  }

  // ---- rocks lining the stream banks, a few standing in the current ----
  const bankSets = [0, 1, 2, 3, 4, 5].map((k) => ({
    geo: makeStoneGeometry(k % 2 ? 'river' : 'granite', 3200 + k, 20), items: [], type: k % 2 ? 'river' : 'granite',
  }));
  for (let x = x0 - 0.2; x < x1 + 0.2; x += 0.45 + rng() * 0.6) {
    if (Math.abs(x - BRIDGE.x) < 0.9) continue;
    if (x < x0 + 1.0 || x > x1 - 1.0) continue;
    for (const side of [-1, 1]) {
      if (rng() < 0.35) continue;
      const zc = streamZ(x), s = streamDZ(x), w = streamW(x);
      const nl = Math.hypot(1, s);
      const off = w * (0.4 + rng() * 0.12);
      const px = x - (s / nl) * off * side, pz = zc + (1 / nl) * off * side;
      const set = bankSets[Math.floor(rng() * bankSets.length)];
      const size = 0.28 + rng() * 0.32;
      set.items.push([px, WATER_LEVEL - set.geo.userData.height * size * (0.35 + rng() * 0.25), pz, size, rng() * Math.PI * 2]);
    }
  }
  for (const [x, size] of [[-6.8, 0.42], [3.4, 0.36], [6.2, 0.3], [-4.2, 0.3]]) {
    const set = bankSets[1];
    set.items.push([x, WATER_LEVEL - set.geo.userData.height * size * 0.5, streamZ(x) + (rng() - 0.5) * 0.3, size, rng() * 6]);
  }
  bankSets.forEach((set, k) => {
    if (!set.items.length) return;
    const mat = makeStoneMaterial(set.type, 3300 + k, { lichen: 0.15, moss: k === 2 ? 0.6 : 0.15, rough: 0.74, vein: 0.15 });
    mat.userData.uniforms.uGroundY.value = WATER_LEVEL;
    const im = new THREE.InstancedMesh(set.geo, mat, set.items.length);
    set.items.forEach(([x, y, z, s, r], i) => {
      d.position.set(x, y, z); d.rotation.set(0, r, 0); d.scale.setScalar(s); d.updateMatrix(); im.setMatrixAt(i, d.matrix);
    });
    im.castShadow = true; im.receiveShadow = true;
    group.add(im);
  });

  // ---- rock groupings in the stroll garden ----
  const rocks = [
    ['granite', -5.4, 10.4, 0.9, 1], ['river', -4.7, 10.9, 0.45, 2], ['tall', -6.1, 10.0, 0.5, 3],
    ['mossy', 1.2, 12.0, 0.95, 4], ['flat', 2.1, 12.4, 0.6, 5],
    ['tall', 7.6, 6.6, 0.55, 6], ['granite', 8.2, 7.1, 0.7, 7],
    ['basalt', -2.4, 7.6, 0.45, 8], ['granite', 5.3, 9.3, 0.55, 9],
    ['mossy', -8.7, 1.5, 0.8, 10], ['granite', 8.9, 2.0, 0.6, 11],
  ];
  for (const [type, x, z, size, seed] of rocks) {
    const s = createStone(type, { seed: 4000 + seed, size });
    s.mesh.position.x = x; s.mesh.position.z = z;
    s.mesh.position.y += groundHeight(x, z);
    s.mesh.material.userData.uniforms.uGroundY.value = groundHeight(x, z);
    group.add(s.mesh);
  }

  // ---- planting ----
  const pt = new Planting(sky);
  const gh = groundHeight;
  // trees inside the walls
  pt.maple(-6.8, gh(-6.8, 8.9), 8.9, 21, 1.0);
  pt.maple(6.0, gh(6.0, 7.4), 7.4, 22, 0.9);
  pt.maple(8.1, gh(8.1, -1.1), -1.1, 23, 0.85);
  pt.pine(-4.6, gh(-4.6, 6.55), 6.55, 31, 1.0);
  pt.pine(7.3, gh(7.3, 13.0), 13.0, 32, 1.15);
  pt.pine(-8.1, gh(-8.1, -1.8), -1.8, 33, 0.95);
  pt.pine(-7.6, gh(-7.6, 13.6), 13.6, 34, 0.8);
  // clipped azaleas
  const az = [
    [-3.6, 12.6, 0.8, 0.55], [-2.2, 13.9, 0.65, 0.45], [6.0, 10.6, 0.9, 0.55], [7.4, 9.6, 0.6, 0.42],
    [1.0, 13.9, 0.7, 0.5], [-7.8, 11.8, 0.85, 0.55], [4.9, 13.8, 0.7, 0.5], [-0.6, 11.2, 0.55, 0.4],
    [-8.6, 0.2, 0.7, 0.5], [8.6, 0.9, 0.65, 0.45], [-6.4, 7.9, 0.6, 0.42], [2.5, 7.6, 0.55, 0.4],
    [-8.9, -3.4, 0.6, 0.45], [6.6, -3.5, 0.55, 0.42],
  ];
  az.forEach(([x, z, r, h], i) => pt.azalea(x, gh(x, z), z, 50 + i, r, h));
  // ferns along both banks and in shady corners
  for (let x = x0 + 0.8; x < x1 - 0.8; x += 0.9 + rng() * 0.9) {
    if (Math.abs(x - BRIDGE.x) < 1.0) continue;
    const side = rng() < 0.5 ? -1 : 1;
    const zc = streamZ(x), w = streamW(x);
    const z = zc + side * w * (0.78 + rng() * 0.25);
    if (side < 0 && z < 3.9) continue;
    pt.fern(x, gh(x, z), z, 70 + Math.round(x * 10), 0.8 + rng() * 0.4);
  }
  for (const [x, z] of [[-9.3, 14.6], [-9.2, 9.6], [9.3, 14.5], [9.4, 4.0], [-9.4, -3.8], [9.3, -3.6], [-1.2, 14.8], [-6.0, 14.9], [0.4, -3.9], [-3.6, -3.95]]) {
    pt.fern(x, gh(x, z), z, 90 + Math.round(x * 10 + z), 0.9 + rng() * 0.3);
  }
  // mondo grass tufts along the path and at the feet of rocks/lantern
  for (let i = 0; i < 60; i++) {
    const t = rng();
    const p = pathCurve.getPointAt(t), tg = pathCurve.getTangentAt(t);
    const side = rng() < 0.5 ? -1 : 1, off = 0.62 + rng() * 0.35;
    const x = p.x - tg.z * off * side, z = p.z + tg.x * off * side;
    if (z > z1 - 0.4 || pathDist(x, z) < 0.55) continue;
    pt.grassClump(x, gh(x, z), z, 200 + i, 0.8 + rng() * 0.5);
  }
  for (let i = 0; i < 14; i++) {
    const a = rng() * Math.PI * 2, r = 0.45 + rng() * 0.25;
    pt.grassClump(lx + Math.cos(a) * r, gh(lx, lz), lz + Math.sin(a) * r, 300 + i, 0.9);
  }
  // tall trees beyond the walls: their crowns hang over the wall tops
  const outside = [];
  for (let x = x0 - 1; x <= x1 + 1; x += 3.1 + rng()) outside.push([x, z0 - 2.6 - rng() * 2.5]);
  for (let x = x0 - 1; x <= x1 + 1; x += 3.4 + rng()) outside.push([x, z1 + 2.6 + rng() * 2.5]);
  for (let z = z0; z <= z1; z += 3.3 + rng()) { outside.push([x0 - 2.6 - rng() * 2.5, z]); outside.push([x1 + 2.6 + rng() * 2.5, z]); }
  outside.forEach(([x, z], i) => {
    if (i % 3 === 1) pt.cedar(x, -0.03, z, 500 + i, 0.85 + rng() * 0.3);
    else pt.broadTree(x, -0.03, z, 600 + i, 0.8 + rng() * 0.35);
  });
  pt.build(group);

  return { group, waterGeometry: makeStreamGeometry(), waterLevel: WATER_LEVEL };
}
