import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Sand } from './sand.js';
import { Rake } from './rake.js';
import { STONE_TYPES, createStone } from './stones.js';
import { buildGarden } from './garden.js';
import { GARDEN, groundHeight } from './terrain.js';
import { SkySystem, fmtTime } from './sky.js';
import { Water } from './water.js';

const BED_W = 8, BED_D = 5;

// ---------------- renderer / scene ----------------
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.78;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.03, 8000);
camera.position.set(2.4, 2.2, 11.6);

const controls = new OrbitControls(camera, canvas);
controls.target.set(-0.6, 0, 2.6);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
controls.touches = { ONE: null, TWO: THREE.TOUCH.DOLLY_ROTATE };
controls.minDistance = 0.6;
controls.maxDistance = 11;
controls.maxPolarAngle = Math.PI * 0.5;
controls.update();

// ---------------- time-of-day sky + sun (ported from Motu Lagoon) ----------------
const sky = new SkySystem(renderer);
scene.add(sky.dome);

const sun = new THREE.DirectionalLight(0xffffff, 3.2);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
const sc = sun.shadow.camera;
sc.left = -19; sc.right = 19; sc.top = 19; sc.bottom = -19; sc.near = 1; sc.far = 90;
sun.shadow.bias = -0.0002;
sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);
renderer.shadowMap.autoUpdate = false;

const state = { time: 15.6, heading: -30, playing: false, wind: 1 };

function updateSun() {
  sky.setTime(state.time, THREE.MathUtils.degToRad(state.heading));
  const s = sky.sunDir;
  sun.target.position.set(0, 0, 5.5);
  sun.position.copy(s).multiplyScalar(45).add(sun.target.position);
  sun.color.copy(sky.sunColor);
  sun.intensity = sky.sunIntensity;
  sun.visible = s.y > -0.02;
  renderer.toneMappingExposure = sky.exposure;
  sand.setSunDir(s.y > 0.01 ? s : new THREE.Vector3(s.x, 0.01, s.z));
  $('timeVal').textContent = fmtTime(state.time);
}

// ---------------- sand, rake, surroundings ----------------
const sand = new Sand(renderer, { width: BED_W, depth: BED_D, texPerMeter: 256 });
scene.add(sand.mesh);
const garden = buildGarden(scene, sky, { bedW: BED_W, bedD: BED_D });
const pond = new Water(renderer, sky, { level: garden.waterLevel, geometry: garden.waterGeometry });
const rake = new Rake(scene, sand);
rake.setTines(7);
rake.setVisible(false);
const $ = (id) => document.getElementById(id);
updateSun();

// ---------------- stones ----------------
const stones = [];
function addStone(type, x, z, opts = {}) {
  const s = createStone(type, opts);
  s.mesh.position.x = x; s.mesh.position.z = z;
  if (opts.rot !== undefined) s.mesh.rotation.y = opts.rot;
  s.mesh.userData.stone = s;
  scene.add(s.mesh);
  stones.push(s);
  return s;
}
function removeStone(s) {
  const i = stones.indexOf(s);
  if (i >= 0) stones.splice(i, 1);
  scene.remove(s.mesh);
  s.mesh.geometry.dispose();
  s.mesh.material.dispose();
  if (selected === s) select(null);
  sand.renderMask(stones);
}

// An opening composition: five groups of 2-3 stones, asymmetrically balanced.
const initial = [
  ['granite', -2.55, -0.55, { seed: 11, size: 0.95, rot: 0.4 }],
  ['tall', -2.05, -0.95, { seed: 12, size: 0.55, rot: 1.2 }],
  ['river', -3.05, -0.05, { seed: 13, size: 0.38 }],
  ['basalt', -0.35, -1.35, { seed: 21, size: 0.8, rot: 2.1 }],
  ['flat', 0.25, -1.55, { seed: 22, size: 0.6, rot: 0.3 }],
  ['mossy', 1.25, 0.55, { seed: 31, size: 0.95, rot: 2.6 }],
  ['granite', 1.85, 0.2, { seed: 32, size: 0.5, rot: 0.9 }],
  ['river', 0.95, 1.05, { seed: 33, size: 0.32 }],
  ['tall', 3.0, -1.15, { seed: 41, size: 0.5, rot: 4.0 }],
  ['granite', 3.35, -0.72, { seed: 42, size: 0.55, rot: 1.7 }],
  ['flat', -1.4, 1.35, { seed: 51, size: 0.7, rot: 5.1 }],
];
for (const [t, x, z, o] of initial) addStone(t, x, z, o);
sand.renderMask(stones);
sand.rakePattern(stones);

