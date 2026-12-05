// Procedural planting: leaf-card foliage on recursively grown branch skeletons.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from './noise.js';
import { NOISE_GLSL } from './noise.glsl.js';

// ------------------------------------------------------------------ textures
function canvasTex(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const hsl = (h, s, l, a = 1) => `hsla(${Math.round(h)},${Math.round(s)}%,${Math.round(l)}%,${a})`;

function leafPath(g, kind, r) {
  g.beginPath();
  if (kind === 'maple') {
    // seven pointed lobes, deep sinuses (Acer palmatum)
    const n = 7;
    for (let i = 0; i <= n * 2; i++) {
      const a = -Math.PI / 2 + (i / (n * 2)) * Math.PI * 2;
      const tip = i % 2 === 0;
      const rr = tip ? r * (0.75 + 0.25 * Math.cos((i / (n * 2) - 0.5) * Math.PI * 1.2) ** 2) : r * 0.32;
      const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
  } else {
    g.moveTo(0, -r);
    g.bezierCurveTo(r * 0.55, -r * 0.55, r * 0.5, r * 0.45, 0, r);
    g.bezierCurveTo(-r * 0.5, r * 0.45, -r * 0.55, -r * 0.55, 0, -r);
  }
  g.closePath();
}

function makeLeafCardTexture(kind, seed) {
  const rng = mulberry32(seed);
  return canvasTex(512, (g, S) => {
    g.clearRect(0, 0, S, S);
    g.lineCap = 'round';
    if (kind === 'pine' || kind === 'cedar') {
      // needle tufts
      const tufts = kind === 'pine' ? 42 : 70;
      for (let t = 0; t < tufts; t++) {
        const cx = S * (0.15 + 0.7 * rng()), cy = S * (0.15 + 0.7 * rng());
        const n = kind === 'pine' ? 80 : 55, L = S * (kind === 'pine' ? 0.16 : 0.1);
        const base = rng() * Math.PI * 2;
        for (let i = 0; i < n; i++) {
          const a = base + (rng() - 0.5) * 2.6, l = L * (0.6 + 0.4 * rng());
          g.strokeStyle = kind === 'pine' ? hsl(95 + rng() * 25, 38 + rng() * 15, 22 + rng() * 14) : hsl(100 + rng() * 20, 32, 22 + rng() * 12);
          g.lineWidth = S * 0.008;
          g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * l, cy + Math.sin(a) * l); g.stroke();
        }
      }
      return;
    }
    const cfg = {
      maple: { n: 95, r: [0.07, 0.1], col: () => rng() < 0.15 ? hsl(28 + rng() * 12, 85, 42) : hsl(rng() * 14 - 4 + 360, 75 + rng() * 15, 34 + rng() * 14) },
      broad: { n: 130, r: [0.06, 0.09], col: () => hsl(85 + rng() * 25, 42 + rng() * 15, 28 + rng() * 16) },
      azalea: { n: 320, r: [0.035, 0.05], col: () => hsl(92 + rng() * 22, 45, 24 + rng() * 14) },
    }[kind];
    for (let i = 0; i < cfg.n; i++) {
      const r = S * (cfg.r[0] + rng() * (cfg.r[1] - cfg.r[0]));
      const rr0 = Math.sqrt(rng()) * 0.4, aa0 = rng() * Math.PI * 2;
      const x = S * (0.5 + Math.cos(aa0) * rr0), y = S * (0.5 + Math.sin(aa0) * rr0);
      g.save(); g.translate(x, y); g.rotate(rng() * Math.PI * 2);
      const c = cfg.col();
      // stem
      g.strokeStyle = 'rgba(60,40,20,0.9)'; g.lineWidth = S * 0.004;
      g.beginPath(); g.moveTo(0, r * 0.3); g.lineTo(0, r * 1.5); g.stroke();
      leafPath(g, kind === 'maple' ? 'maple' : 'ovate', r);
      const grd = g.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
      grd.addColorStop(0, c); grd.addColorStop(1, c.replace(/(\d+)%,1\)$/, (m, l) => `${Math.max(0, +l - 8)}%,1)`));
      g.fillStyle = grd; g.fill();
      // veins
      g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = S * 0.002;
      g.beginPath(); g.moveTo(0, r * 0.3); g.lineTo(0, -r * 0.9); g.stroke();
      g.restore();
    }
    if (kind === 'azalea') {
      // a scatter of late pink blossoms
      for (let i = 0; i < 6; i++) {
        const x = S * 0.15 + rng() * S * 0.7, y = S * 0.15 + rng() * S * 0.7, r = S * 0.03;
        g.fillStyle = hsl(335 + rng() * 15, 70, 62);
        for (let k = 0; k < 5; k++) {
          const a = k / 5 * Math.PI * 2;
          g.beginPath(); g.ellipse(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6, r * 0.6, r * 0.42, a, 0, Math.PI * 2); g.fill();
        }
        g.fillStyle = hsl(345, 60, 40); g.beginPath(); g.arc(x, y, r * 0.2, 0, Math.PI * 2); g.fill();
      }
    }
  });
}

