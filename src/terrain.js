// Garden ground: one heightfield for the whole walled enclosure, with the
// stream channel carved through it, gentle planted mounds, and masks for
// the gravel path and the wet banks.
import * as THREE from 'three';
import { NOISE_GLSL } from './noise.glsl.js';

// Enclosure (inner faces of the walls)
export const GARDEN = { x0: -10, x1: 10, z0: -4.4, z1: 15.5, wallH: 3.4, wallT: 0.45 };
export const WATER_LEVEL = -0.28;
const STREAM_BED = -0.52;
const BASE = -0.03;

// ---- stream: runs from the left wall to the right wall in front of the sand garden ----
export function streamZ(x) { return 5.0 + 0.5 * Math.sin(0.45 * x + 0.6) + 0.2 * Math.sin(1.1 * x); }
export function streamDZ(x) { return 0.5 * 0.45 * Math.cos(0.45 * x + 0.6) + 0.2 * 1.1 * Math.cos(1.1 * x); }
export function streamW(x) { return 1.55 + 0.35 * Math.sin(0.7 * x + 1.3); }
export function streamDist(x, z) {
  const zc = streamZ(x), s = streamDZ(x);
  return Math.abs(z - zc) / Math.sqrt(1 + s * s);
}

// ---- meandering path: closed gate (front wall) -> bridge over the stream ----
export const BRIDGE = { x: -1.5, zS: 6.45, zN: 3.5, width: 1.05 };
export const GATE = { x: 3.5, z: GARDEN.z1 };
export const pathCurve = new THREE.CatmullRomCurve3([
  new THREE.Vector3(3.5, 0, 15.6), new THREE.Vector3(3.3, 0, 14.2), new THREE.Vector3(4.3, 0, 12.6),
  new THREE.Vector3(3.2, 0, 10.9), new THREE.Vector3(1.0, 0, 10.2), new THREE.Vector3(-0.5, 0, 9.0),
  new THREE.Vector3(-1.9, 0, 8.0), new THREE.Vector3(-1.5, 0, 6.9), new THREE.Vector3(-1.5, 0, 6.3),
], false, 'catmullrom', 0.5);
const pathPts = pathCurve.getSpacedPoints(400);
export function pathDist(x, z) {
  let d = 1e9;
  for (let i = 0; i < pathPts.length - 1; i++) {
    const a = pathPts[i], b = pathPts[i + 1];
    const abx = b.x - a.x, abz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / (abx * abx + abz * abz)));
    const dx = x - (a.x + abx * t), dz = z - (a.z + abz * t);
    d = Math.min(d, dx * dx + dz * dz);
  }
  return Math.sqrt(d);
}

// planted mounds (tsukiyama) in the front garden
const MOUNDS = [
  [-6.6, 11.6, 2.6, 0.55], [6.6, 12.6, 2.8, 0.5], [-1.7, 13.4, 1.8, 0.3], [8.1, 8.3, 1.7, 0.32],
  [-8.4, 7.6, 1.5, 0.25], [7.8, -1.6, 1.6, 0.25], [-7.9, -1.8, 1.7, 0.3],
];

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function groundHeight(x, z, pd = pathDist(x, z)) {
  let h = BASE;
  for (const [mx, mz, r, mh] of MOUNDS) {
    const d2 = ((x - mx) ** 2 + (z - mz) ** 2) / (r * r);
    h += mh * Math.exp(-d2 * 2.2);
  }
  // paths stay level-ish
  h = BASE + (h - BASE) * smooth(0.5, 1.4, pd);
  // undulation
  h += 0.025 * Math.sin(x * 1.3 + z * 0.7) * Math.sin(z * 1.1 - x * 0.4);
  // flat around the sand garden and its stepping-stone ring
  const bx = Math.max(0, Math.abs(x) - 5.4), bz = Math.max(0, Math.abs(z) - 3.75);
  const inSand = 1 - smooth(0, 0.8, Math.hypot(bx, bz));
  h = h + (BASE - h) * inSand;
  // stream channel
  const w = streamW(x), sd = streamDist(x, z);
  const carve = STREAM_BED + (BASE + 0.04 - STREAM_BED) * smooth(w * 0.12, w * 1.05, sd);
  return Math.min(h, carve);
}

export function makeTerrain() {
  const W = GARDEN.x1 - GARDEN.x0 + 4, D = GARDEN.z1 - GARDEN.z0 + 4;
  const geo = new THREE.PlaneGeometry(W, D, 300, 300);
  geo.rotateX(-Math.PI / 2);
  geo.translate((GARDEN.x0 + GARDEN.x1) / 2, 0, (GARDEN.z0 + GARDEN.z1) / 2);
  const pos = geo.attributes.position;
  const aPath = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const pd = z > 5 ? pathDist(x, z) : 9;
    aPath[i] = pd;
    pos.setY(i, groundHeight(x, z, pd));
  }
  geo.setAttribute('aPath', new THREE.BufferAttribute(aPath, 1));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, makeGroundMaterial());
  mesh.receiveShadow = true;
  return mesh;
}

