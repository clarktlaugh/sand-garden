import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, createNoise3D, fbm3 } from './noise.js';
import { NOISE_GLSL } from './noise.glsl.js';

const c = (hex) => new THREE.Color(hex); // sRGB hex -> linear working colour

// Shape + surface recipes. size = longest horizontal dimension (m).
export const STONE_TYPES = {
  granite: {
    label: 'Granite boulder', size: [0.65, 1.0],
    shape: { sx: [0.85, 1.0], sy: [0.5, 0.72], sz: [0.6, 0.85], amp: 0.2, planes: [3, 6], depth: [0.62, 0.85], detail: 56, sink: 0.12 },
    mat: { colA: '#8d8a84', colB: '#6d6a66', speckDark: '#1d1c1c', speckLight: '#d8d4cc', speckAmt: 0.9, speckFreq: 260, mottle: 2.2,
           vein: 0.15, veinCol: '#c9c4ba', lichen: 0.35, moss: 0.0, rough: 0.82, bump: 1.0 },
  },
  tall: {
    label: 'Standing stone', size: [0.45, 0.65],
    shape: { sx: [0.85, 1.0], sy: [1.35, 1.9], sz: [0.55, 0.8], amp: 0.16, planes: [4, 7], depth: [0.6, 0.82], detail: 56, sink: 0.1 },
    mat: { colA: '#5f5d5a', colB: '#3f3e3d', speckDark: '#151515', speckLight: '#9c978f', speckAmt: 0.45, speckFreq: 320, mottle: 1.6,
           vein: 0.35, veinCol: '#b7b1a6', lichen: 0.4, moss: 0.0, rough: 0.78, bump: 1.1 },
  },
  flat: {
    label: 'Flat stone', size: [0.7, 1.0],
    shape: { sx: [0.9, 1.0], sy: [0.22, 0.32], sz: [0.6, 0.8], amp: 0.14, planes: [3, 5], depth: [0.7, 0.9], detail: 56, sink: 0.25 },
    mat: { colA: '#7b766e', colB: '#5c5852', speckDark: '#211f1d', speckLight: '#c2bcb0', speckAmt: 0.6, speckFreq: 240, mottle: 2.5,
           vein: 0.1, veinCol: '#cfc8bb', lichen: 0.5, moss: 0.0, rough: 0.85, bump: 0.9 },
  },
  mossy: {
    label: 'Mossy mound', size: [0.7, 1.05],
    shape: { sx: [0.9, 1.0], sy: [0.45, 0.6], sz: [0.7, 0.9], amp: 0.24, planes: [1, 3], depth: [0.75, 0.9], detail: 56, sink: 0.15 },
    mat: { colA: '#6e6a62', colB: '#4f4c47', speckDark: '#1a1a18', speckLight: '#a8a398', speckAmt: 0.5, speckFreq: 260, mottle: 2.0,
           vein: 0.0, veinCol: '#c0baae', lichen: 0.3, moss: 1.0, rough: 0.88, bump: 1.2 },
  },
  basalt: {
    label: 'Angular basalt', size: [0.55, 0.85],
    shape: { sx: [0.8, 1.0], sy: [0.6, 0.95], sz: [0.55, 0.8], amp: 0.1, planes: [6, 10], depth: [0.55, 0.78], detail: 56, sink: 0.1 },
    mat: { colA: '#3b3d40', colB: '#28292b', speckDark: '#0e0e0f', speckLight: '#6f7274', speckAmt: 0.35, speckFreq: 420, mottle: 1.4,
           vein: 0.25, veinCol: '#a9a59c', lichen: 0.2, moss: 0.0, rough: 0.7, bump: 0.8 },
  },
  river: {
    label: 'River stone', size: [0.3, 0.45],
    shape: { sx: [0.9, 1.0], sy: [0.42, 0.6], sz: [0.6, 0.8], amp: 0.08, planes: [0, 1], depth: [0.85, 0.95], detail: 40, sink: 0.15, smooth: 6 },
    mat: { colA: '#55524e', colB: '#3c3a38', speckDark: '#1b1a19', speckLight: '#8d8a84', speckAmt: 0.25, speckFreq: 300, mottle: 3.0,
           vein: 0.6, veinCol: '#d6d1c6', lichen: 0.0, moss: 0.0, rough: 0.55, bump: 0.35 },
  },
};