function makeFernTexture() {
  return canvasTex(512, (g, S) => {
    g.clearRect(0, 0, S, S);
    const rng = mulberry32(77);
    // one frond, base at bottom centre, tip at top
    const n = 22;
    for (let i = 0; i < n; i++) {
      const t = i / n, y = S * (0.97 - t * 0.92), len = S * 0.36 * Math.sin(Math.PI * Math.min(1, t * 1.15 + 0.08)) * (1 - t * 0.55);
      for (const side of [-1, 1]) {
        g.save(); g.translate(S / 2, y); g.rotate(side * (1.15 - t * 0.4));
        // pinna: row of small lobes
        const m = 9;
        for (let k = 0; k < m; k++) {
          const u = k / m, rr = S * 0.016 * (1 - u * 0.6);
          g.fillStyle = hsl(95 + rng() * 15, 48, 30 + rng() * 12);
          g.beginPath(); g.ellipse(0, -len * (u + 0.06), rr * 1.6, rr, 0, 0, Math.PI * 2); g.fill();
        }
        g.restore();
      }
    }
    g.strokeStyle = hsl(80, 35, 20); g.lineWidth = S * 0.008;
    g.beginPath(); g.moveTo(S / 2, S); g.lineTo(S / 2, S * 0.05); g.stroke();
  });
}

function makeGrassTexture() {
  return canvasTex(256, (g, S) => {
    g.clearRect(0, 0, S, S);
    const rng = mulberry32(5);
    for (let i = 0; i < 60; i++) {
      const x0 = S * (0.3 + rng() * 0.4), h = S * (0.55 + rng() * 0.43), bend = (rng() - 0.5) * S * 0.7;
      g.strokeStyle = hsl(100 + rng() * 25, 40, 18 + rng() * 14); g.lineWidth = S * (0.012 + rng() * 0.01);
      g.beginPath(); g.moveTo(x0, S); g.quadraticCurveTo(x0 + bend * 0.2, S - h * 0.6, x0 + bend, S - h); g.stroke();
    }
  });
}

// ------------------------------------------------------------------ materials
// Leaf cards: normals bent toward the crown's outward direction (aOut), no
// back-face flip, and light transmitted through the leaves when back-lit.
export function makeFoliageMaterial(map, sky, { trans = 0.35, rough = 0.7 } = {}) {
  const mat = new THREE.MeshStandardMaterial({ map, alphaTest: 0.3, side: THREE.DoubleSide, roughness: rough, metalness: 0, alphaToCoverage: true });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = sky.U.uSunDir;
    shader.uniforms.uSunE = sky.U.uSunE;
    shader.uniforms.uTrans = { value: trans };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aOut;`)
      .replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>
        transformedNormal = normalize(mix(normalize(transformedNormal), normalize(normalMatrix * aOut), 0.82));`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uSunDir; uniform vec3 uSunE; uniform float uTrans;`)
      .replace('#include <normal_fragment_begin>', `
        float faceDirection = gl_FrontFacing ? 1.0 : -1.0;
        vec3 normal = normalize(vNormal);
        vec3 nonPerturbedNormal = normal;`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        vec3 Lv = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
        float back = pow(max(dot(-normalize(vViewPosition), Lv), 0.0), 3.0);
        reflectedLight.directDiffuse += diffuseColor.rgb * uSunE * uTrans * (0.08 + back) * 0.12;`);
  };
  mat.customProgramCacheKey = () => 'foliage';
  return mat;
}

