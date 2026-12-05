// Time-of-day sky + sun, ported from the Motu Lagoon project:
// physically based single-scattering atmosphere (Rayleigh, Mie, ozone),
// trade-wind cumulus marched progressively into a sky panorama, sun
// transmittance for the light colour, and sky irradiance for auto-exposure.
import * as THREE from 'three';

const GLSL_SKY_COMMON = /* glsl */`
#define PI 3.14159265
uniform vec3 uSunDir;
uniform vec3 uSunE;
uniform vec3 uSkyE;
uniform sampler2D tSky;
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*.1031); p3 += dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash12(i),hash12(i+vec2(1,0)),f.x), mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),f.x), f.y); }
vec2 skyUV(vec3 d){ return vec2(atan(d.z,d.x)/(2.*PI)+.5, sqrt(clamp(d.y,0.,1.))); }
vec3 skyL(vec3 d, float lod){ return textureLod(tSky, skyUV(d), lod).rgb; }
`;

const GLSL_ATMOS = /* glsl */`
const float RE=6360e3, RA=6440e3, HR=8000., HM=1200.;
const vec3 BR=vec3(5.8e-6,13.5e-6,33.1e-6);
const float BM=7e-6;
const vec3 BO=vec3(0.65e-6,1.881e-6,0.085e-6);
float raySphere(vec3 o, vec3 d, float r){ float b=dot(o,d), c=dot(o,o)-r*r; float h=b*b-c; return h<0. ? -1. : -b+sqrt(h); }
vec3 atmosphere(vec3 dir, vec3 sun, float I0){
  vec3 o = vec3(0., RE+3., 0.);
  float t1 = raySphere(o, dir, RA);
  const int NS=34, NL=6;
  float odR=0., odM=0., odO=0.; vec3 sumR=vec3(0.), sumM=vec3(0.);
  float tPrev=0.;
  for(int i=0;i<NS;i++){
    float f = (float(i)+1.)/float(NS);
    float t = t1*f*f; float ds = t-tPrev; float tm = 0.5*(t+tPrev); tPrev=t;
    vec3 p = o+dir*tm; float h = length(p)-RE;
    float dR = exp(-h/HR)*ds, dM = exp(-h/HM)*ds;
    odR+=dR; odM+=dM; odO += max(0., 1.-abs(h-25000.)/15000.)*ds;
    float tl = raySphere(p, sun, RA); float dl = tl/float(NL);
    float lR=0., lM=0., lO=0.;
    for(int j=0;j<NL;j++){ vec3 q = p+sun*(float(j)+.5)*dl; float hq = max(length(q)-RE, 0.); lR+=exp(-hq/HR)*dl; lM+=exp(-hq/HM)*dl; lO+=max(0.,1.-abs(hq-25000.)/15000.)*dl; }
    vec3 tau = BR*(odR-0.5*dR+lR) + 1.1*BM*(odM-0.5*dM+lM) + BO*(odO+lO);
    vec3 att = exp(-tau);
    sumR += dR*att; sumM += dM*att;
  }
  float mu = dot(dir,sun);
  float pR = 3./(16.*PI)*(1.+mu*mu);
  float g = 0.76;
  float pM = 3./(8.*PI)*((1.-g*g)*(1.+mu*mu))/((2.+g*g)*pow(1.+g*g-2.*g*mu,1.5));
  return I0*1.7*(sumR*BR*pR + sumM*BM*pM + (sumR*BR + sumM*BM)*0.05*(0.35+0.65*smoothstep(-0.05,0.4,sun.y)));
}
`;