function makeGroundMaterial() {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWater = { value: WATER_LEVEL };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aPath; varying float vPath; varying vec3 vTP;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vPath = aPath; vTP = (modelMatrix * vec4(position, 1.0)).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uWater; varying float vPath; varying vec3 vTP;
        float gTH; float gTR;
        ${NOISE_GLSL}
        vec3 perturbNormalPhys(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDir) {
          vec3 sx = dFdx(surf_pos); vec3 sy = dFdy(surf_pos);
          vec3 R1 = cross(sy, surf_norm); vec3 R2 = cross(surf_norm, sx);
          float det = dot(sx, R1) * faceDir;
          return normalize(abs(det) * surf_norm - sign(det) * (dHdxy.x * R1 + dHdxy.y * R2));
        }`)
      .replace('#include <map_fragment>', `
        vec2 p = vTP.xz; float y = vTP.y;
        float fp = max(length(dFdx(p)), length(dFdy(p)));
        // moss carpet: several greens, cushions, the odd bare patch of soil
        float m1 = fbm2(p * 0.8), m2 = fbm2(p * 4.0 + 7.0), m3 = vnoise2(p * 60.0);
        vec3 moss = mix(vec3(0.032, 0.055, 0.014), vec3(0.075, 0.105, 0.028), m1);
        moss = mix(moss, vec3(0.085, 0.09, 0.035), smoothstep(0.5, 0.75, m2) * 0.7);
        float cushion = vnoise2(p * 14.0) * 0.6 + vnoise2(p * 37.0) * 0.4;
        moss *= 0.65 + 0.6 * cushion * (1.0 - smoothstep(0.02, 0.06, fp) * 0.5);
        vec3 soil = vec3(0.10, 0.075, 0.05) * (0.8 + 0.4 * m3);
        vec3 col = mix(moss, soil, smoothstep(0.66, 0.8, fbm2(p * 1.6 + 3.0)) * 0.8);
        float h = 0.004 * cushion + 0.0015 * m3;
        // steep banks: moss gives way to damp soil and roots
        vec3 gn = normalize(cross(dFdx(vTP), dFdy(vTP)));
        float steep = smoothstep(0.82, 0.62, abs(gn.y)) * (1.0 - smoothstep(0.0, 0.05, y));
        vec3 bankSoil = mix(vec3(0.07, 0.055, 0.04), vec3(0.12, 0.1, 0.075), vnoise2(p * 18.0)) * (0.8 + 0.4 * m3);
        col = mix(col, bankSoil, steep * smoothstep(0.35, 0.6, vnoise2(p * 3.0) + steep * 0.5));
        float rough = 0.95;
        // gravel path
        float edgeN = (vnoise2(p * 9.0) - 0.5) * 0.12;
        float path = 1.0 - smoothstep(0.42, 0.52, vPath + edgeN);
        float f1, edge, id; vec2 toC;
        voronoi2(p * 70.0, f1, edge, toC, id);
        float gv = 1.0 - smoothstep(0.4 / 70.0, 2.0 / 70.0, fp);
        vec3 grav = mix(vec3(0.36, 0.33, 0.29), vec3(0.52, 0.49, 0.44) * (0.75 + 0.4 * fract(id * 11.0)), gv);
        grav *= mix(1.0, mix(0.6, 1.0, smoothstep(0.0, 0.15, edge)), gv);
        col = mix(col, grav, path);
        h = mix(h, 0.003 * (1.0 - f1 * f1) * gv, path);
        // stream: wet bank, then submerged pebbles and silt
        float wet = 1.0 - smoothstep(uWater + 0.02, uWater + 0.16, y);
        col = mix(col, col * 0.45 + vec3(0.02, 0.018, 0.012), wet);
        float under = 1.0 - smoothstep(uWater - 0.03, uWater + 0.01, y);
        float pf1, pedge, pid; vec2 ptoC;
        voronoi2(p * 16.0, pf1, pedge, ptoC, pid);
        float peb = smoothstep(0.45, 0.3, pf1) * step(0.3, fract(pid * 7.3));
        vec3 bedc = mix(vec3(0.08, 0.07, 0.05), mix(vec3(0.12, 0.115, 0.105), vec3(0.2, 0.19, 0.17), fract(pid * 19.1)), peb);
        bedc = mix(bedc, vec3(0.05, 0.075, 0.02), smoothstep(0.5, 0.75, fbm2(p * 1.1)) * 0.6);
        col = mix(col, bedc, under);
        h = mix(h, peb * 0.008 * (1.0 - pf1 * pf1 * 4.0), under);
        rough = mix(rough, 0.55, wet * (1.0 - under));
        diffuseColor.rgb = col;
        gTH = h; gTR = rough;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = gTR;`)
      .replace('#include <normal_fragment_maps>', `
        normal = perturbNormalPhys(-vViewPosition, normal, vec2(dFdx(gTH), dFdy(gTH)), faceDirection);`);
  };
  mat.customProgramCacheKey = () => 'terrain';
  return mat;
}

// Flat ribbon following the stream, extended through both walls into the culverts.
export function makeStreamGeometry() {
  const xs = [];
  for (let x = GARDEN.x0 - 2.2; x <= GARDEN.x1 + 2.2; x += 0.1) xs.push(x);
  const pos = [], flow = [], idx = [];
  xs.forEach((x, i) => {
    const zc = streamZ(x), s = streamDZ(x);
    const tl = Math.hypot(1, s), tx = 1 / tl, tz = s / tl;
    const half = streamW(x) * 0.62;
    const speed = 0.38 * (1.7 / streamW(x));
    for (const side of [-1, 1]) {
      pos.push(x - tz * half * side, WATER_LEVEL, zc + tx * half * side);
      flow.push(tx * speed, tz * speed);
    }
    if (i > 0) { const a = (i - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 2));
  g.setIndex(idx);
  return g;
}
