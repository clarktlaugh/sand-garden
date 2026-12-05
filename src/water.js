// Stream water. Shading adapted from the Motu Lagoon water shader: Snell refraction
// of the bed (looked up in the opaque pass through its depth buffer), Beer-Lambert
// absorption + in-scatter, Schlick Fresnel, GGX sun glint, and Motu's tileable
// wind-ripple texture (slopes + laplacian), here rescaled for a sheltered garden stream and
// advected downstream with a flow map.
// Added: planar reflections, so stones, walls and veranda mirror in the water.
import * as THREE from 'three';


function makeRippleTexture(renderer) {
  const S = 256, n = S * S, H = new Float32Array(n), Hx = new Float32Array(n), Hy = new Float32Array(n), Lp = new Float32Array(n);
  let seed = 1234567; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const cs = [];
  for (let m = 0; m < 84; m++) {
    const kk = 3 + 45 * Math.pow(rnd(), 1.6);
    const th = (rnd() + rnd() + rnd() - 1.5) * 1.5;
    const kx = Math.round(kk * Math.cos(th)), ky = Math.round(kk * Math.sin(th));
    const k = Math.hypot(kx, ky) || 1;
    cs.push([kx * 2 * Math.PI, ky * 2 * Math.PI, Math.pow(k, -1.55), rnd() * 6.283]);
  }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S, i = y * S + x; let h = 0, hx = 0, hy = 0, lp = 0;
    for (let m = 0; m < cs.length; m++) {
      const c = cs[m], ph = c[0] * u + c[1] * v + c[3], co = Math.cos(ph), si = Math.sin(ph);
      h += c[2] * co; hx -= c[2] * si * c[0]; hy -= c[2] * si * c[1]; lp -= c[2] * co * (c[0] * c[0] + c[1] * c[1]);
    }
    H[i] = h; Hx[i] = hx; Hy[i] = hy; Lp[i] = lp;
  }
  const rms = (a) => { let s = 0; for (let i = 0; i < n; i++) s += a[i] * a[i]; return Math.sqrt(s / n); };
  const sS = Math.sqrt((rms(Hx) ** 2 + rms(Hy) ** 2) / 2), sQ = rms(Lp), sH = rms(H);
  const data = new Uint16Array(n * 4), hf = THREE.DataUtils.toHalfFloat;
  for (let i = 0; i < n; i++) { data[i * 4] = hf(Hx[i] / sS); data[i * 4 + 1] = hf(Hy[i] / sS); data[i * 4 + 2] = hf(Lp[i] / sQ); data[i * 4 + 3] = hf(H[i] / sH); }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.HalfFloatType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); t.needsUpdate = true;
  return { texture: t, qs: sQ / sS };
}

const VS = /* glsl */`
attribute vec2 aFlow;
varying vec2 vFlow;
varying vec3 vWorld;
varying float vViewDepth;
void main(){
  vFlow = aFlow;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vec4 mv = viewMatrix * wp; vViewDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const FS = /* glsl */`
#define PI 3.14159265
#include <packing>
uniform vec3 uSunDir; uniform vec3 uSunE; uniform vec3 uSkyE; uniform sampler2D tSky;
uniform sampler2D tScene; uniform sampler2D tDepth; uniform sampler2D tRefl; uniform sampler2D tRipple;
uniform sampler2D tShadow; uniform mat4 uShadowMat; uniform float uShadowTexel; uniform float uHasShadow;
uniform mat4 uReflMat; uniform vec2 uRes; uniform vec2 uNearFar;
uniform vec3 uAbs; uniform vec3 uScat; uniform float uTime; uniform float uWind; uniform float uRipQS;
varying vec3 vWorld; varying float vViewDepth; varying vec2 vFlow;

vec2 skyUV(vec3 d){ return vec2(atan(d.z,d.x)/(2.*PI)+.5, sqrt(clamp(d.y,0.,1.))); }
vec3 skyL(vec3 d, float lod){ return textureLod(tSky, skyUV(d), lod).rgb; }
float viewDepth(float d){ return uNearFar.x*uNearFar.y/(uNearFar.y - d*(uNearFar.y-uNearFar.x)); }

