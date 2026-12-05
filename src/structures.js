// Built elements: walls with low arched culverts, the closed entrance gate,
// an arched wooden bridge, kerbs and a stone lantern.
import * as THREE from 'three';
import { mulberry32, createNoise3D, fbm3 } from './noise.js';
import { makeStoneMaterial } from './stones.js';
import { makeWoodMaterial, makePlasterMaterial } from './materials.js';

// Rough-hewn granite block (kerbs, abutments, bank edging)
export function curbGeometry(len, w, h, seed) {
  const rng = mulberry32(seed);
  const noise = createNoise3D(rng);
  const seg = Math.max(8, Math.round(len * 40));
  const g = new THREE.BoxGeometry(len, h, w, seg, Math.max(6, Math.round(h * 50)), 8);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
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

const plaster = makePlasterMaterial();
const roofMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#3a3c40'), roughness: 0.5, metalness: 0.05 });
const graniteMat = makeStoneMaterial('granite', 501, { lichen: 0.5, colA: '#7d7971', colB: '#6a665f', mottle: 1.4 });
const tunnelMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#141311'), roughness: 1, side: THREE.BackSide });

// tiled cap: board, sloped slabs, rows of round tiles, ridge
function wallCap(len, H, T) {
  const w = new THREE.Group();
  const cap = new THREE.Mesh(new THREE.BoxGeometry(len + 0.2, 0.08, T + 0.5), roofMat);
  cap.position.y = H + 0.02;
  w.add(cap);
  const slope = 0.42, slabW = 0.46;
  const nT = Math.floor((len + 0.2) / 0.1);
  const tileGeo = new THREE.CylinderGeometry(0.032, 0.032, slabW, 10, 1);
  tileGeo.rotateX(Math.PI / 2);
  const tiles = new THREE.InstancedMesh(tileGeo, roofMat, nT * 2);
  const d = new THREE.Object3D();
  let k = 0;
  for (const side of [-1, 1]) {
    const slab = new THREE.Mesh(new THREE.BoxGeometry(len + 0.2, 0.04, slabW), roofMat);
    slab.position.set(0, H + 0.13, side * 0.21);
    slab.rotation.x = side * slope;
    w.add(slab);
    for (let i = 0; i < nT; i++) {
      d.position.set(-len / 2 - 0.1 + (i + 0.5) * 0.1, H + 0.16, side * 0.22);
      d.rotation.set(side * slope, 0, 0);
      d.updateMatrix();
      tiles.setMatrixAt(k++, d.matrix);
    }
  }
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(len + 0.2, 0.13, 0.17), roofMat);
  ridge.position.y = H + 0.24;
  w.add(ridge, tiles);
  w.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return w;
}

