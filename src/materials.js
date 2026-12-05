import * as THREE from 'three';
import { NOISE_GLSL } from './noise.glsl.js';

// Weathered hinoki/cypress wood with grain running along local/world X (or along `axis`).
export function makeWoodMaterial({ axis = 'x', tint = '#8a7560', dark = '#4b3c2e', grey = '#8e8880', weather = 0.35, rough = 0.72 } = {}) {
  const mat = new THREE.MeshStandardMaterial({ roughness: rough, metalness: 0 });
  const uniforms = {
    uTint: { value: new THREE.Color(tint) }, uDark: { value: new THREE.Color(dark) },
    uGrey: { value: new THREE.Color(grey) }, uWeather: { value: weather },
  };
  const swz = axis === 'x' ? 'p.xyz' : axis === 'y' ? 'p.yzx' : 'p.zxy';
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWoodP;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 wp = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
          vWoodP = position + instanceMatrix[3].xyz * 7.31;
        #else
          vWoodP = (modelMatrix * wp).xyz;
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uTint; uniform vec3 uDark; uniform vec3 uGrey; uniform float uWeather;
        varying vec3 vWoodP;
        float gWoodH;
        ${NOISE_GLSL}
        vec3 perturbNormalPhys(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDir) {
          vec3 sx = dFdx(surf_pos); vec3 sy = dFdy(surf_pos);
          vec3 R1 = cross(sy, surf_norm); vec3 R2 = cross(surf_norm, sx);
          float det = dot(sx, R1) * faceDir;
          return normalize(abs(det) * surf_norm - sign(det) * (dHdxy.x * R1 + dHdxy.y * R2));
        }`)
      .replace('#include <map_fragment>', `
        vec3 p = vWoodP;
        vec3 q = ${swz};
        // q.x runs along the grain
        float warp = fbm3lo(vec3(q.x * 0.35, q.y * 3.0, q.z * 3.0)) * 2.0;
        float ring = fract((q.y * 0.6 + q.z * 1.0) * 38.0 + warp * 3.0 + q.x * 0.15);
        float late = smoothstep(0.55, 0.95, ring) * (1.0 - smoothstep(0.95, 1.0, ring));
        float fibre = vnoise3(vec3(q.x * 4.0, q.y * 420.0, q.z * 420.0));
        vec3 col = mix(uTint, uDark, late * 0.75 + fibre * 0.18);
        float w = smoothstep(0.3, 0.7, fbm3lo(q * vec3(0.8, 6.0, 6.0)) + uWeather - 0.35);
        col = mix(col, uGrey * (0.8 + 0.4 * fibre), w * uWeather);
        col *= 0.88 + 0.24 * fbm3lo(q * vec3(0.5, 2.0, 2.0));
        diffuseColor.rgb = col;
        gWoodH = 0.0005 * late + 0.0002 * fibre - 0.0006 * smoothstep(0.92, 1.0, vnoise3(vec3(q.x * 0.8, q.y * 60.0, q.z * 60.0)));`)
      .replace('#include <normal_fragment_maps>', `
        normal = perturbNormalPhys(-vViewPosition, normal, vec2(dFdx(gWoodH), dFdy(gWoodH)), faceDirection);`);
  };
  mat.customProgramCacheKey = () => 'wood-' + axis;
  return mat;
}

// Earthen (oil-stained) clay wall plaster.
export function makePlasterMaterial() {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.93, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vPP;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vPP = (modelMatrix * vec4(position, 1.0)).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vPP; float gPH;
        ${NOISE_GLSL}
        vec3 perturbNormalPhys(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDir) {
          vec3 sx = dFdx(surf_pos); vec3 sy = dFdy(surf_pos);
          vec3 R1 = cross(sy, surf_norm); vec3 R2 = cross(surf_norm, sx);
          float det = dot(sx, R1) * faceDir;
          return normalize(abs(det) * surf_norm - sign(det) * (dHdxy.x * R1 + dHdxy.y * R2));
        }`)
      .replace('#include <map_fragment>', `
        vec3 p = vPP;
        vec3 base = vec3(0.42, 0.30, 0.19);       // ochre clay
        vec3 stain = vec3(0.20, 0.13, 0.075);     // seeped oil stains
        vec3 pale = vec3(0.55, 0.45, 0.33);
        float s1 = fbm3(vec3(p.x * 0.8, p.y * 0.55, p.z * 0.8));
        float s2 = fbm3(vec3(p.x * 3.5, p.y * 1.2, p.z * 3.5) + 4.0);
        float drip = vnoise3(vec3(p.x * 9.0, p.y * 1.2, p.z * 9.0)) * smoothstep(1.9, 1.2, p.y);
        vec3 col = mix(base, stain, smoothstep(0.4, 0.75, s1 + 0.12 * (drip - 0.5)));
        col = mix(col, pale, smoothstep(0.62, 0.85, s2) * 0.6);
        col *= 0.85 + 0.3 * vnoise3(p * 60.0);
        // grime splash near the ground
        col *= mix(0.6, 1.0, smoothstep(0.0, 0.5, p.y));
        diffuseColor.rgb = col;
        gPH = 0.0015 * fbm3(p * 9.0) + 0.0004 * vnoise3(p * 140.0);`)
      .replace('#include <normal_fragment_maps>', `
        normal = perturbNormalPhys(-vViewPosition, normal, vec2(dFdx(gPH), dFdy(gPH)), faceDirection);`);
  };
  mat.customProgramCacheKey = () => 'plaster';
  return mat;
}