vec3 ripLayer(vec2 p, float L, float amp, float sp, float ang, float bias){
  float c=cos(ang), s=sin(ang);
  vec2 q = vec2(c*p.x+s*p.y, -s*p.x+c*p.y)/L;
  float tt = uTime*sp/L;
  vec3 a = texture(tRipple, q - vec2(tt, tt*0.13), bias).xyz;
  vec3 b = texture(tRipple, q*1.0 + vec2(0.37,0.61) - vec2(tt*0.62, -tt*0.21), bias).xyz;
  vec3 r = (a+b)*0.7071;
  return vec3(c*r.x - s*r.y, s*r.x + c*r.y, r.z*uRipQS/L) * amp;
}
vec3 ripplesAt(vec2 p){
  // sheltered stream: short cat's-paws plus a slow long undulation
  vec3 r = ripLayer(p, 0.55, 0.030, 0.22, 0.9, 0.);
  r += ripLayer(p, 0.19, 0.022, 0.12, 1.7, 0.);
  r += ripLayer(p, 2.1, 0.022, 0.35, 1.15, 0.);
  // gusts: breeze patches drift across the surface
  float gust = smoothstep(0.35, 0.8, texture(tRipple, p*0.035 + vec2(uTime*0.006, uTime*0.004)).w*0.25 + 0.5);
  return r * uWind * (0.35 + 0.9*gust);
}
// running water: the surface texture is carried downstream (two-phase flow map)
// plus current-driven boils that exist even without wind
vec3 ripples(vec2 p){
  float period = 3.0;
  float ph0 = fract(uTime/period), ph1 = fract(uTime/period + 0.5);
  vec2 f = vFlow * period;
  vec3 a = ripplesAt(p - f*ph0) + ripLayer(p*1.0 - f*ph0, 0.33, 0.05*length(vFlow)*2.4, 0.0, 0.3, 0.);
  vec3 b = ripplesAt(p - f*ph1 + vec2(0.37, 0.71)) + ripLayer(p - f*ph1 + vec2(0.37, 0.71), 0.33, 0.05*length(vFlow)*2.4, 0.0, 0.3, 0.);
  float w = abs(2.0*ph0 - 1.0);
  return mix(a, b, w);
}
float shadowAt(vec3 wp){
  if(uHasShadow < 0.5) return 1.;
  vec4 s = uShadowMat*vec4(wp,1.);
  vec3 c = s.xyz/s.w;
  if(c.x<0.001||c.x>0.999||c.y<0.001||c.y>0.999||c.z>1.) return 1.;
  float m = 0.;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++)
    m += step(c.z - 0.0015, unpackRGBAToDepth(texture(tShadow, c.xy + vec2(i,j)*uShadowTexel*1.5)));
  return m/9.;
}