// A straight wall from a to b (wall centre line). holes: [{ at, width, bottom, spring, rise, culvert, rect }]
export function wallRun(a, b, H, T, holes = []) {
  const g = new THREE.Group();
  const L = Math.hypot(b.x - a.x, b.z - a.z);
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.95); shape.lineTo(L, -0.95); shape.lineTo(L, H); shape.lineTo(0, H); shape.lineTo(0, -0.95);
  for (const h of holes) {
    const p = new THREE.Path();
    const x0 = h.at - h.width / 2, x1 = h.at + h.width / 2;
    if (h.rect) {
      p.moveTo(x0, h.bottom); p.lineTo(x1, h.bottom); p.lineTo(x1, h.top); p.lineTo(x0, h.top); p.lineTo(x0, h.bottom);
    } else {
      p.moveTo(x0, h.bottom); p.lineTo(x1, h.bottom); p.lineTo(x1, h.spring);
      p.absellipse(h.at, h.spring, h.width / 2, h.rise, 0, Math.PI, false);
      p.lineTo(x0, h.bottom);
    }
    shape.holes.push(p);
  }
  const body = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false, curveSegments: 24 }), plaster);
  body.geometry.translate(0, 0, -T / 2);
  body.castShadow = true; body.receiveShadow = true;
  g.add(body);
  const cap = wallCap(L, H, T);
  cap.position.x = L / 2;
  g.add(cap);
  // granite plinth course along the foot of the wall, both faces
  const nB = Math.max(1, Math.round(L / 1.1));
  for (let i = 0; i < nB; i++) {
    const cx = (i + 0.5) * L / nB;
    if (holes.some((h) => Math.abs(cx - h.at) < h.width / 2 + L / nB / 2)) continue;
    for (const side of [-1, 1]) {
      const m = new THREE.Mesh(curbGeometry(L / nB - 0.01, 0.1, 0.4, 2000 + i * 2 + (side > 0 ? 1 : 0) + Math.round(a.x * 7 + a.z * 13)), graniteMat);
      m.position.set(cx, 0.12, side * (T / 2 + 0.04));
      m.castShadow = true; m.receiveShadow = true;
      g.add(m);
    }
  }
  for (const h of holes) {
    if (!h.culvert) continue;
    // voussoir ring around the arch, proud of both faces
    const t = 0.17, rb = h.bottom;
    const s = new THREE.Shape();
    s.moveTo(h.at - h.width / 2 - t, rb); s.lineTo(h.at - h.width / 2 - t, h.spring);
    s.absellipse(h.at, h.spring, h.width / 2 + t, h.rise + t, Math.PI, 0, true);
    s.lineTo(h.at + h.width / 2 + t, rb); s.lineTo(h.at + h.width / 2, rb); s.lineTo(h.at + h.width / 2, h.spring);
    s.absellipse(h.at, h.spring, h.width / 2, h.rise, 0, Math.PI, false);
    s.lineTo(h.at - h.width / 2, rb);
    const ring = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: T + 0.08, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.01, bevelSegments: 1, curveSegments: 24 }), graniteMat);
    ring.geometry.translate(0, 0, -(T + 0.08) / 2);
    ring.castShadow = true; ring.receiveShadow = true;
    g.add(ring);
    // dark culvert running on beyond the wall
    const th = h.spring + h.rise - rb, tl = 2.4;
    const tun = new THREE.Mesh(new THREE.BoxGeometry(h.width, th, tl), tunnelMat);
    tun.position.set(h.at, rb + th / 2, h.culvert * (T / 2 + tl / 2));
    tun.castShadow = true;
    g.add(tun);
  }
  g.position.set(a.x, 0, a.z);
  g.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
  return g;
}

