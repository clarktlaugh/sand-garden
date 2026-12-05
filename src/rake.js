import * as THREE from 'three';
import { makeWoodMaterial } from './materials.js';

// A traditional wooden gravel rake whose head trails the pointer on a rigid
// handle (tractrix), so curves come out naturally smooth.
export class Rake {
  constructor(scene, sand) {
    this.sand = sand;
    this.group = new THREE.Group();
    this.headPivot = new THREE.Group();
    this.group.add(this.headPivot);
    scene.add(this.group);
    this.woodHead = makeWoodMaterial({ axis: 'x', weather: 0.25, tint: '#9a8064', dark: '#5a4532' });
    this.woodHandle = makeWoodMaterial({ axis: 'y', weather: 0.15, tint: '#a8916f', dark: '#6b5641' });
    this.tines = 7;
    this.L = 0.24;              // distance from grip (cursor) to head
    this.head = new THREE.Vector2(0, 0);
    this.dir = new THREE.Vector2(0, 1);
    this.grip = null;
    this.v = 0;
    this.lift = 0.08;
    this.pressed = false;
    this.mode = 0;              // 0 = tines, 1 = flat back (smoothing)
    this.visible = false;
    this.build();
  }

  build() {
    this.headPivot.clear();
    const s = this.sand.spacing;
    const n = this.tines;
    const width = n * s;
    const toothLen = 0.055;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(width + 0.03, 0.045, 0.032, 8, 2, 2), this.woodHead);
    bar.position.y = toothLen + 0.022;
    bar.castShadow = true;
    this.headPivot.add(bar);
    const toothGeo = new THREE.CylinderGeometry(0.011, 0.004, toothLen, 6, 1);
    toothGeo.translate(0, toothLen / 2 + 0.002, 0);
    for (let i = 0; i < n; i++) {
      const t = new THREE.Mesh(toothGeo, this.woodHead);
      t.position.x = (i - (n - 1) / 2) * s;
      t.castShadow = true;
      this.headPivot.add(t);
    }
    // handle: rises toward the puller (local +z)
    const hl = 1.7;
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.017, hl, 12), this.woodHandle);
    const ang = 0.62; // from vertical
    handle.position.set(0, toothLen + 0.03 + Math.cos(ang) * hl / 2, Math.sin(ang) * hl / 2 + 0.01);
    handle.rotation.x = ang;
    handle.castShadow = true;
    this.headPivot.add(handle);
    // socket brace
    const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.09, 12), this.woodHead);
    brace.position.set(0, toothLen + 0.07, 0.02);
    brace.rotation.x = ang;
    this.headPivot.add(brace);
  }

  setTines(n) { this.tines = n; this.sand.setRake({ tines: n }); this.build(); }
  setMode(m) { this.mode = m; this.sand.setRake({ mode: m }); }
  setVisible(v) { this.visible = v; this.group.visible = v; }

  pose() {
    return { x: this.head.x, z: this.head.y, px: -this.dir.y, pz: this.dir.x, v: this.v };
  }

  // Move the grip to (x, z); while pressed, rake the swept area.
  moveTo(x, z) {
    if (!this.grip) {
      this.grip = new THREE.Vector2(x, z);
      this.head.set(x - this.dir.x * this.L, z - this.dir.y * this.L);
      return;
    }
    const gx0 = this.grip.x, gz0 = this.grip.y;
    const dist = Math.hypot(x - gx0, z - gz0);
    const steps = Math.max(1, Math.ceil(dist / 0.004));
    const half = this.tines * this.sand.spacing * 0.5 + this.sand.spacing * 0.6;
    let prev = this.pose();
    for (let i = 1; i <= steps; i++) {
      const gx = gx0 + (x - gx0) * (i / steps), gz = gz0 + (z - gz0) * (i / steps);
      let vx = gx - this.head.x, vz = gz - this.head.y;
      const len = Math.hypot(vx, vz);
      if (len > 1e-6) { this.dir.set(vx / len, vz / len); }
      const nx = gx - this.dir.x * this.L, nz = gz - this.dir.y * this.L;
      this.v += Math.hypot(nx - this.head.x, nz - this.head.y);
      this.head.set(nx, nz);
      const cur = this.pose();
      if (this.pressed && this.liftAmt < 0.02) this.sand.addQuad(prev, cur, half);
      prev = cur;
    }
    this.grip.set(x, z);
  }

  update(dt) {
    const target = this.pressed ? 0 : this.lift;
    this.liftAmt = this.liftAmt ?? this.lift;
    this.liftAmt += (target - this.liftAmt) * Math.min(1, dt * 18);
    if (this.pressed && this.liftAmt < 0.02) this.liftAmt = 0;
    this.group.position.set(this.head.x, this.liftAmt - (this.pressed ? this.sand.grooveDepth * 0.8 : 0), this.head.y);
    this.group.rotation.y = Math.atan2(this.dir.x, this.dir.y);
    // flat-back smoothing: tip the head so the back of the bar drags
    this.headPivot.rotation.x = this.mode === 1 ? -1.1 : 0;
    this.headPivot.position.y = this.mode === 1 ? 0.02 : 0;
  }
}