const rr = (rng, [a, b]) => a + (b - a) * rng();

// ------------------------------------------------------------------
// Geometry: noisy ellipsoid -> fracture planes -> weathering smooth ->
// flat seat -> per-vertex cavity (concavity) for grime/AO.
// ------------------------------------------------------------------
export function makeStoneGeometry(typeKey, seed, detailOverride) {
  const T = STONE_TYPES[typeKey].shape;
  const rng = mulberry32(seed * 9973 + 17);
  const noise = createNoise3D(rng);
  const sx = rr(rng, T.sx), sy = rr(rng, T.sy), sz = rr(rng, T.sz);

  let geo = new THREE.IcosahedronGeometry(1, detailOverride ?? T.detail);
  geo.deleteAttribute('normal');
  geo.deleteAttribute('uv');
  geo = mergeVertices(geo);
  const pos = geo.attributes.position;
  const n = pos.count;

  // fracture planes, mostly sub-vertical faces plus an occasional top cut
  const planes = [];
  const np = Math.round(rr(rng, T.planes));
  for (let i = 0; i < np; i++) {
    const th = rng() * Math.PI * 2;
    const el = (rng() < 0.25 ? 0.6 + rng() * 0.8 : (rng() - 0.35) * 0.9);
    const nrm = new THREE.Vector3(Math.cos(th) * Math.cos(el), Math.sin(el), Math.sin(th) * Math.cos(el)).normalize();
    const ext = Math.hypot(sx * nrm.x, sy * nrm.y, sz * nrm.z);
    planes.push({ n: nrm, d: rr(rng, T.depth) * ext, wav: 0.02 + rng() * 0.03 });
  }

  const v = new THREE.Vector3();
  const off = rng() * 100;
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    const big = fbm3(noise, v.x * 1.1 + off, v.y * 1.1, v.z * 1.1, 3);
    const mid = fbm3(noise, v.x * 3.3, v.y * 3.3 + off, v.z * 3.3, 3);
    let r = 1 + T.amp * big + T.amp * 0.3 * mid;
    v.multiplyScalar(r);
    v.set(v.x * sx, v.y * sy, v.z * sz);
    for (const p of planes) {
      const dd = v.dot(p.n) - p.d - p.wav * noise(v.x * 4 + 3, v.y * 4, v.z * 4);
      if (dd > 0) v.addScaledVector(p.n, -dd * 0.96);
    }
    pos.setXYZ(i, v.x, v.y, v.z);
  }

  // adjacency for smoothing / cavity
  const index = geo.index.array;
  const nbrs = Array.from({ length: n }, () => new Set());
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i], b = index[i + 1], c2 = index[i + 2];
    nbrs[a].add(b); nbrs[a].add(c2); nbrs[b].add(a); nbrs[b].add(c2); nbrs[c2].add(a); nbrs[c2].add(b);
  }
  const nb = nbrs.map((s) => Int32Array.from(s));
  const arr = pos.array;
  const tmp = new Float32Array(arr.length);
  const smoothPass = (lambda) => {
    for (let i = 0; i < n; i++) {
      const L = nb[i]; let ax = 0, ay = 0, az = 0;
      for (let k = 0; k < L.length; k++) { const j = L[k] * 3; ax += arr[j]; ay += arr[j + 1]; az += arr[j + 2]; }
      const inv = 1 / L.length;
      tmp[i * 3] = arr[i * 3] + (ax * inv - arr[i * 3]) * lambda;
      tmp[i * 3 + 1] = arr[i * 3 + 1] + (ay * inv - arr[i * 3 + 1]) * lambda;
      tmp[i * 3 + 2] = arr[i * 3 + 2] + (az * inv - arr[i * 3 + 2]) * lambda;
    }
    arr.set(tmp);
  };
  // weathering: round off the fracture edges a little
  const sm = T.smooth ?? 2;
  for (let k = 0; k < sm; k++) smoothPass(0.5);

  // fine relief after weathering (pits, small chips)
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(pos, i);
    const len = v.length();
    const d = 0.008 * fbm3(noise, v.x * 6 + 11, v.y * 6, v.z * 6, 3) + 0.0025 * noise(v.x * 17, v.y * 17 + 5, v.z * 17);
    v.multiplyScalar(1 + d / len);
    pos.setXYZ(i, v.x, v.y, v.z);
  }

  // flatten seat (buried in the sand anyway) and recentre
  geo.computeBoundingBox();
  let bb = geo.boundingBox;
  const seat = bb.min.y + (bb.max.y - bb.min.y) * 0.18;
  for (let i = 0; i < n; i++) {
    const y = pos.getY(i);
    if (y < seat) pos.setY(i, seat - (seat - y) * 0.12);
  }
  geo.computeBoundingBox();
  bb = geo.boundingBox;
  const cx = (bb.min.x + bb.max.x) / 2, cz = (bb.min.z + bb.max.z) / 2;
  const scale = 1 / Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z);
  for (let i = 0; i < n; i++) {
    pos.setXYZ(i, (pos.getX(i) - cx) * scale, (pos.getY(i) - bb.min.y) * scale, (pos.getZ(i) - cz) * scale);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  // cavity: signed distance of vertex below its neighbourhood average, blurred
  const nrmA = geo.attributes.normal.array;
  let cav = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const L = nb[i]; let ax = 0, ay = 0, az = 0, el = 0;
    for (let k = 0; k < L.length; k++) {
      const j = L[k] * 3; ax += arr[j]; ay += arr[j + 1]; az += arr[j + 2];
      el += Math.hypot(arr[j] - arr[i * 3], arr[j + 1] - arr[i * 3 + 1], arr[j + 2] - arr[i * 3 + 2]);
    }
    const inv = 1 / L.length;
    const dx = ax * inv - arr[i * 3], dy = ay * inv - arr[i * 3 + 1], dz = az * inv - arr[i * 3 + 2];
    cav[i] = (dx * nrmA[i * 3] + dy * nrmA[i * 3 + 1] + dz * nrmA[i * 3 + 2]) / (el * inv + 1e-6);
  }
  for (let it = 0; it < 4; it++) {
    const nc = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const L = nb[i]; let s = cav[i];
      for (let k = 0; k < L.length; k++) s += cav[L[k]];
      nc[i] = s / (L.length + 1);
    }
    cav = nc;
  }
  for (let i = 0; i < n; i++) cav[i] = Math.min(1, Math.max(0, cav[i] * 5.0));
  geo.setAttribute('aCav', new THREE.BufferAttribute(cav, 1));

  // footprint ellipse (near the base)
  const h = bb.max.y - bb.min.y;
  let rx = 0, rz = 0;
  for (let i = 0; i < n; i++) {
    if (pos.getY(i) < h * 0.35) { rx = Math.max(rx, Math.abs(pos.getX(i))); rz = Math.max(rz, Math.abs(pos.getZ(i))); }
  }
  geo.userData = { height: h, footprint: { rx: rx * 0.97, rz: rz * 0.97 } };
  return geo;
}

