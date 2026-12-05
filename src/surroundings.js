import * as THREE from 'three';
import { mulberry32, createNoise3D, fbm3 } from './noise.js';
import { makeStoneGeometry, makeStoneMaterial } from './stones.js';
import { makeWoodMaterial, makePlasterMaterial, makeGroundMaterial, makePondFloorMaterial } from './materials.js';

// Rough-hewn granite kerb block
function curbGeometry(len, w, h, seed) {
  const rng = mulberry32(seed);
  const noise = createNoise3D(rng);
  const seg = Math.max(8, Math.round(len * 40));
  const g = new THREE.BoxGeometry(len, h, w, seg, Math.max(8, Math.round(h * 50)), 8);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // round the arrises
    const ex = Math.max(0, Math.abs(v.x) - (len / 2 - 0.02)), ey = Math.max(0, v.y - (h / 2 - 0.02)), ez = Math.max(0, Math.abs(v.z) - (w / 2 - 0.02));
    v.y -= (ex + ez) * 0.6 * (v.y > 0 ? 1 : 0);
    v.y -= ey * 0.2;
    const d = 0.006 * fbm3(noise, v.x * 6, v.y * 6, v.z * 6, 3) + 0.0025 * noise(v.x * 25, v.y * 25, v.z * 25);
    v.x += d * Math.sign(v.x) * (Math.abs(v.x) > len / 2 - 0.01 ? 1 : 0);
    if (v.y > h / 2 - 0.005) v.y += d;
    if (Math.abs(v.z) > w / 2 - 0.005) v.z += d * Math.sign(v.z);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  g.setAttribute('aCav', new THREE.BufferAttribute(new Float32Array(p.count), 1));
  return g;
}