const GLSL_CLOUDS = /* glsl */`
uniform vec2 uCloudOff;
uniform float uCloudCover;
float fbmC(vec2 p, int oct){ float a=.5,s=0.,n=0.; for(int i=0;i<oct;i++){ s+=a*vnoise(p); n+=a; p=p*2.07+vec2(31.3,7.9); a*=.5;} return s/n; }
float cloudField(vec2 q, float elev, int oct){
  float big = vnoise(q*0.19+vec2(7.3,1.9));
  q += 0.30*vec2(vnoise(q*1.7+3.), vnoise(q*1.7+11.));
  float cov = mix(0.80, 0.585, smoothstep(0.35,0.9,big)) + 0.20*smoothstep(0.16,0.5,elev) + uCloudCover;
  return fbmC(q, oct) - cov;
}
float shellDist(float y, float H){ const float R=6371e3; return sqrt(R*R*y*y + 2.*R*H + H*H) - R*y; }
vec4 cloudLayer(vec3 d, vec3 atm, int oct, float jitter){
  if(d.y<0.006) return vec4(0.);
  const float H0=850., H1=1750.; const int NSTEP=30;
  float t0 = shellDist(d.y,H0), t1 = shellDist(d.y,H1);
  float dt = (t1-t0)/float(NSTEP);
  float T = 1.; vec3 acc = vec3(0.);
  vec3 sunC = uSunE*0.30;
  vec3 shade = uSkyE*0.24 + uSunE*0.075;
  float mu = max(dot(d,uSunDir),0.);
  vec2 sdir = normalize(uSunDir.xz+1e-4)*0.16;
  for(int i=0;i<NSTEP;i++){
    float hf = (float(i)+jitter)/float(NSTEP);
    float t = t0 + hf*(t1-t0);
    vec2 q = d.xz*t*0.00085 + uCloudOff;
    float f = cloudField(q, d.y, oct);
    if(f<=0.) continue;
    float top = 0.05 + 0.85*sqrt(clamp(f*5.5, 0., 1.));
    float dens = smoothstep(0., 0.3, top-hf) * smoothstep(0.,0.03,f);
    if(dens<=0.) continue;
    float fs = cloudField(q+sdir, d.y, oct-1);
    float lit = clamp(0.42 + 0.6*hf/top + (f-fs)*5.*(0.3+0.7*(1.-uSunDir.y)), 0., 1.);
    vec3 c = mix(shade, sunC, lit) + uSunE*0.35*pow(mu,20.)*(1.-smoothstep(0.,0.12,f));
    float a = 1.-exp(-dens*dt*0.0085);
    acc += T*a*c; T *= 1.-a;
    if(T<0.04) break;
  }
  float alpha = 1.-T;
  if(alpha<0.002) return vec4(0.);
  vec3 col = acc/alpha;
  col = mix(atm, col, exp(-t0/65000.));
  return vec4(col, alpha*smoothstep(0.006,0.03,d.y));
}
`;

const VS_FULL = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

const FS_ATM_BAKE = /* glsl */`
${GLSL_SKY_COMMON}
${GLSL_ATMOS}
${GLSL_CLOUDS}
uniform float uI0; uniform float uWithClouds; uniform float uJit; uniform sampler2D tAtm;
varying vec2 vUv;
void main(){
  float y = vUv.y*vUv.y; float az = (vUv.x-.5)*2.*PI; float r = sqrt(max(1.-y*y,0.));
  vec3 dir = vec3(cos(az)*r, y, sin(az)*r);
  if(uWithClouds<0.5){ gl_FragColor = vec4(atmosphere(dir, uSunDir, uI0),1.); return; }
  vec3 col = texture(tAtm, vUv).rgb;
  vec4 c = cloudLayer(dir, col, 5, fract(hash12(gl_FragCoord.xy) + uJit));
  gl_FragColor = vec4(mix(col, c.rgb, c.a), c.a);
}`;