// Damp soil / moss ground used outside the bed.
export function makeGroundMaterial() {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vGP;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vGP = (modelMatrix * vec4(position, 1.0)).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vGP;
        ${NOISE_GLSL}`)
      .replace('#include <map_fragment>', `
        vec2 p = vGP.xz;
        float m = fbm2(p * 1.3);
        vec3 soil = vec3(0.09, 0.07, 0.05);
        vec3 moss = vec3(0.06, 0.11, 0.025);
        vec3 col = mix(soil, moss, smoothstep(0.4, 0.65, m));
        col *= 0.7 + 0.6 * vnoise2(p * 90.0);
        diffuseColor.rgb = col;`);
  };
  mat.customProgramCacheKey = () => 'ground';
  return mat;
}

// Pond bed: dark silt with scattered gravel and pebbles, patches of algae.
export function makePondFloorMaterial() {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vFP;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vFP = (modelMatrix * vec4(position, 1.0)).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vFP; float gFH;
        ${NOISE_GLSL}
        vec3 perturbNormalPhys(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDir) {
          vec3 sx = dFdx(surf_pos); vec3 sy = dFdy(surf_pos);
          vec3 R1 = cross(sy, surf_norm); vec3 R2 = cross(surf_norm, sx);
          float det = dot(sx, R1) * faceDir;
          return normalize(abs(det) * surf_norm - sign(det) * (dHdxy.x * R1 + dHdxy.y * R2));
        }`)
      .replace('#include <map_fragment>', `
        vec2 p = vFP.xz;
        vec3 silt = mix(vec3(0.075, 0.068, 0.05), vec3(0.12, 0.105, 0.075), fbm2(p * 1.7));
        float f1, edge, id; vec2 toC;
        voronoi2(p * 22.0, f1, edge, toC, id);
        float peb = smoothstep(0.42, 0.3, f1) * step(0.55, fract(id * 7.3));
        vec3 pc = mix(vec3(0.07, 0.07, 0.065), vec3(0.22, 0.21, 0.19), fract(id * 19.1));
        vec3 col = mix(silt, pc, peb);
        float alg = smoothstep(0.45, 0.7, fbm2(p * 0.9 + 3.0));
        col = mix(col, vec3(0.05, 0.08, 0.02), alg * 0.75);
        col *= 0.8 + 0.4 * vnoise2(p * 140.0);
        diffuseColor.rgb = col;
        gFH = peb * 0.006 * (1.0 - f1 * f1 * 4.0) + 0.002 * fbm2(p * 9.0);`)
      .replace('#include <normal_fragment_maps>', `
        normal = perturbNormalPhys(-vViewPosition, normal, vec2(dFdx(gFH), dFdy(gFH)), faceDirection);`);
  };
  mat.customProgramCacheKey = () => 'pondfloor';
  return mat;
}