export function buildSurroundings(scene, { bedW, bedD }) {
  const group = new THREE.Group();
  scene.add(group);
  const hw = bedW / 2, hd = bedD / 2;

  // ---- pond: bed is an island; water fills the courtyard up to a stone bank ----
  const pond = { x0: -6.6, x1: 6.6, z0: -5.3, z1: 4.4, floor: -0.55, level: -0.12 };
  const shape = new THREE.Shape();
  shape.moveTo(-40, -40); shape.lineTo(40, -40); shape.lineTo(40, 40); shape.lineTo(-40, 40); shape.lineTo(-40, -40);
  const hole = new THREE.Path();
  // ShapeGeometry lies in XY; after rotateX(-90deg) shape-y becomes -z
  hole.moveTo(pond.x0, -pond.z1); hole.lineTo(pond.x0, -pond.z0); hole.lineTo(pond.x1, -pond.z0); hole.lineTo(pond.x1, -pond.z1); hole.lineTo(pond.x0, -pond.z1);
  shape.holes.push(hole);
  const ground = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), makeGroundMaterial());
  ground.position.y = -0.03;
  ground.receiveShadow = true;
  group.add(ground);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(pond.x1 - pond.x0 + 0.4, pond.z1 - pond.z0 + 0.4).rotateX(-Math.PI / 2), makePondFloorMaterial());
  floor.position.set((pond.x0 + pond.x1) / 2, pond.floor, (pond.z0 + pond.z1) / 2);
  floor.receiveShadow = true;
  group.add(floor);
  group.userData.pond = pond;

  // ---- granite kerb around the bed ----
  const curbMat = makeStoneMaterial('granite', 7, { lichen: 0.25, colA: '#86827b', colB: '#77736d', speckAmt: 0.8, mottle: 1.2 });
  curbMat.userData.uniforms.uGroundY.value = -0.03;
  const cw = 0.16, ch = 0.7, top = 0.045;
  const addCurbRun = (x0, z0, x1, z1, seedBase) => {
    const L = Math.hypot(x1 - x0, z1 - z0);
    const nBlocks = Math.max(1, Math.round(L / 1.35));
    const bl = L / nBlocks;
    for (let i = 0; i < nBlocks; i++) {
      const t = (i + 0.5) / nBlocks;
      const g = curbGeometry(bl - 0.012, cw, ch, seedBase + i);
      const m = new THREE.Mesh(g, curbMat);
      m.position.set(x0 + (x1 - x0) * t, top - ch / 2, z0 + (z1 - z0) * t);
      m.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
      m.castShadow = true; m.receiveShadow = true;
      group.add(m);
    }
  };
  const o = cw / 2;
  addCurbRun(-hw - cw, hd + o, hw + cw, hd + o, 100);
  addCurbRun(-hw - cw, -hd - o, hw + cw, -hd - o, 200);
  addCurbRun(-hw - o, -hd, -hw - o, hd, 300);
  addCurbRun(hw + o, -hd, hw + o, hd, 400);

  // ---- outer pond bank: cut granite edging ----
  const bankTop = -0.0;
  const bankH = 0.62;
  const addBankRun = (x0, z0, x1, z1, seedBase) => {
    const L = Math.hypot(x1 - x0, z1 - z0);
    const nBlocks = Math.max(1, Math.round(L / 1.2));
    const bl = L / nBlocks;
    for (let i = 0; i < nBlocks; i++) {
      const t = (i + 0.5) / nBlocks;
      const m = new THREE.Mesh(curbGeometry(bl - 0.012, 0.22, bankH, seedBase + i), curbMat);
      m.position.set(x0 + (x1 - x0) * t, bankTop - bankH / 2, z0 + (z1 - z0) * t);
      m.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
      m.castShadow = true; m.receiveShadow = true;
      group.add(m);
    }
  };
  addBankRun(pond.x0 - 0.11, pond.z0 - 0.11, pond.x1 + 0.11, pond.z0 - 0.11, 600);
  addBankRun(pond.x0 - 0.11, pond.z1 + 0.11, pond.x1 + 0.11, pond.z1 + 0.11, 700);
  addBankRun(pond.x0 - 0.11, pond.z0, pond.x0 - 0.11, pond.z1, 800);
  addBankRun(pond.x1 + 0.11, pond.z0, pond.x1 + 0.11, pond.z1, 900);

  // ---- natural rocks along the water's edge, partly submerged ----
  const rng = mulberry32(42);
  const bankRocks = [
    ['granite', -6.0, -4.65, 1.05], ['river', -5.3, -4.95, 0.7], ['mossy', 5.85, -4.55, 1.1], ['granite', 6.15, -3.6, 0.75],
    ['basalt', -6.15, 1.2, 0.85], ['river', -6.2, 2.05, 0.65], ['mossy', 6.0, 2.6, 0.95], ['tall', 5.45, 3.35, 0.45],
    ['flat', 2.2, -4.95, 0.9], ['river', -1.8, -5.0, 0.6],
  ];
  bankRocks.forEach(([type, x, z, size], i) => {
    const g = makeStoneGeometry(type, 1300 + i, 40);
    const mat = makeStoneMaterial(type, 1300 + i);
    mat.userData.uniforms.uScale.value = size;
    mat.userData.uniforms.uGroundY.value = pond.level;
    const m = new THREE.Mesh(g, mat);
    m.scale.setScalar(size);
    m.position.set(x, pond.floor - 0.03, z);
    m.rotation.y = rng() * Math.PI * 2;
    m.castShadow = true; m.receiveShadow = true;
    group.add(m);
  });

  // ---- lily pads ----
  const padMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#2f4a1c'), roughness: 0.45, metalness: 0, side: THREE.DoubleSide });
  const padGeo = new THREE.CircleGeometry(1, 28, 0.25, Math.PI * 2 - 0.25).rotateX(-Math.PI / 2);
  const pads = new THREE.InstancedMesh(padGeo, padMat, 26);
  const pd = new THREE.Object3D();
  const clusters = [[-5.3, 3.4], [4.9, -4.3], [-5.6, -2.2], [5.6, 1.0]];
  const col = new THREE.Color();
  for (let i = 0; i < 26; i++) {
    const [cx, cz] = clusters[i % clusters.length];
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * 0.55;
    const s2 = 0.08 + rng() * 0.09;
    pd.position.set(cx + Math.cos(a) * r, pond.level + 0.004 + rng() * 0.002, cz + Math.sin(a) * r);
    pd.rotation.set(0, rng() * Math.PI * 2, 0);
    pd.scale.set(s2, 1, s2);
    pd.updateMatrix();
    pads.setMatrixAt(i, pd.matrix);
    pads.setColorAt(i, col.setHSL(0.24 + rng() * 0.05, 0.45, 0.16 + rng() * 0.08));
  }
  pads.receiveShadow = true; pads.castShadow = true;
  group.add(pads);

  // ---- earthen walls with a tiled cap ----
  const plaster = makePlasterMaterial();
  const roofMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#3c3e42'), roughness: 0.55, metalness: 0.05 });
  const wallH = 1.9, wallT = 0.35;
  const addWall = (cx, cz, len, rotY) => {
    const w = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(len, wallH, wallT), plaster);
    body.position.y = wallH / 2 - 0.03;
    body.castShadow = true; body.receiveShadow = true;
    w.add(body);
    // white plaster band + roof cap
    const cap = new THREE.Mesh(new THREE.BoxGeometry(len + 0.2, 0.08, wallT + 0.5), roofMat);
    cap.position.y = wallH + 0.02;
    cap.castShadow = true; cap.receiveShadow = true;
    w.add(cap);
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(len + 0.2, 0.12, 0.16), roofMat);
    ridge.position.y = wallH + 0.2;
    w.add(ridge);
    // sloped roof boards with rows of round tiles
    const slope = 0.42, slabW = 0.42;
    const nT = Math.floor((len + 0.2) / 0.1);
    const tileGeo = new THREE.CylinderGeometry(0.03, 0.03, slabW, 10, 1);
    tileGeo.rotateX(Math.PI / 2);
    const tiles = new THREE.InstancedMesh(tileGeo, roofMat, nT * 2);
    const d = new THREE.Object3D();
    let k = 0;
    for (const side of [-1, 1]) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(len + 0.2, 0.04, slabW), roofMat);
      slab.position.set(0, wallH + 0.12, side * 0.19);
      slab.rotation.x = side * slope;
      slab.castShadow = true; slab.receiveShadow = true;
      w.add(slab);
      for (let i = 0; i < nT; i++) {
        d.position.set(-len / 2 - 0.1 + (i + 0.5) * 0.1, wallH + 0.15, side * 0.2);
        d.rotation.set(side * slope, 0, 0);
        d.updateMatrix();
        tiles.setMatrixAt(k++, d.matrix);
      }
    }
    tiles.castShadow = true; tiles.receiveShadow = true;
    w.add(tiles);
    w.position.set(cx, 0, cz);
    w.rotation.y = rotY;
    group.add(w);
  };
  const backZ = pond.z0 - 1.2;
  const sideX = pond.x1 + 1.3;
  const frontZ = pond.z1 + 0.9;
  addWall(0, backZ, sideX * 2 + 0.35, 0);
  addWall(-sideX, (backZ + frontZ) / 2, frontZ - backZ, Math.PI / 2);
  addWall(sideX, (backZ + frontZ) / 2, frontZ - backZ, -Math.PI / 2);

  // ---- engawa veranda in the foreground ----
  const wood = makeWoodMaterial({ axis: 'x', weather: 0.55, tint: '#6f5a46', dark: '#3e3025', grey: '#76716a' });
  const deckY = 0.42, deckZ0 = pond.z1 - 0.75, deckDepth = 1.6;
  const plankW = 0.145, nPlanks = Math.floor(deckDepth / plankW);
  const plankGeo = new THREE.BoxGeometry(sideX * 2, 0.035, plankW - 0.012, 1, 1, 1);
  const planks = new THREE.InstancedMesh(plankGeo, wood, nPlanks);
  const d = new THREE.Object3D();
  for (let i = 0; i < nPlanks; i++) {
    d.position.set((rng() - 0.5) * 0.3, deckY - 0.0175 + (rng() - 0.5) * 0.002, deckZ0 + (i + 0.5) * plankW);
    d.rotation.set(0, 0, 0);
    d.updateMatrix();
    planks.setMatrixAt(i, d.matrix);
  }
  planks.castShadow = true; planks.receiveShadow = true;
  group.add(planks);
  const beam = new THREE.Mesh(new THREE.BoxGeometry(sideX * 2, 0.16, 0.12), makeWoodMaterial({ axis: 'x', weather: 0.6, tint: '#6d5a48' }));
  beam.position.set(0, deckY - 0.115, deckZ0 + 0.06);
  beam.castShadow = true; beam.receiveShadow = true;
  group.add(beam);
  const postMat = makeWoodMaterial({ axis: 'y', weather: 0.55, tint: '#6d5a48' });
  const fstoneMat = makeStoneMaterial('granite', 77, { lichen: 0.6 });
  for (let x = -6.3; x <= 6.4; x += 1.8) {
    const postH = deckY - 0.2 - pond.floor;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, postH, 0.1), postMat);
    post.position.set(x, pond.floor + postH / 2, deckZ0 + 0.15);
    post.castShadow = true; group.add(post);
    const fs = new THREE.Mesh(makeStoneGeometry('flat', 900 + Math.round(x * 10), 20), fstoneMat);
    fs.scale.setScalar(0.28);
    fs.position.set(x, pond.floor - 0.02, deckZ0 + 0.15);
    fs.castShadow = true; fs.receiveShadow = true;
    group.add(fs);
  }

  return group;
}