// ---------------- UI ----------------
let tool = 'rake';
let stoneType = 'granite';
let selected = null;

const palette = $('palette');
for (const [key, T] of Object.entries(STONE_TYPES)) {
  const b = document.createElement('button');
  b.className = 'chip' + (key === stoneType ? ' on' : '');
  b.textContent = T.label;
  b.dataset.type = key;
  b.onclick = () => {
    stoneType = key;
    palette.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === b));
    setTool('stone');
  };
  palette.appendChild(b);
}
function setTool(t) {
  tool = t;
  document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
  rake.setMode(t === 'smooth' ? 1 : 0);
  if (t === 'stone') rake.setVisible(false);
  canvas.style.cursor = t === 'stone' ? 'copy' : 'crosshair';
}
document.querySelectorAll('[data-tool]').forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));
$('tines').oninput = (e) => { rake.setTines(+e.target.value); $('tinesVal').textContent = e.target.value; };
$('depth').oninput = (e) => { sand.grooveDepth = +e.target.value / 1000; $('depthVal').textContent = e.target.value; };
$('tod').oninput = (e) => { state.time = +e.target.value; updateSunSoon(); };
$('heading').oninput = (e) => { state.heading = +e.target.value; updateSunSoon(); };
$('breeze').oninput = (e) => { pond.uniforms.uWind.value = +e.target.value; };
$('play').onclick = () => {
  state.playing = !state.playing;
  $('play').textContent = state.playing ? 'Pause day' : 'Play day';
  $('play').classList.toggle('on', state.playing);
};
$('pattern').onclick = () => { sand.renderMask(stones); sand.rakePattern(stones, { rings: +$('rings').value }); };
$('smoothAll').onclick = () => sand.rakePattern(stones, { mode: 1 });
$('clearStones').onclick = () => { [...stones].forEach(removeStone); };
$('hideUi').onclick = () => document.body.classList.toggle('ui-hidden');
let sunPending = false;
function updateSunSoon() {
  if (sunPending) return;
  sunPending = true;
  requestAnimationFrame(() => { sunPending = false; updateSun(); });
}
setTool('rake');

function select(s) {
  selected = s;
  $('selInfo').textContent = s ? `${STONE_TYPES[s.type].label} selected — Q/E or wheel to rotate, Del to remove` : '';
}

// ---------------- pointer interaction ----------------
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hitP = new THREE.Vector3();
let drag = null;   // { stone, offX, offZ }
let raking = false;

function setNdc(e) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
}
function groundHit() { return raycaster.ray.intersectPlane(groundPlane, hitP) ? hitP : null; }
function stoneHit() {
  const hits = raycaster.intersectObjects(stones.map((s) => s.mesh), false);
  return hits.length ? hits[0].object.userData.stone : null;
}
const inBed = (p, m = 0) => Math.abs(p.x) < BED_W / 2 - m && Math.abs(p.z) < BED_D / 2 - m;
const clampBed = (v, m) => THREE.MathUtils.clamp(v, -m, m);

canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  setNdc(e);
  const s = stoneHit();
  const g = groundHit();
  if (s) {
    select(s);
    drag = { stone: s, offX: g ? s.mesh.position.x - g.x : 0, offZ: g ? s.mesh.position.z - g.z : 0 };
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  if (!g || !inBed(g)) return;
  if (tool === 'stone') {
    const ns = addStone(stoneType, g.x, g.z);
    select(ns);
    sand.renderMask(stones);
    drag = { stone: ns, offX: 0, offZ: 0 };
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  select(null);
  raking = true;
  rake.setVisible(true);
  rake.moveTo(clampBed(g.x, BED_W / 2), clampBed(g.z, BED_D / 2));
  rake.pressed = true;
  rake.liftAmt = 0;
  canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener('pointermove', (e) => {
  setNdc(e);
  const g = groundHit();
  if (drag) {
    if (g) {
      const s = drag.stone;
      s.mesh.position.x = clampBed(g.x + drag.offX, BED_W / 2 - 0.15);
      s.mesh.position.z = clampBed(g.z + drag.offZ, BED_D / 2 - 0.15);
      sand.renderMask(stones);
    }
    return;
  }
  const overStone = !raking && stoneHit();
  controls.enableZoom = !overStone;
  if (tool !== 'stone') {
    canvas.style.cursor = overStone ? 'grab' : 'crosshair';
    if (g && (raking || inBed(g, -0.3))) {
      rake.setVisible(true);
      rake.moveTo(clampBed(g.x, BED_W / 2), clampBed(g.z, BED_D / 2));
    } else if (!raking) rake.setVisible(false);
  } else {
    canvas.style.cursor = overStone ? 'grab' : 'copy';
  }
});

function endPointer() {
  if (drag) { drag = null; sand.renderMask(stones); }
  if (raking) { raking = false; rake.pressed = false; }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('pointerleave', () => { if (!raking && !drag) rake.setVisible(false); });

function rotateStone(s, a) {
  s.mesh.rotation.y += a;
  sand.renderMask(stones);
}
canvas.addEventListener('wheel', (e) => {
  setNdc(e);
  const s = stoneHit();
  if (s) { e.preventDefault(); rotateStone(s, Math.sign(e.deltaY) * 0.12); }
}, { passive: false });
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (selected && (e.key === 'Delete' || e.key === 'Backspace')) removeStone(selected);
  else if (selected && (e.key === 'q' || e.key === 'Q')) rotateStone(selected, -0.15);
  else if (selected && (e.key === 'e' || e.key === 'E')) rotateStone(selected, 0.15);
  else if (e.key === '1') setTool('rake');
  else if (e.key === '2') setTool('smooth');
  else if (e.key === '3') setTool('stone');
  else if (e.key === 'h' || e.key === 'H') document.body.classList.toggle('ui-hidden');
});

// ---------------- loop ----------------
// Keep the viewer inside the walls and below their tops, so nothing outside
// the garden (other than the trees' crowns and the sky) can ever be seen.
function confineCamera() {
  const m = 0.55;
  const c = camera.position, t = controls.target;
  t.x = THREE.MathUtils.clamp(t.x, GARDEN.x0 + m, GARDEN.x1 - m);
  t.z = THREE.MathUtils.clamp(t.z, GARDEN.z0 + m, GARDEN.z1 - m);
  t.y = THREE.MathUtils.clamp(t.y, -0.3, GARDEN.wallH - 1.0);
  c.x = THREE.MathUtils.clamp(c.x, GARDEN.x0 + m, GARDEN.x1 - m);
  c.z = THREE.MathUtils.clamp(c.z, GARDEN.z0 + m, GARDEN.z1 - m);
  c.y = THREE.MathUtils.clamp(c.y, groundHeight(c.x, c.z) + 0.3, GARDEN.wallH - 0.35);
}

function resize() {
  const pr = Math.min(window.devicePixelRatio, 2);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  pond.setSize(Math.round(window.innerWidth * pr), Math.round(window.innerHeight * pr));
}
window.addEventListener('resize', resize);
resize();
const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (state.playing) {
    state.time += dt * 0.12;            // ~100 s from dawn to dusk
    if (state.time > 18.1) state.time = 5.9;
    $('tod').value = state.time;
    updateSun();
  }
  controls.update();
  confineCamera();
  rake.update(dt);
  sand.flush();
  sky.update(dt, scene);
  pond.render(scene, camera, sun, dt, {
    // no sun disc in the mirror (the water shader adds its own glint)
    onReflect: (on) => { sky.domeMat.uniforms.uDisc.value = on ? 0 : 1; },
  });
  requestAnimationFrame(frame);
}
frame();
document.body.classList.add('ready');

// exposed for debugging / automated checks
window.__garden = { renderer, scene, camera, sand, rake, stones, controls, state, updateSun, sky, pond };