function depthMatFor(map) {
  return new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.3, side: THREE.DoubleSide });
}

export function makeBarkMaterial({ colA = '#4a3f36', colB = '#2a231e', plates = 0.5 } = {}) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 });
  const U = { uA: { value: new THREE.Color(colA) }, uB: { value: new THREE.Color(colB) }, uPlates: { value: plates } };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, U);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vBP; varying vec3 vBU;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vBP = (modelMatrix * vec4(position, 1.0)).xyz; vBU = vec3(uv, 0.0);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uA; uniform vec3 uB; uniform float uPlates;
        varying vec3 vBP; varying vec3 vBU; float gBH;
        ${NOISE_GLSL}
        vec3 perturbNormalPhys(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDir) {
          vec3 sx = dFdx(surf_pos); vec3 sy = dFdy(surf_pos);
          vec3 R1 = cross(sy, surf_norm); vec3 R2 = cross(surf_norm, sx);
          float det = dot(sx, R1) * faceDir;
          return normalize(abs(det) * surf_norm - sign(det) * (dHdxy.x * R1 + dHdxy.y * R2));
        }`)
      .replace('#include <map_fragment>', `
        // cylinder uv: x around, y along the branch -> furrows run lengthwise
        vec2 q = vec2(vBU.x * 6.0, vBU.y * 1.2) + vBP.xz * 0.3;
        float f = vnoise2(vec2(q.x * 3.0, q.y * 0.6 + vBP.y * 1.5));
        float pl = vnoise2(vec2(q.x * 2.0, vBP.y * 4.0));
        float furrow = smoothstep(0.35, 0.65, f);
        vec3 col = mix(uB, uA, furrow);
        col = mix(col, uA * 1.25, smoothstep(0.6, 0.8, pl) * uPlates);
        col *= 0.75 + 0.5 * vnoise2(vBP.xy * 23.0 + vBP.zy * 17.0);
        // lichen flecks
        col = mix(col, vec3(0.33, 0.36, 0.28), smoothstep(0.72, 0.8, fbm2(vBP.xz * 4.0 + vBP.y * 3.0)) * 0.6);
        diffuseColor.rgb = col;
        gBH = 0.006 * furrow + 0.003 * pl;`)
      .replace('#include <normal_fragment_maps>', `
        normal = perturbNormalPhys(-vViewPosition, normal, vec2(dFdx(gBH), dFdy(gBH)), faceDirection);`);
  };
  mat.customProgramCacheKey = () => 'bark';
  return mat;
}

// ------------------------------------------------------------------ growth
const UP = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();

class Skeleton {
  constructor() { this.parts = []; }
  seg(a, b, ra, rb, radial = 7) {
    const len = a.distanceTo(b);
    if (len < 1e-4) return;
    const g = new THREE.CylinderGeometry(rb, ra, len, radial, 1, true);
    g.translate(0, len / 2, 0);
    _q.setFromUnitVectors(UP, b.clone().sub(a).normalize());
    g.applyQuaternion(_q);
    g.translate(a.x, a.y, a.z);
    this.parts.push(g);
  }
  geometry() { return this.parts.length ? mergeGeometries(this.parts) : null; }
}

class Cards {
  constructor() { this.m = []; this.out = []; this.col = []; }
  add(pos, size, out, rng, { upBias = 0, color = 1 } = {}) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rng() * Math.PI * 2, rng() * Math.PI * 2, rng() * Math.PI * 2));
    if (upBias > 0) {
      // lay the card more flat (facing up) for pads/clipped shrubs
      const flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2 + (rng() - 0.5) * 0.9, rng() * Math.PI * 2, 0, 'YXZ'));
      q.slerp(flat, upBias);
    }
    const s = size * (0.75 + rng() * 0.5);
    this.m.push(new THREE.Matrix4().compose(pos, q, new THREE.Vector3(s, s, s)));
    this.out.push(out.x, out.y, out.z);
    const c = color * (0.8 + rng() * 0.4);
    this.col.push(c, c * (0.95 + rng() * 0.1), c);
  }
  mesh(geo, mat, depthMat) {
    const n = this.m.length;
    if (!n) return null;
    const g = geo.clone();
    g.setAttribute('aOut', new THREE.InstancedBufferAttribute(new Float32Array(this.out), 3));
    const im = new THREE.InstancedMesh(g, mat, n);
    this.m.forEach((m, i) => im.setMatrixAt(i, m));
    im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.col), 3);
    im.castShadow = true; im.receiveShadow = true;
    im.customDepthMaterial = depthMat;
    im.frustumCulled = false;
    return im;
  }
}

const rnd = (rng, a, b) => a + (b - a) * rng();
function randomPerp(dir, rng) {
  const t = Math.abs(dir.y) < 0.9 ? UP : new THREE.Vector3(1, 0, 0);
  const a = new THREE.Vector3().crossVectors(dir, t).normalize();
  const b = new THREE.Vector3().crossVectors(dir, a);
  const th = rng() * Math.PI * 2;
  return a.multiplyScalar(Math.cos(th)).addScaledVector(b, Math.sin(th));
}

// Generic deciduous grower (maple, outside broadleaf trees)
function growDeciduous(sk, cards, rng, base, P) {
  const crown = base.clone().add(new THREE.Vector3(0, P.height * 0.62, 0));
  const branch = (pos, dir, len, r, depth) => {
    const nSeg = Math.max(2, Math.round(len / 0.4));
    let p = pos.clone(); const d = dir.clone();
    for (let i = 0; i < nSeg; i++) {
      d.addScaledVector(randomPerp(d, rng), P.bend).addScaledVector(UP, P.upward).normalize();
      const q = p.clone().addScaledVector(d, len / nSeg);
      const r0 = r * (1 - 0.35 * i / nSeg), r1 = r * (1 - 0.35 * (i + 1) / nSeg);
      sk.seg(p, q, r0, r1, depth < 2 ? 8 : 5);
      p = q;
    }
    const terminal = depth >= P.depth || r < 0.008;
    if (terminal || (P.innerLeaves && depth >= P.depth - 1)) {
      const nl = terminal ? P.leaves : Math.round(P.leaves * P.innerLeaves);
      for (let k = 0; k < nl; k++) {
        const lp = p.clone().add(new THREE.Vector3(rng() - 0.5, (rng() - 0.5) * 0.7, rng() - 0.5).multiplyScalar(P.cluster));
        const out = lp.clone().sub(crown).normalize().add(new THREE.Vector3(0, 0.35, 0)).normalize();
        cards.add(lp, P.leafSize, out, rng, { color: 0.85 + 0.25 * Math.min(1, (lp.y - base.y) / P.height) });
      }
      if (terminal) return;
    }
    const n = P.children + (rng() < 0.4 ? 1 : 0);
    for (let c = 0; c < n; c++) {
      const nd = d.clone().addScaledVector(randomPerp(d, rng), Math.tan(rnd(rng, P.spread[0], P.spread[1]))).normalize();
      branch(p, nd, len * rnd(rng, P.lenF?.[0] ?? 0.62, P.lenF?.[1] ?? 0.8), r * (P.rF ?? 0.62), depth + 1);
    }
  };
  const trunkDir = new THREE.Vector3(rnd(rng, -1, 1) * P.lean, 1, rnd(rng, -1, 1) * P.lean).normalize();
  branch(base, trunkDir, P.height * P.trunkFrac, P.trunkR, 0);
}

// Japanese black pine, cloud-pruned (niwaki): sinuous trunk, horizontal arms ending in needle pads.
function growPine(sk, cards, rng, base, P) {
  const pts = [base.clone()];
  const d = new THREE.Vector3(rnd(rng, -1, 1) * P.lean, 1, rnd(rng, -1, 1) * P.lean).normalize();
  const nSeg = 14, segL = P.height / nSeg;
  for (let i = 0; i < nSeg; i++) {
    d.addScaledVector(randomPerp(d, rng), 0.28).addScaledVector(UP, 0.12).normalize();
    pts.push(pts[i].clone().addScaledVector(d, segL));
  }
  for (let i = 0; i < nSeg; i++) {
    const t = i / nSeg;
    sk.seg(pts[i], pts[i + 1], P.trunkR * (1 - 0.75 * t), P.trunkR * (1 - 0.75 * (t + 1 / nSeg)), 9);
  }
  const pad = (c, rx, ry) => {
    const n = Math.round(rx * rx * P.density);
    for (let k = 0; k < n; k++) {
      const a = rng() * Math.PI * 2, rr = Math.sqrt(rng());
      const y = (rng() - 0.35) * ry * (1 - rr * 0.6);
      const lp = c.clone().add(new THREE.Vector3(Math.cos(a) * rr * rx, y, Math.sin(a) * rr * rx * 0.85));
      const out = new THREE.Vector3(Math.cos(a) * rr * 0.6, 1, Math.sin(a) * rr * 0.6).normalize();
      cards.add(lp, P.leafSize, out, rng, { upBias: 0.55 });
    }
  };
  // arms on the upper two thirds, alternating sides
  let side = rng() * Math.PI * 2;
  for (let i = 5; i < nSeg; i += 2) {
    side += 2.1 + rng();
    const start = pts[i];
    const len = P.arm * (1.15 - i / nSeg * 0.6) * rnd(rng, 0.8, 1.15);
    const ad = new THREE.Vector3(Math.cos(side), rnd(rng, -0.05, 0.25), Math.sin(side)).normalize();
    let p = start.clone();
    const r = P.trunkR * 0.35 * (1 - i / nSeg * 0.5);
    for (let k = 0; k < 4; k++) {
      ad.addScaledVector(randomPerp(ad, rng), 0.25).normalize();
      const q = p.clone().addScaledVector(ad, len / 4);
      sk.seg(p, q, r * (1 - k * 0.2), r * (1 - (k + 1) * 0.2), 6);
      p = q;
    }
    pad(p.clone().add(new THREE.Vector3(0, 0.08, 0)), P.pad * rnd(rng, 0.8, 1.2) * (1.1 - i / nSeg * 0.4), P.pad * 0.35);
  }
  pad(pts[nSeg].clone().add(new THREE.Vector3(0, 0.05, 0)), P.pad * 0.75, P.pad * 0.4);
}

// Tall cryptomeria / cedar beyond the walls: straight trunk, conical layered crown.
function growCedar(sk, cards, rng, base, P) {
  const top = base.clone().add(new THREE.Vector3(rnd(rng, -0.2, 0.2), P.height, rnd(rng, -0.2, 0.2)));
  sk.seg(base, top, P.trunkR, P.trunkR * 0.15, 9);
  const crownStart = P.height * 0.35;
  for (let y = crownStart; y < P.height; y += 0.45) {
    const t = (y - crownStart) / (P.height - crownStart);
    const R = P.radius * (1 - t) ** 0.9 + 0.25;
    const c = base.clone().lerp(top, y / P.height);
    const n = Math.round(R * R * P.density + 6);
    for (let k = 0; k < n; k++) {
      const a = rng() * Math.PI * 2, rr = Math.sqrt(rng()) * R;
      const lp = c.clone().add(new THREE.Vector3(Math.cos(a) * rr, (rng() - 0.6) * 0.5, Math.sin(a) * rr));
      cards.add(lp, P.leafSize, new THREE.Vector3(Math.cos(a), 0.6, Math.sin(a)).normalize(), rng);
    }
  }
}

// ------------------------------------------------------------------ planting
export class Planting {
  constructor(sky) {
    this.sky = sky;
    this.kinds = {};
    const card = new THREE.PlaneGeometry(1, 1);
    this.cardGeo = card;
    const mk = (key, texKind, seed, opts) => {
      const tex = makeLeafCardTexture(texKind, seed);
      this.kinds[key] = { sk: new Skeleton(), cards: new Cards(), mat: makeFoliageMaterial(tex, sky, opts), depth: depthMatFor(tex) };
    };
    mk('maple', 'maple', 11, { trans: 0.9 });
    mk('broad', 'broad', 12, { trans: 0.6 });
    mk('pine', 'pine', 13, { trans: 0.25, rough: 0.6 });
    mk('cedar', 'cedar', 14, { trans: 0.2 });
    mk('azalea', 'azalea', 15, { trans: 0.3, rough: 0.5 });
    this.bark = {
      maple: makeBarkMaterial({ colA: '#5b554c', colB: '#3a3530', plates: 0.1 }),
      pine: makeBarkMaterial({ colA: '#5a4232', colB: '#2b211b', plates: 0.9 }),
      broad: makeBarkMaterial({ colA: '#55504a', colB: '#2f2b27', plates: 0.3 }),
      cedar: makeBarkMaterial({ colA: '#6b4630', colB: '#3a2519', plates: 0.2 }),
    };
    this.fernTex = makeFernTexture();
    this.grassTex = makeGrassTexture();
    this.ferns = []; this.grass = []; this.shrubBodies = [];
  }

  maple(x, y, z, seed, s = 1) {
    const K = this.kinds.maple, rng = mulberry32(seed);
    growDeciduous(K.sk, K.cards, rng, new THREE.Vector3(x, y, z), {
      height: 4.2 * s, trunkR: 0.11 * s, trunkFrac: 0.32, depth: 4, children: 2, spread: [0.5, 0.95],
      bend: 0.12, upward: 0.04, lean: 0.18, leaves: 13, cluster: 0.55 * s, leafSize: 0.36 * s,
    });
  }
  broadTree(x, y, z, seed, s = 1) {
    const K = this.kinds.broad, rng = mulberry32(seed);
    growDeciduous(K.sk, K.cards, rng, new THREE.Vector3(x, y, z), {
      height: 11 * s, trunkR: 0.3 * s, trunkFrac: 0.42, depth: 4, children: 3, spread: [0.45, 0.9],
      bend: 0.1, upward: 0.06, lean: 0.08, leaves: 24, cluster: 1.7 * s, leafSize: 1.05 * s,
      innerLeaves: 0.6, lenF: [0.55, 0.7], rF: 0.55,
    });
  }
  pine(x, y, z, seed, s = 1) {
    const K = this.kinds.pine, rng = mulberry32(seed);
    growPine(K.sk, K.cards, rng, new THREE.Vector3(x, y, z), {
      height: 3.6 * s, trunkR: 0.16 * s, lean: 0.35, arm: 1.3 * s, pad: 0.75 * s, density: 150, leafSize: 0.3 * s,
    });
  }
  cedar(x, y, z, seed, s = 1) {
    const K = this.kinds.cedar, rng = mulberry32(seed);
    growCedar(K.sk, K.cards, rng, new THREE.Vector3(x, y, z), {
      height: 13 * s, trunkR: 0.3 * s, radius: 2.4 * s, density: 9, leafSize: 0.85 * s,
    });
  }
  // clipped azalea mound (o-karikomi)
  azalea(x, y, z, seed, rx = 0.8, ry = 0.55) {
    const K = this.kinds.azalea, rng = mulberry32(seed);
    const n = Math.round(rx * rx * 900);
    for (let k = 0; k < n; k++) {
      const u = rng() * Math.PI * 2, v = Math.acos(1 - rng() * 1.1);
      const nx = Math.sin(v) * Math.cos(u), ny = Math.cos(v), nz = Math.sin(v) * Math.sin(u);
      const lp = new THREE.Vector3(x + nx * rx * (0.97 + rng() * 0.06), y + ny * ry - 0.05, z + nz * rx * 0.9 * (0.97 + rng() * 0.06));
      K.cards.add(lp, 0.24, new THREE.Vector3(nx, ny + 0.3, nz).normalize(), rng, { upBias: 0.45 });
    }
    this.shrubBodies.push([x, y, z, rx, ry]);
  }
  fern(x, y, z, seed, s = 1) { this.ferns.push([x, y, z, seed, s]); }
  grassClump(x, y, z, seed, s = 1) { this.grass.push([x, y, z, seed, s]); }

  build(scene) {
    const group = new THREE.Group();
    for (const [key, K] of Object.entries(this.kinds)) {
      const g = K.sk.geometry();
      if (g) {
        const m = new THREE.Mesh(g, this.bark[key] ?? this.bark.broad);
        m.castShadow = true; m.receiveShadow = true;
        group.add(m);
      }
      const im = K.cards.mesh(this.cardGeo, K.mat, K.depth);
      if (im) group.add(im);
    }
    // shrub bodies: dark, leafy interior so gaps between cards read as depth
    if (this.shrubBodies.length) {
      const bodyMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#1c2e10'), roughness: 1 });
      const sph = new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.62);
      for (const [x, y, z, rx, ry] of this.shrubBodies) {
        const m = new THREE.Mesh(sph, bodyMat);
        m.scale.set(rx * 0.93, ry * 0.93, rx * 0.84);
        m.position.set(x, y - 0.06, z);
        m.castShadow = true; m.receiveShadow = true;
        group.add(m);
      }
    }
    // ferns: arching fronds in rosettes
    if (this.ferns.length) {
      const fg = new THREE.PlaneGeometry(0.42, 0.75, 1, 8);
      fg.translate(0, 0.375, 0);
      const p = fg.attributes.position;
      for (let i = 0; i < p.count; i++) { const t = p.getY(i) / 0.75; p.setZ(i, t * t * 0.38); p.setY(i, p.getY(i) * (1 - t * 0.25)); }
      fg.computeVertexNormals();
      const per = 9;
      const cards = new Cards();
      const ms = [];
      for (const [x, y, z, seed, s] of this.ferns) {
        const rng = mulberry32(seed);
        for (let k = 0; k < per; k++) {
          const a = k / per * Math.PI * 2 + rng() * 0.5;
          const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.75 - rng() * 0.45, a, 0, 'YXZ'));
          const sc = s * (0.7 + rng() * 0.5);
          ms.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sc, sc, sc)));
          cards.out.push(Math.sin(a) * 0.5, 1, Math.cos(a) * 0.5);
          const c = 0.85 + rng() * 0.3; cards.col.push(c, c, c);
        }
      }
      cards.m = ms;
      const fm = makeFoliageMaterial(this.fernTex, this.sky, { trans: 0.5 });
      group.add(cards.mesh(fg, fm, depthMatFor(this.fernTex)));
    }
    if (this.grass.length) {
      const gg = new THREE.PlaneGeometry(0.4, 0.32, 1, 3);
      gg.translate(0, 0.16, 0);
      const cards = new Cards();
      for (const [x, y, z, seed, s] of this.grass) {
        const rng = mulberry32(seed);
        for (let k = 0; k < 3; k++) {
          const a = k / 3 * Math.PI + rng() * 0.3;
          const sc = s * (0.8 + rng() * 0.4);
          cards.m.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y - 0.02, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, a, 0)), new THREE.Vector3(sc, sc, sc)));
          cards.out.push(0, 1, 0);
          cards.col.push(1, 1, 1);
        }
      }
      const gm = makeFoliageMaterial(this.grassTex, this.sky, { trans: 0.4 });
      group.add(cards.mesh(gg, gm, depthMatFor(this.grassTex)));
    }
    scene.add(group);
    return group;
  }
}