// ------------------------------------------------------------------
// Material: solid procedural rock texture evaluated in object space
// ------------------------------------------------------------------
export function makeStoneMaterial(typeKey, seed, extra = {}) {
  const M = { ...STONE_TYPES[typeKey].mat, ...extra };
  const rng = mulberry32(seed * 31 + 7);
  const mat = new THREE.MeshStandardMaterial({ roughness: M.rough, metalness: 0 });
  const uniforms = {
    uScale: { value: 1 },
    uSeed: { value: new THREE.Vector3(rng() * 50, rng() * 50, rng() * 50) },
    uColA: { value: c(M.colA) }, uColB: { value: c(M.colB) },
    uSpeckDark: { value: c(M.speckDark) }, uSpeckLight: { value: c(M.speckLight) },
    uSpeckAmt: { value: M.speckAmt }, uSpeckFreq: { value: M.speckFreq }, uMottle: { value: M.mottle },
    uVein: { value: M.vein }, uVeinCol: { value: c(M.veinCol) },
    uLichen: { value: M.lichen * (0.6 + rng() * 0.6) }, uMoss: { value: M.moss },
    uRough: { value: M.rough }, uBump: { value: M.bump },
    uGroundY: { value: 0.0 },
  };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uScale; attribute float aCav;
        varying vec3 vObjP; varying vec3 vWN; varying vec3 vWP; varying float vCav;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vObjP = position * uScale;
        vCav = aCav;
        vec4 wp4 = vec4(position, 1.0);
        vec3 wn = normal;
        #ifdef USE_INSTANCING
          wp4 = instanceMatrix * wp4;
          wn = mat3(instanceMatrix) * wn;
          vObjP += instanceMatrix[3].xyz * 3.7;
        #endif
        vWP = (modelMatrix * wp4).xyz;
        vWN = normalize(mat3(modelMatrix) * wn);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uSeed; uniform vec3 uColA; uniform vec3 uColB; uniform vec3 uSpeckDark; uniform vec3 uSpeckLight;
        uniform float uSpeckAmt; uniform float uSpeckFreq; uniform float uMottle; uniform float uVein; uniform vec3 uVeinCol;
        uniform float uLichen; uniform float uMoss; uniform float uRough; uniform float uBump; uniform float uGroundY;
        varying vec3 vObjP; varying vec3 vWN; varying vec3 vWP; varying float vCav;
        float gBumpH; float gRoughS; float gAOS;
        ${NOISE_GLSL}
        vec3 perturbNormalPhys(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDir) {
          vec3 vSigmaX = dFdx(surf_pos);
          vec3 vSigmaY = dFdy(surf_pos);
          vec3 R1 = cross(vSigmaY, surf_norm);
          vec3 R2 = cross(surf_norm, vSigmaX);
          float fDet = dot(vSigmaX, R1) * faceDir;
          vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
          return normalize(abs(fDet) * surf_norm - vGrad);
        }`)
      .replace('#include <map_fragment>', `
        vec3 p = vObjP + uSeed;
        float fp = length(fwidth(p));
        float up = clamp(normalize(vWN).y, -1.0, 1.0);

        float m1 = fbm3(p * uMottle);
        float m2 = fbm3(p * uMottle * 4.3 + 3.1);
        vec3 col = mix(uColA, uColB, smoothstep(0.3, 0.72, m1));
        col *= 0.82 + 0.36 * m2;

        // mineral crystals (fade to their average colour when sub-pixel)
        float cv = 1.0 - smoothstep(0.35 / uSpeckFreq, 1.8 / uSpeckFreq, fp);
        float c1 = vnoise3(p * uSpeckFreq);
        float c2 = vnoise3(p * uSpeckFreq * 1.37 + 7.7);
        float c3 = vnoise3(p * uSpeckFreq * 0.6 + 2.3);
        float dk = smoothstep(0.66, 0.71, c1);
        float lt = smoothstep(0.64, 0.70, c2);
        vec3 crys = mix(col, uSpeckDark, dk * uSpeckAmt);
        crys = mix(crys, uSpeckLight, lt * uSpeckAmt * (0.6 + 0.4 * c3));
        vec3 crysAvg = mix(mix(col, uSpeckDark, 0.13 * uSpeckAmt), uSpeckLight, 0.12 * uSpeckAmt);
        col = mix(crysAvg, crys, cv);

        // quartz veins
        float vn = fbm3lo(p * 1.7 + vec3(4.0, 1.0, 9.0));
        float vw = 0.006 + 0.01 * vnoise3(p * 6.0);
        float vein = (1.0 - smoothstep(vw * 0.5, vw, abs(vn - 0.5))) * uVein;
        col = mix(col, uVeinCol * (0.85 + 0.3 * vnoise3(p * 50.0)), vein);

        // weathering: cavities collect grime, exposed tops bleach slightly
        float cav = clamp(vCav, 0.0, 1.0);
        float grime = fbm3lo(p * 9.0);
        col *= mix(1.0, 0.55 + 0.25 * grime, cav);
        col *= 1.0 + 0.1 * smoothstep(0.3, 1.0, up);
        // streaks from rain runoff on steep faces
        float streak = vnoise3(vec3(p.x * 18.0, p.y * 1.5, p.z * 18.0));
        col *= 1.0 - 0.18 * smoothstep(0.55, 0.85, streak) * (1.0 - abs(up));

        // lichen colonies: crusty pale grey-green rosettes, mostly on upper faces
        float ln = fbm3(p * 5.0 + 11.0) + 0.25 * up;
        float lich = smoothstep(0.66, 0.74, ln) * uLichen;
        float lichSpot = smoothstep(0.7, 0.76, vnoise3(p * 45.0)) * smoothstep(0.5, 0.6, ln) * uLichen;
        vec3 lichCol = mix(vec3(0.36, 0.37, 0.31), vec3(0.50, 0.50, 0.44), vnoise3(p * 23.0));
        float lichAll = max(lich, lichSpot * 0.6) * (0.55 + 0.45 * fbm3lo(p * 30.0));
        col = mix(col, lichCol * (0.75 + 0.4 * vnoise3(p * 140.0)), lichAll);
        // rare orange xanthoria
        float orange = smoothstep(0.78, 0.82, fbm3lo(p * 7.0 + 31.0)) * uLichen * step(0.2, up);
        col = mix(col, vec3(0.55, 0.25, 0.05), orange * 0.8);

        // moss cushions
        float mn = fbm3(p * 2.6 + 5.0);
        float clump = fbm3lo(p * 22.0);
        float moss = smoothstep(0.5, 0.62, up * 0.6 + mn * 0.7 - 0.2 + (clump - 0.5) * 0.25) * uMoss;
        float mfine = vnoise3(p * 260.0) * 0.6 + vnoise3(p * 90.0) * 0.4;
        vec3 mossCol = mix(vec3(0.028, 0.045, 0.01), vec3(0.11, 0.15, 0.03), fbm3lo(p * 9.0));
        mossCol = mix(mossCol, vec3(0.16, 0.15, 0.06), smoothstep(0.6, 0.8, fbm3lo(p * 4.0 + 9.0)) * 0.6); // dried, brownish
        mossCol *= 0.55 + 0.9 * mfine * clump;
        col = mix(col, mossCol, moss);

        // damp, dusty band where the stone meets the gravel
        float gy = vWP.y - uGroundY;
        col *= mix(0.62, 1.0, smoothstep(0.0, 0.09, gy));
        col = mix(col, vec3(0.32, 0.30, 0.27), (1.0 - smoothstep(0.0, 0.05, gy)) * 0.35);

        diffuseColor.rgb = col;

        gBumpH = uBump * (0.004 * fbm3(p * 6.0) + 0.0012 * fbm3lo(p * 38.0)
               + 0.00025 * cv * (dk - lt) + 0.0004 * cv * vnoise3(p * uSpeckFreq * 2.0))
               + 0.0007 * lichAll + moss * (0.006 * clump + 0.0015 * mfine) - vein * 0.0004;
        gRoughS = clamp(uRough + 0.12 * lichAll + 0.15 * moss - 0.08 * vein + 0.06 * cav, 0.0, 1.0);
        gAOS = 1.0 - 0.65 * cav;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = gRoughS;`)
      .replace('#include <normal_fragment_maps>', `
        normal = perturbNormalPhys(-vViewPosition, normal, vec2(dFdx(gBumpH), dFdy(gBumpH)), faceDirection);`)
      .replace('#include <aomap_fragment>', `
        reflectedLight.indirectDiffuse *= gAOS;
        reflectedLight.indirectSpecular *= gAOS;`);
  };
  mat.customProgramCacheKey = () => 'stone-v1';
  return mat;
}

let seedCounter = 1000;
export function createStone(typeKey, { seed = seedCounter++, size } = {}) {
  const T = STONE_TYPES[typeKey];
  const rng = mulberry32(seed * 13 + 3);
  const geo = makeStoneGeometry(typeKey, seed);
  const mat = makeStoneMaterial(typeKey, seed);
  const s = size ?? rr(rng, T.size);
  mat.userData.uniforms.uScale.value = s;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.scale.setScalar(s);
  const sink = geo.userData.height * s * T.shape.sink;
  mesh.position.y = -sink;
  mesh.rotation.y = rng() * Math.PI * 2;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return { mesh, type: typeKey, seed, footprint: geo.userData.footprint, size: s };
}