// Closed entrance gate set into the wall (seen from inside the garden)
export function gate(x, z, H, T, faceSign = -1) {
  const g = new THREE.Group();
  const woodV = makeWoodMaterial({ axis: 'y', weather: 0.5, tint: '#5f4a38', dark: '#33271d', grey: '#6d665c' });
  const woodX = makeWoodMaterial({ axis: 'x', weather: 0.5, tint: '#5f4a38', dark: '#33271d', grey: '#6d665c' });
  const iron = new THREE.MeshStandardMaterial({ color: new THREE.Color('#1c1a18'), roughness: 0.45, metalness: 0.7 });
  const W = 2.0, DH = 2.55;
  // posts and lintel
  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.26, 3.05, 0.3), woodV);
    post.position.set(s * (W / 2 + 0.13), 3.05 / 2 - 0.03, 0);
    g.add(post);
  }
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(W + 0.9, 0.26, 0.3), woodX);
  lintel.position.set(0, DH + 0.15, 0);
  g.add(lintel);
  const lintel2 = new THREE.Mesh(new THREE.BoxGeometry(W + 0.6, 0.16, 0.26), woodX);
  lintel2.position.set(0, 2.95, 0);
  g.add(lintel2);
  // door leaves: vertical boards, battens and studs on the garden side
  const leafW = W / 2;
  const boardW = leafW / 5;
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(boardW - 0.006, DH, 0.06), woodV);
      b.position.set(s * (i + 0.5) * boardW, DH / 2 - 0.02, 0);
      g.add(b);
    }
    for (const y of [0.35, 1.25, 2.15]) {
      const bat = new THREE.Mesh(new THREE.BoxGeometry(leafW - 0.06, 0.12, 0.04), woodX);
      bat.position.set(s * leafW / 2, y, faceSign * 0.05);
      g.add(bat);
      for (let i = 0; i < 4; i++) {
        const st = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), iron);
        st.position.set(s * (0.12 + i * (leafW - 0.24) / 3), y, faceSign * 0.075);
        g.add(st);
      }
    }
    // ring pull
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.008, 6, 20), iron);
    ring.position.set(s * 0.14, 1.15, faceSign * 0.085);
    g.add(ring);
  }
  // little gabled roof over the gate
  const roof = new THREE.Group();
  const span = W + 1.3, depth = T + 1.4;
  for (const side of [-1, 1]) {
    const slab = new THREE.Mesh(new THREE.BoxGeometry(span, 0.06, depth / 2 + 0.15), roofMat);
    slab.position.set(0, 3.35, side * depth / 4);
    slab.rotation.x = side * 0.5;
    roof.add(slab);
    const nT = Math.floor(span / 0.11);
    const tg = new THREE.CylinderGeometry(0.035, 0.035, depth / 2 + 0.15, 10);
    tg.rotateX(Math.PI / 2);
    const tiles = new THREE.InstancedMesh(tg, roofMat, nT);
    const d = new THREE.Object3D();
    for (let i = 0; i < nT; i++) {
      d.position.set(-span / 2 + (i + 0.5) * 0.11, 3.39, side * depth / 4);
      d.rotation.set(side * 0.5, 0, 0); d.updateMatrix(); tiles.setMatrixAt(i, d.matrix);
    }
    roof.add(tiles);
  }
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(span + 0.1, 0.18, 0.2), roofMat);
  ridge.position.y = 3.58;
  roof.add(ridge);
  g.add(roof);
  // threshold stone on the garden side
  const th = new THREE.Mesh(curbGeometry(2.4, 0.7, 0.2, 77), graniteMat);
  th.position.set(0, -0.05, faceSign * 0.5);
  g.add(th);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  g.position.set(x, 0, z);
  return g;
}