void main(){
  vec2 p = vWorld.xz;
  vec2 suv = gl_FragCoord.xy/uRes;
  vec3 Vv = cameraPosition - vWorld; float dist = length(Vv); vec3 V = Vv/dist;
  float sceneZ = viewDepth(texture(tDepth, suv).x);
  float thick0 = max(sceneZ - vViewDepth, 0.) * dist/vViewDepth;     // ray length through water

  vec3 rp = ripples(p);
  float shallow = smoothstep(0.0, 0.15, thick0);
  vec2 rs = rp.xy*(0.3+0.7*shallow);
  vec3 N = normalize(vec3(-rs.x, 1., -rs.y));
  float nvr = dot(N,V); if(nvr<0.04) N = normalize(N + V*(0.04-nvr));
  float nv = max(dot(N,V),0.02);
  float F = 0.02+0.98*pow(1.-nv,5.);

  // ---- refraction: bend toward the bed in screen space, reject samples in front of the surface
  vec3 T = refract(-V, N, 1./1.333);
  vec2 off = (T.xz - (-V.xz)) * clamp(thick0, 0., 0.6) * 0.9;
  vec2 ruv = suv + vec2(off.x, -off.y) * (1.0/max(vViewDepth,0.5));
  float rz = viewDepth(texture(tDepth, ruv).x);
  if(rz < vViewDepth || ruv.x<0.001 || ruv.x>0.999 || ruv.y<0.001 || ruv.y>0.999){ ruv = suv; rz = sceneZ; }
  float tl = max(rz - vViewDepth, 0.) * dist/vViewDepth;
  vec3 bed = texture(tScene, ruv).rgb;
  // light reaches the bed through the water too: count the vertical leg as well
  float vleg = tl * max(-T.y, 0.2);
  vec3 tr = exp(-uAbs*(tl + vleg));
  vec3 Ed = uSunE*max(uSunDir.y,0.)*0.95 + uSkyE;
  vec3 body = uScat*Ed/PI;
  vec3 under = bed*tr + body*(1.-exp(-uAbs*tl*1.7));

  // ---- reflection (planar, distorted by the ripple normal)
  vec4 rc = uReflMat * vec4(vWorld, 1.);
  vec2 ruv2 = rc.xy/rc.w + N.xz * vec2(0.05, 0.05);
  vec3 refl = texture(tRefl, clamp(ruv2, 0.001, 0.999)).rgb;
  vec3 R = reflect(-V,N); R.y = abs(R.y);
  // beyond the mirror's coverage fall back to the sky panorama
  refl = mix(skyL(normalize(R), 2.), refl, step(0.0, rc.w));

  // ---- sun glint
  float sh = shadowAt(vWorld);
  vec3 Hh = normalize(V+uSunDir); float nh = max(dot(N,Hh),0.);
  float al = 0.05; float a2 = al*al;
  float Dg = a2/(PI*pow(nh*nh*(a2-1.)+1.,2.));
  float Fs = 0.02+0.98*pow(1.-max(dot(V,Hh),0.),5.);
  vec3 spec = min(uSunE*Dg*Fs/(4.*max(nv,0.08)), vec3(60.))*sh*step(0.,uSunDir.y);

  vec3 col = mix(under, refl, F) + spec;
  // meniscus: fade into the bank where the film is thin
  float edge = smoothstep(0.0, 0.025, thick0);
  col = mix(texture(tScene, suv).rgb, col, edge);
  gl_FragColor = vec4(col, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Copies the opaque HDR pass to the screen (tone mapped) and restores its depth,
// so the water can be depth-tested against it.
const FS_COPY = /* glsl */`
uniform sampler2D tScene; uniform sampler2D tDepth; varying vec2 vUv;
void main(){
  gl_FragColor = vec4(texture(tScene, vUv).rgb, 1.);
  gl_FragDepth = texture(tDepth, vUv).x;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Water {
  constructor(renderer, sky, { level, geometry }) {
    this.renderer = renderer;
    this.level = level;
    const rip = makeRippleTexture(renderer);
    this.uniforms = {
      uSunDir: sky.U.uSunDir, uSunE: sky.U.uSunE, uSkyE: sky.U.uSkyE, tSky: sky.U.tSky,
      tScene: { value: null }, tDepth: { value: null }, tRefl: { value: null }, tRipple: { value: rip.texture },
      tShadow: { value: null }, uShadowMat: { value: new THREE.Matrix4() }, uShadowTexel: { value: 1 / 4096 }, uHasShadow: { value: 0 },
      uReflMat: { value: new THREE.Matrix4() }, uRes: { value: new THREE.Vector2(1, 1) }, uNearFar: { value: new THREE.Vector2(0.1, 1000) },
      // pond water: tannin/algae tint (absorbs red strongly, some blue) and greenish in-scatter
      uAbs: { value: new THREE.Vector3(1.1, 0.38, 0.5) }, uScat: { value: new THREE.Vector3(0.006, 0.022, 0.02) },
      uTime: { value: 0 }, uWind: { value: 1 }, uRipQS: { value: rip.qs },
    };
    this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: this.uniforms, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;

    this.copyMat = new THREE.ShaderMaterial({
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
      fragmentShader: FS_COPY, uniforms: { tScene: this.uniforms.tScene, tDepth: this.uniforms.tDepth },
      depthTest: true, depthFunc: THREE.AlwaysDepth, depthWrite: true,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.copyMat);
    quad.frustumCulled = false;
    quad.renderOrder = -1;

    this.scene = new THREE.Scene();
    this.scene.add(quad, this.mesh);

    // render targets
    this.rtMain = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: 4 });
    this.rtMain.depthTexture = new THREE.DepthTexture(2, 2, THREE.FloatType);
    this.rtRefl = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: 2 });
    this.uniforms.tScene.value = this.rtMain.texture;
    this.uniforms.tDepth.value = this.rtMain.depthTexture;
    this.uniforms.tRefl.value = this.rtRefl.texture;

    this.virtualCam = new THREE.PerspectiveCamera();
    this._v = {
      plane: new THREE.Plane(), normal: new THREE.Vector3(0, 1, 0), refPos: new THREE.Vector3(0, level, 0),
      camPos: new THREE.Vector3(), rot: new THREE.Matrix4(), look: new THREE.Vector3(), target: new THREE.Vector3(),
      view: new THREE.Vector3(), clip: new THREE.Vector4(), q: new THREE.Vector4(),
    };
  }

  setSize(w, h) {
    this.rtMain.setSize(w, h);
    this.rtMain.depthTexture.image.width = w; this.rtMain.depthTexture.image.height = h;
    this.rtRefl.setSize(Math.max(2, w >> 1), Math.max(2, h >> 1));
    this.uniforms.uRes.value.set(w, h);
  }

  // Mirror the camera in the water plane (with an oblique near plane) and render the scene.
  renderReflection(scene, camera) {
    const v = this._v, vc = this.virtualCam;
    v.camPos.setFromMatrixPosition(camera.matrixWorld);
    v.view.subVectors(v.refPos, v.camPos);
    if (v.view.dot(v.normal) > 0) return false; // camera under the water
    v.view.reflect(v.normal).negate().add(v.refPos);
    v.rot.extractRotation(camera.matrixWorld);
    v.look.set(0, 0, -1).applyMatrix4(v.rot).add(v.camPos);
    v.target.subVectors(v.refPos, v.look).reflect(v.normal).negate().add(v.refPos);
    vc.position.copy(v.view);
    vc.up.set(0, 1, 0).applyMatrix4(v.rot).reflect(v.normal);
    vc.lookAt(v.target);
    vc.far = camera.far; vc.near = camera.near;
    vc.updateMatrixWorld();
    vc.projectionMatrix.copy(camera.projectionMatrix);
    const tm = this.uniforms.uReflMat.value;
    tm.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    tm.multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse);
    // oblique clip: drop everything under the water plane
    v.plane.setFromNormalAndCoplanarPoint(v.normal, v.refPos).applyMatrix4(vc.matrixWorldInverse);
    v.clip.set(v.plane.normal.x, v.plane.normal.y, v.plane.normal.z, v.plane.constant);
    const pm = vc.projectionMatrix.elements;
    v.q.x = (Math.sign(v.clip.x) + pm[8]) / pm[0];
    v.q.y = (Math.sign(v.clip.y) + pm[9]) / pm[5];
    v.q.z = -1.0;
    v.q.w = (1.0 + pm[10]) / pm[14];
    v.clip.multiplyScalar(2.0 / v.clip.dot(v.q));
    pm[2] = v.clip.x; pm[6] = v.clip.y; pm[10] = v.clip.z + 1.0 - 0.003; pm[14] = v.clip.w;
    vc.projectionMatrixInverse.copy(vc.projectionMatrix).invert();

    const r = this.renderer;
    r.setRenderTarget(this.rtRefl);
    r.render(scene, vc);
    return true;
  }

  // Full frame: reflection -> opaque HDR pass -> screen (copy + water).
  render(scene, camera, sun, dt, { onReflect } = {}) {
    const r = this.renderer, U = this.uniforms;
    U.uTime.value += dt;
    U.uNearFar.value.set(camera.near, camera.far);
    if (sun.shadow.map) {
      U.tShadow.value = sun.shadow.map.texture;
      U.uShadowMat.value.copy(sun.shadow.matrix);
      U.uShadowTexel.value = 1 / sun.shadow.mapSize.x;
      U.uHasShadow.value = 1;
    }
    r.shadowMap.needsUpdate = true;
    onReflect?.(true);
    this.renderReflection(scene, camera);
    onReflect?.(false);
    r.setRenderTarget(this.rtMain);
    r.render(scene, camera);
    r.setRenderTarget(null);
    r.render(this.scene, camera);
  }
}
