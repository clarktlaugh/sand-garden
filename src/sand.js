import * as THREE from 'three';
import { NOISE_GLSL } from './noise.glsl.js';

// Max stones the pattern generator knows about.
export const MAX_STONES = 24;

// Shared groove profile: a periodic cross-section with sharp V-ish grooves
// (where the tines dig) and rounded crests (where displaced grit piles up).
// Mean height is ~0 so raked and un-raked sand blend without steps.
const PROFILE_GLSL = /* glsl */ `
uniform float uSpacing;
uniform float uDepth;
float groove(float u) {
  float t = abs(fract(u / uSpacing + 0.5) - 0.5) * 2.0; // 0 at tine, 1 midway
  return uDepth * (0.7143 - 2.0 * pow(1.0 - t, 1.8));
}
// fine streaks dragged along the stroke by individual grains
float streaks(float u, float v) {
  return (vnoise2(vec2(u * 260.0, v * 3.0)) - 0.5) * 0.5 + (vnoise2(vec2(u * 700.0, v * 9.0)) - 0.5) * 0.25;
}
`;

export class Sand {
  constructor(renderer, { width, depth, texPerMeter = 256, segments = [960, 600] }) {
    this.renderer = renderer;
    this.width = width;
    this.depth = depth;
    this.resX = Math.round(width * texPerMeter);
    this.resY = Math.round(depth * texPerMeter);
    this.texW = width / this.resX;
    this.spacing = 0.065;
    this.grooveDepth = 0.011;

    const rtOpts = {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false, generateMipmaps: false,
    };
    this.heightRT = new THREE.WebGLRenderTarget(this.resX, this.resY, rtOpts);
    this.maskRT = new THREE.WebGLRenderTarget(Math.round(this.resX / 4), Math.round(this.resY / 4), {
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false,
    });
    this.dummyCam = new THREE.Camera();
    const half = new THREE.Vector2(width / 2, depth / 2);
    const bed = new THREE.Vector2(width, depth);

    // ---------- stone footprint mask (top-down silhouette of stones) ----------
    this.maskScene = new THREE.Scene();
    this.maskScene.overrideMaterial = new THREE.ShaderMaterial({
      uniforms: { uHalf: { value: half } },
      vertexShader: /* glsl */`
        uniform vec2 uHalf;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          gl_Position = vec4(wp.x / uHalf.x, wp.z / uHalf.y, 0.0, 1.0);
        }`,
      fragmentShader: /* glsl */`void main() { gl_FragColor = vec4(1.0); }`,
      side: THREE.DoubleSide, depthTest: false, depthWrite: false,
    });

    // ---------- stroke stamping (alpha-blended ribbon writes into heightRT) ----------
    this.maxQuads = 8192;
    const sg = new THREE.BufferGeometry();
    this.stampPos = new Float32Array(this.maxQuads * 4 * 3);
    this.stampU = new Float32Array(this.maxQuads * 4);
    this.stampV = new Float32Array(this.maxQuads * 4);
    const idx = new Uint32Array(this.maxQuads * 6);
    for (let q = 0; q < this.maxQuads; q++) {
      const b = q * 4;
      idx.set([b, b + 1, b + 2, b + 1, b + 3, b + 2], q * 6);
    }
    sg.setIndex(new THREE.BufferAttribute(idx, 1));
    sg.setAttribute('position', new THREE.BufferAttribute(this.stampPos, 3).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('aU', new THREE.BufferAttribute(this.stampU, 1).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('aV', new THREE.BufferAttribute(this.stampV, 1).setUsage(THREE.DynamicDrawUsage));
    sg.setDrawRange(0, 0);
    this.stampGeo = sg;
    this.quadCount = 0;

    this.stampMat = new THREE.ShaderMaterial({
      uniforms: {
        uHalf: { value: half }, uBed: { value: bed }, uMask: { value: this.maskRT.texture },
        uSpacing: { value: this.spacing }, uDepth: { value: this.grooveDepth },
        uTines: { value: 7 }, uMode: { value: 0 },
      },
      vertexShader: /* glsl */`
        uniform vec2 uHalf;
        attribute float aU; attribute float aV;
        varying float vU; varying float vV; varying vec2 vXZ;
        void main() {
          vU = aU; vV = aV; vXZ = position.xy;
          gl_Position = vec4(position.x / uHalf.x, position.y / uHalf.y, 0.0, 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform vec2 uBed; uniform sampler2D uMask; uniform float uTines; uniform float uMode;
        varying float vU; varying float vV; varying vec2 vXZ;
        ${NOISE_GLSL}
        ${PROFILE_GLSL}
        void main() {
          float W = uTines * uSpacing * 0.5;
          // the hand wobbles a little: tines wander a few millimetres
          float u = vU + (vnoise2(vXZ * 2.3) - 0.5) * 0.006;
          float au = abs(vU);
          float h;
          if (uMode < 0.5) {
            h = groove(u + (uTines - 1.0) * uSpacing * 0.5) + uDepth * 0.12 * streaks(u, vV);
            // grit pushed sideways piles into a soft berm at the outer edges
            float e = (au - W) / (uSpacing * 0.35);
            h = mix(h, uDepth * 0.714, smoothstep(W - uSpacing * 0.5, W, au));
            h += uDepth * 0.45 * exp(-e * e);
          } else {
            // flat back of the rake: smooth, with faint drag marks
            h = uDepth * 0.06 * streaks(u, vV) + (vnoise2(vXZ * 90.0) - 0.5) * uDepth * 0.04;
            float e = (au - W) / (uSpacing * 0.4);
            h += uDepth * 0.35 * exp(-e * e);
          }
          float a = 1.0 - smoothstep(W - uSpacing * 0.1, W + uSpacing * 0.55, au);
          float m = texture2D(uMask, vXZ / uBed + 0.5).r;
          a *= 1.0 - smoothstep(0.05, 0.6, m);
          gl_FragColor = vec4(h, 0.0, 0.0, a);
        }`,
      transparent: true, blending: THREE.NormalBlending,
      depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    });
    this.stampMesh = new THREE.Mesh(sg, this.stampMat);
    this.stampMesh.frustumCulled = false;
    this.stampScene = new THREE.Scene();
    this.stampScene.add(this.stampMesh);

    // ---------- full-bed pattern generator (straight lines + rings round stones) ----------
    const stoneData = [];
    for (let i = 0; i < MAX_STONES; i++) stoneData.push(new THREE.Vector4(0, 0, 0, 0));
    this.patternMat = new THREE.ShaderMaterial({
      uniforms: {
        uHalf: { value: half }, uSpacing: { value: this.spacing }, uDepth: { value: this.grooveDepth },
        uStones: { value: stoneData }, uStoneRot: { value: new Array(MAX_STONES).fill(0) },
        uStoneCount: { value: 0 }, uRings: { value: 4 }, uMode: { value: 0 },
      },
      vertexShader: /* glsl */`
        uniform vec2 uHalf; varying vec2 vXZ;
        void main() { vXZ = position.xy * uHalf; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */`
        #define MAX_STONES ${MAX_STONES}
        uniform vec4 uStones[MAX_STONES]; uniform float uStoneRot[MAX_STONES];
        uniform int uStoneCount; uniform float uRings; uniform float uMode;
        varying vec2 vXZ;
        ${NOISE_GLSL}
        ${PROFILE_GLSL}
        void main() {
          if (uMode > 0.5) { // smooth / freshly levelled
            float h = (vnoise2(vXZ * 90.0) - 0.5) * uDepth * 0.05 + (fbm2(vXZ * 1.5) - 0.5) * uDepth * 0.25;
            gl_FragColor = vec4(h, 0.0, 0.0, 1.0); return;
          }
          float dmin = 1e5;
          for (int i = 0; i < MAX_STONES; i++) {
            if (i >= uStoneCount) break;
            vec4 s = uStones[i];
            vec2 d = vXZ - s.xy;
            float c = cos(uStoneRot[i]), sn = sin(uStoneRot[i]);
            vec2 l = vec2(c * d.x - sn * d.y, sn * d.x + c * d.y);
            float k = length(l / s.zw);
            float r = length(l);
            float dist = r - r / max(k, 1e-4);   // offset distance along ray from centre
            dmin = min(dmin, dist);
          }
          float wob = (vnoise2(vXZ * 2.1) - 0.5) * 0.008;
          float band = uRings * uSpacing;
          float h;
          float u;
          if (dmin < band) {
            u = dmin - uSpacing * 0.5 + wob;
            h = groove(u) + uDepth * 0.12 * streaks(u, atan(vXZ.y, vXZ.x) * 3.0);
            // tidy flat skirt right against the stone
            h = mix(uDepth * 0.2, h, smoothstep(0.0, uSpacing * 0.35, dmin));
          } else {
            u = vXZ.y + wob;
            h = groove(u) + uDepth * 0.12 * streaks(u, vXZ.x);
          }
          gl_FragColor = vec4(h, 0.0, 0.0, 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.patternScene = new THREE.Scene();
    const pm = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.patternMat);
    pm.frustumCulled = false;
    this.patternScene.add(pm);

    this.mesh = this._buildMesh(segments);
  }

  // ---------------- visual sand surface ----------------
  _buildMesh([sx, sz]) {
    const geo = new THREE.PlaneGeometry(this.width, this.depth, sx, sz);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
    const uniforms = {
      uHeight: { value: this.heightRT.texture },
      uMask: { value: this.maskRT.texture },
      uBed: { value: new THREE.Vector2(this.width, this.depth) },
      uTexel: { value: new THREE.Vector2(1 / this.resX, 1 / this.resY) },
      uTexW: { value: this.texW },
      uSunDir: { value: new THREE.Vector3(0.5, 0.5, 0.5) },
      uDepthRef: { value: this.grooveDepth },
    };
    this.uniforms = uniforms;
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          uniform sampler2D uHeight; uniform vec2 uBed;
          varying vec2 vHUv; varying vec3 vWPos;`)
        .replace('#include <begin_vertex>', `
          vec3 transformed = vec3(position);
          vHUv = position.xz / uBed + 0.5;
          transformed.y += texture2D(uHeight, vHUv).r;
          vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`);

      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform sampler2D uHeight; uniform sampler2D uMask;
          uniform vec2 uBed; uniform vec2 uTexel; uniform float uTexW; uniform vec3 uSunDir; uniform float uDepthRef;
          varying vec2 vHUv; varying vec3 vWPos;
          float gHf; float gAO; float gRough; vec3 gNw;
          ${NOISE_GLSL}
          float H(vec2 uv) { return texture2D(uHeight, uv).r; }
          // granite grit colours (linear)
          vec3 grainColor(float id, float id2) {
            vec3 c;
            if (id < 0.55) c = vec3(0.70, 0.665, 0.60);       // white feldspar
            else if (id < 0.80) c = vec3(0.50, 0.475, 0.43);  // grey quartz
            else if (id < 0.86) c = vec3(0.13, 0.12, 0.11);   // biotite / hornblende
            else if (id < 0.94) c = vec3(0.66, 0.54, 0.44);   // pinkish feldspar
            else c = vec3(0.80, 0.78, 0.74);                  // bright quartz
            return c * (0.85 + 0.3 * id2);
          }
          const vec3 SAND_AVG = vec3(0.585, 0.555, 0.505);
          // Heightfield self-shadowing: march toward the sun across the groove profile.
          float hfShadow(vec2 xz0, float h0) {
            vec3 L = normalize(uSunDir);
            float lh = length(L.xz);
            if (lh < 1e-3) return 1.0;
            vec2 d = L.xz / lh; float tanE = L.y / lh;
            float t = uTexW * 1.2; float sh = 1.0;
            for (int i = 0; i < 28; i++) {
              float rayH = h0 + 0.0003 + t * tanE;
              if (rayH > 0.035) break;
              float hs = H((xz0 + d * t) / uBed + 0.5);
              sh = min(sh, clamp((rayH - hs) / (0.012 * t + 0.0004), 0.0, 1.0));
              t += uTexW * (1.0 + float(i) * 0.22);
            }
            return sh;
          }`)
        .replace('#include <map_fragment>', `
          vec2 xz = vWPos.xz;
          vec2 huv = vHUv;
          float h0 = H(huv);
          float hx1 = H(huv + vec2(uTexel.x, 0.0)), hx0 = H(huv - vec2(uTexel.x, 0.0));
          float hz1 = H(huv + vec2(0.0, uTexel.y)), hz0 = H(huv - vec2(0.0, uTexel.y));
          vec3 nM = normalize(vec3((hx0 - hx1) / (2.0 * uTexW), 1.0, (hz0 - hz1) / (2.0 * uTexW)));
          float rr = 4.0;
          float hAvg = 0.25 * (H(huv + vec2(rr * uTexel.x, 0.0)) + H(huv - vec2(rr * uTexel.x, 0.0)) +
                               H(huv + vec2(0.0, rr * uTexel.y)) + H(huv - vec2(0.0, rr * uTexel.y)));
          float cav = clamp((hAvg - h0) / (uDepthRef * 1.1), 0.0, 1.0);
          float crest = clamp((h0 - hAvg) / (uDepthRef * 1.1), 0.0, 1.0);

          // pixel footprint for LOD of grain detail
          float fp = max(length(dFdx(xz)), length(dFdy(xz)));
          const float GS = 190.0;           // coarse grit cells per metre (~5mm)
          float f1, edge, id; vec2 toC;
          voronoi2(xz * GS, f1, edge, toC, id);
          float vis = 1.0 - smoothstep(0.5 / GS, 2.2 / GS, fp);
          float f1b, edgeb, idb; vec2 toCb;
          voronoi2(xz * GS * 2.4 + vec2(13.1, 7.7), f1b, edgeb, toCb, idb);
          float visb = 1.0 - smoothstep(0.5 / (GS * 2.4), 2.2 / (GS * 2.4), fp);

          float id2 = fract(id * 47.31);
          vec3 gc = grainColor(id, id2);
          vec3 gcb = grainColor(idb, fract(idb * 31.7));
          vec3 alb = mix(SAND_AVG, gcb, visb * 0.75);
          alb *= mix(1.0, mix(0.72, 1.0, smoothstep(0.0, 0.2, edgeb)), visb);
          // coarse grains (irregular, only ~half the cells) sit on the finer matrix
          float big = step(0.45, fract(id * 13.7));
          float rough = (vnoise2(xz * GS * 3.0) - 0.5) * 0.25;
          float grainMask = smoothstep(0.6, 0.45, f1 + rough) * big;
          alb = mix(alb, gc, vis * grainMask);
          float crev = smoothstep(0.0, 0.18, edge);
          alb *= mix(1.0, mix(0.8, 1.0, crev), vis * big);
          alb *= mix(1.0, 0.8, vis * (1.0 - grainMask) * smoothstep(0.45, 0.65, f1) * big);
          // larger-scale mottling and slight dust in grooves, cleaner crests
          float mott = fbm2(xz * 3.0) * 0.6 + vnoise2(xz * 23.0) * 0.4;
          alb *= 0.9 + 0.2 * mott;
          alb *= mix(1.0, 0.9, cav) * (1.0 + 0.05 * crest);

          // stone proximity: contact shadowing / settled dust
          float occN = 0.0, occF = 0.0;
          for (int i = 0; i < 8; i++) {
            float a = float(i) * 0.7853982 + 0.3927;
            vec2 dir = vec2(cos(a), sin(a));
            occN += texture2D(uMask, (xz + dir * 0.03) / uBed + 0.5).r;
            occF += texture2D(uMask, (xz + dir * 0.12) / uBed + 0.5).r;
          }
          occN /= 8.0; occF /= 8.0;
          float occ = clamp(occN * 0.65 + occF * 0.45, 0.0, 1.0);
          alb *= 1.0 - 0.22 * occN;

          diffuseColor.rgb = alb;

          // normal: macro groove relief + domed grit grains
          vec2 gTilt = -toC * 1.5 * vis * grainMask - toCb * 0.9 * visb * (1.0 - grainMask);
          float glint = step(0.955, fract(id * 91.7)) * vis * grainMask;
          vec2 gr = hash22(vec2(id * 113.0, id2 * 71.0)) - 0.5;
          gTilt += gr * 0.9 * glint;
          gNw = normalize(nM + vec3(gTilt.x, 0.0, gTilt.y));
          gRough = mix(0.92, 0.22, glint);
          gHf = hfShadow(xz, h0);
          gAO = (1.0 - 0.75 * occ) * mix(1.0, 0.6, cav);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = gRough;`)
        .replace('#include <normal_fragment_maps>', `
          normal = normalize((viewMatrix * vec4(gNw, 0.0)).xyz);`)
        .replace('#include <lights_fragment_begin>',
          THREE.ShaderChunk.lights_fragment_begin.replace(
            'getDirectionalLightInfo( directionalLight, directLight );',
            'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= gHf;'))
        .replace('#include <aomap_fragment>', `
          reflectedLight.indirectDiffuse *= gAO;
          reflectedLight.indirectSpecular *= gAO;`);
    };
    mat.customProgramCacheKey = () => 'sand-v1';
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.frustumCulled = false;
    return mesh;
  }

  setSunDir(v) { this.uniforms.uSunDir.value.copy(v).normalize(); }

  setRake({ tines, mode }) {
    if (tines !== undefined) this.stampMat.uniforms.uTines.value = tines;
    if (mode !== undefined) this.stampMat.uniforms.uMode.value = mode;
  }

  _withTarget(rt, fn) {
    const r = this.renderer;
    const prevRT = r.getRenderTarget();
    const prevAuto = r.autoClear;
    const prevShadow = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(rt);
    fn(r);
    r.setRenderTarget(prevRT);
    r.autoClear = prevAuto;
    r.shadowMap.autoUpdate = prevShadow;
  }

  // Stone silhouettes -> mask texture
  renderMask(stones) {
    const scene = this.maskScene;
    scene.clear();
    for (const s of stones) {
      s.mesh.updateMatrixWorld(true);
      const proxy = new THREE.Mesh(s.mesh.geometry);
      proxy.matrixAutoUpdate = false;
      proxy.matrix.copy(s.mesh.matrixWorld);
      proxy.frustumCulled = false;
      scene.add(proxy);
    }
    this._withTarget(this.maskRT, (r) => {
      r.setClearColor(0x000000, 1);
      r.clear(true, false, false);
      r.autoClear = false;
      r.render(scene, this.dummyCam);
    });
  }

  // Rake the whole bed: straight lines with concentric rings around stones.
  rakePattern(stones, { mode = 0, rings = 4 } = {}) {
    const u = this.patternMat.uniforms;
    u.uMode.value = mode;
    u.uRings.value = rings;
    u.uSpacing.value = this.spacing;
    u.uDepth.value = this.grooveDepth;
    const n = Math.min(stones.length, MAX_STONES);
    u.uStoneCount.value = n;
    for (let i = 0; i < n; i++) {
      const s = stones[i];
      const fp = s.footprint;
      u.uStones.value[i].set(s.mesh.position.x, s.mesh.position.z, fp.rx * s.mesh.scale.x, fp.rz * s.mesh.scale.z);
      // local = R^-1 * world  -> pass the stone's yaw
      u.uStoneRot.value[i] = s.mesh.rotation.y;
    }
    this._withTarget(this.heightRT, (r) => {
      r.autoClear = false;
      r.render(this.patternScene, this.dummyCam);
    });
  }

  // Queue a swept quad between two rake poses. a/b: {x, z, px, pz (unit lateral), v (distance along)}
  addQuad(a, b, halfExtent) {
    if (this.quadCount >= this.maxQuads) this.flush();
    const q = this.quadCount++;
    const P = this.stampPos, U = this.stampU, V = this.stampV;
    const o = q * 12, k = q * 4;
    P[o + 0] = a.x + a.px * halfExtent; P[o + 1] = a.z + a.pz * halfExtent; P[o + 2] = 0;
    P[o + 3] = a.x - a.px * halfExtent; P[o + 4] = a.z - a.pz * halfExtent; P[o + 5] = 0;
    P[o + 6] = b.x + b.px * halfExtent; P[o + 7] = b.z + b.pz * halfExtent; P[o + 8] = 0;
    P[o + 9] = b.x - b.px * halfExtent; P[o + 10] = b.z - b.pz * halfExtent; P[o + 11] = 0;
    U[k] = halfExtent; U[k + 1] = -halfExtent; U[k + 2] = halfExtent; U[k + 3] = -halfExtent;
    V[k] = a.v; V[k + 1] = a.v; V[k + 2] = b.v; V[k + 3] = b.v;
  }

  flush() {
    if (this.quadCount === 0) return;
    const g = this.stampGeo;
    g.attributes.position.needsUpdate = true;
    g.attributes.aU.needsUpdate = true;
    g.attributes.aV.needsUpdate = true;
    g.setDrawRange(0, this.quadCount * 6);
    this.stampMat.uniforms.uSpacing.value = this.spacing;
    this.stampMat.uniforms.uDepth.value = this.grooveDepth;
    this._withTarget(this.heightRT, (r) => {
      r.autoClear = false;
      r.render(this.stampScene, this.dummyCam);
    });
    this.quadCount = 0;
  }
}