// Small arched wooden bridge, spanning along z.
export function bridge(x, zS, zN, width, yEnds = 0.05, rise = 0.42) {
  const g = new THREE.Group();
  const woodX = makeWoodMaterial({ axis: 'x', weather: 0.55, tint: '#6a5442', dark: '#3a2c21', grey: '#78726a' });
  const woodZ = makeWoodMaterial({ axis: 'z', weather: 0.55, tint: '#6a5442', dark: '#3a2c21', grey: '#78726a' });
  const woodY = makeWoodMaterial({ axis: 'y', weather: 0.55, tint: '#6a5442', dark: '#3a2c21', grey: '#78726a' });
  const L = Math.abs(zN - zS), dir = Math.sign(zN - zS);
  const at = (t) => new THREE.Vector3(x, yEnds + rise * Math.sin(Math.PI * t), zS + dir * L * t);
  const tiltAt = (t) => Math.atan2(-rise * Math.PI * Math.cos(Math.PI * t), dir * L);
  const alongBox = (t0, t1, dx, dy, w, h, mat) => {
    const p0 = at(t0), p1 = at(t1);
    const len = p0.distanceTo(p1);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, len + 0.01), mat);
    m.position.copy(p0).add(p1).multiplyScalar(0.5).add(new THREE.Vector3(dx, dy, 0));
    m.rotation.x = Math.atan2(-(p1.y - p0.y), p1.z - p0.z);
    g.add(m);
  };
  const N = 16;
  for (let i = 0; i < N; i++) {
    const t0 = i / N, t1 = (i + 1) / N;
    for (const s of [-1, 1]) {
      alongBox(t0, t1, s * (width / 2 - 0.08), -0.1, 0.09, 0.15, woodZ);        // stringers
      alongBox(t0, t1, s * (width / 2 + 0.01), 0.74, 0.07, 0.06, woodZ);         // top rail
      alongBox(t0, t1, s * (width / 2 + 0.01), 0.36, 0.045, 0.045, woodZ);       // mid rail
    }
  }
  // deck planks across the span
  const nP = Math.round(L / 0.125);
  for (let i = 0; i < nP; i++) {
    const t = (i + 0.5) / nP;
    const p = at(t);
    const pl = new THREE.Mesh(new THREE.BoxGeometry(width, 0.04, 0.115), woodX);
    pl.position.copy(p).add(new THREE.Vector3(0, 0.0, 0));
    pl.rotation.x = tiltAt(t);
    g.add(pl);
  }
  // posts
  for (const t of [0.02, 0.26, 0.5, 0.74, 0.98]) {
    for (const s of [-1, 1]) {
      const p = at(t);
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.86, 0.085), woodY);
      post.position.set(x + s * (width / 2 + 0.01), p.y + 0.39, p.z);
      g.add(post);
      if (t < 0.05 || t > 0.95) {
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.12, 4), woodY);
        cap.position.set(x + s * (width / 2 + 0.01), p.y + 0.88, p.z);
        cap.rotation.y = Math.PI / 4;
        g.add(cap);
      }
    }
  }
  // granite abutments
  for (const z of [zS, zN]) {
    const ab = new THREE.Mesh(curbGeometry(width + 0.5, 0.45, 0.5, Math.round(z * 10) + 300), graniteMat);
    ab.position.set(x, yEnds - 0.3, z - dir * 0.05 * (z === zS ? -1 : 1));
    g.add(ab);
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

// Kasuga-style stone lantern
export function lantern(x, y, z, seed = 1) {
  const g = new THREE.Group();
  const mat = makeStoneMaterial('granite', 900 + seed, { lichen: 0.9, moss: 0.35, colA: '#7a766e', colB: '#5c5852', speckAmt: 0.5 });
  const add = (geo, py, ry = Math.PI / 6) => {
    geo.setAttribute('aCav', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count), 1));
    const m = new THREE.Mesh(geo, mat); m.position.y = py; m.rotation.y = ry; g.add(m); return m;
  };
  add(new THREE.CylinderGeometry(0.3, 0.34, 0.14, 6), 0.07);
  add(new THREE.CylinderGeometry(0.2, 0.28, 0.1, 6), 0.19);
  add(new THREE.CylinderGeometry(0.075, 0.085, 0.72, 16), 0.6, 0);
  add(new THREE.TorusGeometry(0.085, 0.018, 6, 16).rotateX(Math.PI / 2), 0.62, 0);
  add(new THREE.CylinderGeometry(0.26, 0.16, 0.14, 6), 1.02);
  add(new THREE.CylinderGeometry(0.19, 0.19, 0.3, 6), 1.24);
  // light-box windows (dark recesses)
  const dark = new THREE.MeshStandardMaterial({ color: '#0b0a09', roughness: 1 });
  for (let i = 0; i < 2; i++) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.17), dark);
    const a = i * Math.PI;
    w.position.set(Math.sin(a) * 0.166, 1.24, Math.cos(a) * 0.166);
    w.rotation.y = a;
    g.add(w);
  }
  add(new THREE.CylinderGeometry(0.1, 0.42, 0.22, 6), 1.5);
  add(new THREE.CylinderGeometry(0.44, 0.44, 0.04, 6), 1.39);
  add(new THREE.CylinderGeometry(0.07, 0.09, 0.07, 12), 1.64, 0);
  const tip = add(new THREE.SphereGeometry(0.075, 16, 12), 1.72, 0);
  tip.scale.y = 1.25;
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  g.position.set(x, y, z);
  return g;
}