// Sky dome: drawn at the far plane around whichever camera renders it.
const VS_DOME = /* glsl */`
varying vec3 vDir;
void main(){
  vDir = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = vec4(p.xy, p.w * 0.99999, p.w);
}`;
const FS_DOME = /* glsl */`
${GLSL_SKY_COMMON}
uniform float uDisc;
varying vec3 vDir;
void main(){
  vec3 dir = normalize(vDir);
  vec3 dd = dir; dd.y = max(dd.y, 0.0005); dd = normalize(dd);
  vec4 sky = textureLod(tSky, skyUV(dd), 0.);
  vec3 col = sky.rgb;
  float ang = acos(clamp(dot(dir,uSunDir),-1.,1.));
  float disc = 1.-smoothstep(0.0044,0.0050,ang);
  float limb = 1.-0.6*(1.-sqrt(max(1.-pow(ang/0.005,2.),0.)));
  col += uDisc*disc*limb*uSunE*600.*step(0.,dir.y)*(1.-sky.a);
  if(dir.y<0.) col = mix(col, uSkyE*vec3(0.05,0.06,0.04), smoothstep(0.,-0.08,dir.y));
  gl_FragColor = vec4(col,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const I0 = 22;

export class SkySystem {
  constructor(renderer) {
    this.renderer = renderer;
    this.U = {
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunE: { value: new THREE.Vector3(1, 1, 1) },
      uSkyE: { value: new THREE.Vector3(1, 1, 1) },
      tSky: { value: null },
      uCloudOff: { value: new THREE.Vector2(3.7, 1.2) },
      uCloudCover: { value: 0 },
    };
    const rt = (w, h, o) => new THREE.WebGLRenderTarget(w, h, Object.assign({
      type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false,
    }, o));
    this.rtAtm = rt(256, 128);
    this.rtAtm.texture.wrapS = THREE.RepeatWrapping;
    this.SKY_W = 1024; this.SKY_H = 256; this.STRIPS = 8;
    this.rtSky = rt(this.SKY_W, this.SKY_H, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.rtSky.texture.wrapS = THREE.RepeatWrapping;
    this.U.tSky.value = this.rtSky.texture;

    const quad = new THREE.PlaneGeometry(2, 2);
    const mk = (extra, matOpts = {}) => {
      const mat = new THREE.ShaderMaterial(Object.assign({
        vertexShader: VS_FULL, fragmentShader: FS_ATM_BAKE, depthTest: false, depthWrite: false,
        uniforms: Object.assign({}, this.U, { tAtm: { value: this.rtAtm.texture }, uI0: { value: I0 }, uJit: { value: 0 } }, extra, { tSky: { value: null } }),
      }, matOpts));
      const m = new THREE.Mesh(quad, mat); m.frustumCulled = false;
      const s = new THREE.Scene(); s.add(m);
      return { scene: s, mat };
    };
    this.atmPass = mk({ uWithClouds: { value: 0 }, tAtm: { value: null } });
    this.cloudPass = mk({ uWithClouds: { value: 1 } }, {
      blending: THREE.CustomBlending, blendSrc: THREE.ConstantAlphaFactor, blendDst: THREE.OneMinusConstantAlphaFactor,
      blendEquation: THREE.AddEquation, blendAlpha: 1,
    });
    this.cam = new THREE.Camera();

    const domeGeo = new THREE.SphereGeometry(1, 64, 32);
    this.domeMat = new THREE.ShaderMaterial({
      vertexShader: VS_DOME, fragmentShader: FS_DOME,
      uniforms: Object.assign({}, this.U, { uDisc: { value: 1 } }),
      side: THREE.BackSide, depthWrite: false, depthTest: true, depthFunc: THREE.LessEqualDepth,
    });
    this.dome = new THREE.Mesh(domeGeo, this.domeMat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -1000;

    // environment lighting is prefiltered from the same sky (no disc)
    this.envMat = new THREE.ShaderMaterial({ vertexShader: VS_DOME, fragmentShader: FS_DOME, side: THREE.BackSide, depthWrite: false });
    this.envMat.uniforms = Object.assign({}, this.U, { uDisc: { value: 0 } });
    this.envMat.toneMapped = false;
    this.envScene = new THREE.Scene();
    this.envScene.add(new THREE.Mesh(domeGeo, this.envMat));
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envRT = null;

    this.frames = 0;
    this.dirty = true;
    this.envAge = 0;
    this.time = 0;
    this.exposureK = 0.75;
    this.exposure = 0.2;
    this.sunColor = new THREE.Color();
    this.sunIntensity = 1;
  }

  // Sun from clock time (hours, ~6..18) and the garden's heading (radians).
  setTime(hours, heading = 0) {
    const th = (hours - 6) / 12 * Math.PI, tau = 0.40;
    const s = this.U.uSunDir.value.set(Math.cos(th), Math.sin(th) * Math.cos(tau), Math.sin(th) * Math.sin(tau)).normalize();
    s.applyAxisAngle(new THREE.Vector3(0, 1, 0), heading);
    const sr = new THREE.Vector3(s.x, Math.max(s.y, 0.012), s.z).normalize();
    const T = sunTransmittance(sr), vis = Math.min(1, Math.max(0, (s.y + 0.03) / 0.06));
    this.U.uSunE.value.set(I0 * T[0] * vis, I0 * T[1] * vis, I0 * T[2] * vis);
    const e = Math.max(s.y, 0), k = I0 * (0.035 + 0.11 * Math.pow(e, 0.6));
    this.U.uSkyE.value.set(k * (0.42 + 0.25 * (1 - e)), k * (0.66 + 0.05 * (1 - e)), k * 1.0);
    // three's directional light: colour = transmittance, intensity = irradiance scale
    const m = Math.max(T[0], T[1], T[2], 1e-6);
    this.sunColor.setRGB(T[0] / m, T[1] / m, T[2] / m);
    this.sunIntensity = I0 * m * vis;
    const U = this.U;
    const lum = 0.8 / Math.PI * ((U.uSunE.value.x * 0.25 + U.uSunE.value.y * 0.65 + U.uSunE.value.z * 0.1) * Math.max(s.y, 0) + U.uSkyE.value.y);
    this.exposure = this.exposureK / Math.max(lum, 0.85);
    this.dirty = true;
  }

  get sunDir() { return this.U.uSunDir.value; }

  // Call once per frame. Returns true when the environment map was rebuilt.
  update(dt, scene) {
    const r = this.renderer;
    const prevRT = r.getRenderTarget();
    const prevAuto = r.autoClear;
    r.autoClear = false;
    this.time += dt;
    this.U.uCloudOff.value.set(3.7 + this.time * 0.004, 1.2 + this.time * 0.0025);
    if (this.dirty) {
      r.setRenderTarget(this.rtAtm); r.render(this.atmPass.scene, this.cam);
      this.dirty = false; this.frames = 0;
    }
    const cm = this.cloudPass.mat;
    cm.uniforms.uJit.value = (this.frames * 0.618034) % 1;
    if (this.frames === 0) { this.rtSky.scissorTest = false; cm.blendAlpha = 1; }
    else {
      const sw = this.SKY_W / this.STRIPS;
      this.rtSky.scissorTest = true; this.rtSky.scissor.set((this.frames % this.STRIPS) * sw, 0, sw, this.SKY_H);
      cm.blendAlpha = 0.2;
    }
    r.setRenderTarget(this.rtSky); r.render(this.cloudPass.scene, this.cam);
    this.rtSky.scissorTest = false;
    this.frames++;
    r.setRenderTarget(prevRT);
    r.autoClear = prevAuto;
    // rebuild IBL right after a sun change and again once the clouds have converged
    this.envAge++;
    let rebuilt = false;
    if (this.frames === 1 || this.frames === this.STRIPS * 3 || this.envAge > 600) {
      if (this.envRT) this.envRT.dispose();
      this.envRT = this.pmrem.fromScene(this.envScene, 0, 0.1, 10);
      scene.environment = this.envRT.texture;
      this.envAge = 0;
      rebuilt = true;
    }
    return rebuilt;
  }
}

function sunTransmittance(sun) {
  const RE = 6360e3, RA = 6440e3, o = [0, RE + 3, 0];
  const b = o[1] * sun.y, c = o[1] * o[1] - RA * RA, t1 = -b + Math.sqrt(b * b - c);
  let oR = 0, oM = 0, oO = 0; const n = 48, ds = t1 / n;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) * ds, px = sun.x * t, py = o[1] + sun.y * t, pz = sun.z * t, h = Math.max(Math.hypot(px, py, pz) - RE, 0);
    oR += Math.exp(-h / 8000) * ds; oM += Math.exp(-h / 1200) * ds; oO += Math.max(0, 1 - Math.abs(h - 25000) / 15000) * ds;
  }
  return [Math.exp(-(5.8e-6 * oR + 7.7e-6 * oM + 0.65e-6 * oO)), Math.exp(-(13.5e-6 * oR + 7.7e-6 * oM + 1.881e-6 * oO)), Math.exp(-(33.1e-6 * oR + 7.7e-6 * oM + 0.085e-6 * oO))];
}

export function fmtTime(t) {
  const h = Math.floor(t), m = Math.round((t - h) * 60);
  return `${String(h + (m === 60 ? 1 : 0)).padStart(2, '0')}:${String(m === 60 ? 0 : m).padStart(2, '0')}`;
}
