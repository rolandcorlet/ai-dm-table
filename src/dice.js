// 3D physics dice. Three.js draws them, Rapier (WASM) simulates them.
//
// Fairness + sync trick: the person rolling picks the values with crypto randomness and broadcasts them
// along with a physics seed. Every screen simulates the throw from that seed, sees which face lands up,
// then swaps the numbers on that die so the landed face shows the agreed value. So every screen shows a real,
// physically simulated tumble, and every screen agrees on the result, even if floating point differs.
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

let rapierReady;
export function initPhysics() {
  rapierReady ??= RAPIER.init();
  return rapierReady;
}

export const DIE_TYPES = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100'];

// ---------- geometry ----------
const key3 = (v) => `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;

function polysFromThree(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.attributes.position;
  const verts = [];
  const vIndex = new Map();
  const idx = (v) => {
    const k = key3(v);
    if (!vIndex.has(k)) { vIndex.set(k, verts.length); verts.push(v.clone()); }
    return vIndex.get(k);
  };
  const groups = new Map();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
    const k = key3(n);
    if (!groups.has(k)) groups.set(k, new Set());
    const s = groups.get(k);
    s.add(idx(a)); s.add(idx(b)); s.add(idx(c));
  }
  return { verts, faces: [...groups.values()].map((s) => [...s]) };
}

function d10Polys() {
  // Pentagonal trapezohedron. Pole height chosen so each kite face is exactly planar.
  const e = 0.105, c = Math.cos(Math.PI / 5);
  const h = (e * (1 + c)) / (1 - c);
  const verts = [new THREE.Vector3(0, h, 0), new THREE.Vector3(0, -h, 0)];
  for (let i = 0; i < 10; i++) {
    const t = (i * Math.PI) / 5;
    verts.push(new THREE.Vector3(Math.cos(t), i % 2 ? -e : e, Math.sin(t)));
  }
  const ring = (i) => 2 + (i % 10);
  const faces = [];
  for (let k = 0; k < 5; k++) faces.push([0, ring(2 * k), ring(2 * k + 1), ring(2 * k + 2)]);
  for (let k = 0; k < 5; k++) faces.push([1, ring(2 * k + 1), ring(2 * k + 2), ring(2 * k + 3)]);
  return { verts, faces };
}

function finishDef(polys, radius) {
  const { verts, faces } = polys;
  let maxR = 0;
  for (const v of verts) maxR = Math.max(maxR, v.length());
  verts.forEach((v) => v.multiplyScalar(radius / maxR));
  const outFaces = faces.map((f) => {
    const center = new THREE.Vector3();
    f.forEach((i) => center.add(verts[i]));
    center.divideScalar(f.length);
    const normal = center.clone().normalize();
    // exact plane normal from first three points
    const n2 = new THREE.Vector3().subVectors(verts[f[1]], verts[f[0]]).cross(new THREE.Vector3().subVectors(verts[f[2]], verts[f[0]])).normalize();
    if (n2.dot(center) < 0) n2.negate();
    normal.copy(n2);
    // sort polygon vertices counter-clockwise around the outward normal
    const u = new THREE.Vector3().subVectors(verts[f[0]], center).normalize();
    const w = new THREE.Vector3().crossVectors(normal, u);
    const sorted = [...f].sort((i, j) => {
      const di = verts[i].clone().sub(center), dj = verts[j].clone().sub(center);
      return Math.atan2(di.dot(w), di.dot(u)) - Math.atan2(dj.dot(w), dj.dot(u));
    });
    let inr = Infinity;
    for (let k = 0; k < sorted.length; k++) {
      const p = verts[sorted[k]], q = verts[sorted[(k + 1) % sorted.length]];
      const mid = p.clone().add(q).multiplyScalar(0.5);
      inr = Math.min(inr, mid.distanceTo(center));
    }
    return { idx: sorted, center, normal, inradius: inr };
  });
  return { verts, faces: outFaces };
}

const range = (a, b, step = 1) => { const r = []; for (let v = a; v <= b; v += step) r.push(v); return r; };

let DEFS;
function defs() {
  if (DEFS) return DEFS;
  DEFS = {
    d4: { ...finishDef(polysFromThree(new THREE.TetrahedronGeometry(1)), 1.25), mode: 'vertex', values: range(1, 4) },
    d6: { ...finishDef(polysFromThree(new THREE.BoxGeometry(1, 1, 1)), 1.05), mode: 'face', values: range(1, 6) },
    d8: { ...finishDef(polysFromThree(new THREE.OctahedronGeometry(1)), 1.15), mode: 'face', values: range(1, 8) },
    d10: { ...finishDef(d10Polys(), 1.1), mode: 'face', values: range(1, 10) },
    d10x: { ...finishDef(d10Polys(), 1.1), mode: 'face', values: range(0, 90, 10) },
    d12: { ...finishDef(polysFromThree(new THREE.DodecahedronGeometry(1)), 1.2), mode: 'face', values: range(1, 12) },
    d20: { ...finishDef(polysFromThree(new THREE.IcosahedronGeometry(1)), 1.25), mode: 'face', values: range(1, 20) },
  };
  return DEFS;
}

export function labelFor(type, v) {
  if (type === 'd10') return v === 10 ? '0' : String(v);
  if (type === 'd10x') return v === 0 ? '00' : String(v);
  return String(v);
}

// ---------- labels ----------
const texCache = new Map();
function labelTexture(text, ink, underline) {
  const k = `${text}|${ink}|${underline}`;
  if (texCache.has(k)) return texCache.get(k);
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  const size = text.length >= 2 ? 64 : 84;
  g.font = `700 ${size}px Georgia, "Times New Roman", serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 6;
  g.strokeStyle = ink === '#ffffff' ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.5)';
  g.strokeText(text, 64, 68);
  g.fillStyle = ink;
  g.fillText(text, 64, 68);
  if (underline) { g.fillRect(40, 106, 48, 7); }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  texCache.set(k, tex);
  return tex;
}

function inkFor(color) {
  const n = parseInt(String(color).replace('#', ''), 16);
  const l = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; // perceived brightness
  return l > 0.6 ? '#1a1410' : '#ffffff';
}

function placePlane(mesh, pos, normal, up) {
  const z = normal.clone().normalize();
  const y = up.clone().sub(z.clone().multiplyScalar(up.dot(z))).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  mesh.position.copy(pos).addScaledVector(z, 0.004);
}

function buildMesh(type, color, slotValues) {
  const def = defs()[type];
  const group = new THREE.Group();
  const pos = [];
  for (const f of def.faces) {
    for (let k = 1; k < f.idx.length - 1; k++) {
      for (const i of [f.idx[0], f.idx[k], f.idx[k + 1]]) pos.push(def.verts[i].x, def.verts[i].y, def.verts[i].z);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  const mats = [];
  const body = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.32, metalness: 0.08, flatShading: true, transparent: true }));
  body.castShadow = true;
  mats.push(body.material);
  group.add(body);
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 10), new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25 }));
  mats.push(edges.material);
  group.add(edges);

  const ink = inkFor(color);
  const textured = (text, size) => {
    const underline = (text === '6' || text === '9') && type !== 'd6';
    const m = new THREE.MeshBasicMaterial({ map: labelTexture(text, ink, underline), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    mats.push(m);
    return new THREE.Mesh(new THREE.PlaneGeometry(size, size), m);
  };

  if (def.mode === 'face') {
    def.faces.forEach((f, i) => {
      const plane = textured(labelFor(type, slotValues[i]), f.inradius * (type === 'd10' || type === 'd10x' ? 1.35 : 1.45));
      // d10 numbers read with their top toward the pole; others toward first vertex
      const up = type.startsWith('d10') ? def.verts[f.idx[0]].clone().sub(f.center) : def.verts[f.idx[0]].clone().sub(f.center);
      placePlane(plane, f.center, f.normal, up);
      if (type.startsWith('d10')) plane.position.addScaledVector(up.normalize(), f.inradius * 0.25);
      group.add(plane);
    });
  } else {
    // d4: each face shows the value of each of its corners, near that corner. Result = top vertex.
    def.faces.forEach((f) => {
      for (const vi of f.idx) {
        const v = def.verts[vi];
        const dir = v.clone().sub(f.center);
        const plane = textured(labelFor(type, slotValues[vi]), f.inradius * 0.85);
        placePlane(plane, f.center.clone().addScaledVector(dir, 0.52), f.normal, dir);
        group.add(plane);
      }
    });
  }
  return { group, mats };
}

function slotUp(type, q) {
  const def = defs()[type];
  let best = -1, bestY = -Infinity;
  const tmp = new THREE.Vector3();
  if (def.mode === 'face') {
    def.faces.forEach((f, i) => { const y = tmp.copy(f.normal).applyQuaternion(q).y; if (y > bestY) { bestY = y; best = i; } });
  } else {
    def.verts.forEach((v, i) => { const y = tmp.copy(v).applyQuaternion(q).y; if (y > bestY) { bestY = y; best = i; } });
  }
  return best;
}

// ---------- rolling helpers (sender side) ----------
export function randInt(n) {
  const a = new Uint32Array(1);
  const lim = Math.floor(0xffffffff / n) * n;
  do crypto.getRandomValues(a); while (a[0] >= lim);
  return a[0] % n;
}

/** pool: {d4:2, d20:1,...}; returns dice list + total */
export function makeRoll(pool, mod = 0) {
  const dice = [];
  let total = 0;
  const parts = [];
  for (const t of DIE_TYPES) {
    const n = pool[t] || 0;
    for (let i = 0; i < n; i++) {
      if (t === 'd100') {
        const tens = randInt(10) * 10, ones = randInt(10) + 1;
        dice.push({ type: 'd10x', value: tens }, { type: 'd10', value: ones });
        const v = tens + (ones % 10) || 100;
        total += v; parts.push(v);
      } else {
        const sides = Number(t.slice(1));
        const v = randInt(sides) + 1;
        dice.push({ type: t, value: v });
        total += v; parts.push(v);
      }
    }
  }
  return { dice, parts, total: total + mod, mod, seed: randInt(2 ** 31) };
}

export function describePool(pool, mod) {
  const s = DIE_TYPES.filter((t) => pool[t]).map((t) => `${pool[t]}${t}`).join(' + ');
  return s + (mod ? (mod > 0 ? ` + ${mod}` : ` − ${-mod}`) : '');
}

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- physics ----------
function simulate(dice, seed, halfW, halfD) {
  const rnd = mulberry32(seed);
  const world = new RAPIER.World({ x: 0, y: -60, z: 0 });
  world.createCollider(RAPIER.ColliderDesc.cuboid(200, 1, 200).setTranslation(0, -1, 0).setFriction(0.7).setRestitution(0.25));
  const wall = (x, z, hx, hz) => world.createCollider(RAPIER.ColliderDesc.cuboid(hx, 30, hz).setTranslation(x, 30, z).setFriction(0.3).setRestitution(0.5));
  wall(-halfW - 1, 0, 1, halfD + 2); wall(halfW + 1, 0, 1, halfD + 2);
  wall(0, -halfD - 1, halfW + 2, 1); wall(0, halfD + 1, halfW + 2, 1);

  // throw in from a random side toward the middle
  const side = Math.floor(rnd() * 4);
  const bodies = dice.map((d, i) => {
    const def = defs()[d.type];
    const along = (rnd() - 0.5) * 0.6;
    const inset = 1.6 + (i % 3) * 1.3;
    let x, z, vx, vz;
    const speed = 22 + rnd() * 14;
    if (side === 0) { x = -halfW + inset; z = along * halfD * 2; vx = speed; vz = (rnd() - 0.5) * 12; }
    else if (side === 1) { x = halfW - inset; z = along * halfD * 2; vx = -speed; vz = (rnd() - 0.5) * 12; }
    else if (side === 2) { z = -halfD + inset; x = along * halfW * 2; vz = speed; vx = (rnd() - 0.5) * 12; }
    else { z = halfD - inset; x = along * halfW * 2; vz = -speed; vx = (rnd() - 0.5) * 12; }
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd() * 6.28, rnd() * 6.28, rnd() * 6.28));
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, 3 + i * 0.9 + rnd() * 2, z)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
        .setLinvel(vx, 2 + rnd() * 6, vz)
        .setAngvel({ x: (rnd() - 0.5) * 40, y: (rnd() - 0.5) * 40, z: (rnd() - 0.5) * 40 })
        .setLinearDamping(0.15).setAngularDamping(0.25).setCanSleep(true),
    );
    const pts = new Float32Array(def.verts.flatMap((v) => [v.x, v.y, v.z]));
    world.createCollider(RAPIER.ColliderDesc.convexHull(pts).setDensity(1.2).setFriction(0.55).setRestitution(0.32), body);
    return body;
  });

  const frames = dice.map(() => []);
  let still = 0;
  for (let step = 0; step < 900; step++) {
    world.step();
    let moving = false;
    bodies.forEach((b, i) => {
      const t = b.translation(), r = b.rotation();
      frames[i].push(t.x, t.y, t.z, r.x, r.y, r.z, r.w);
      const lv = b.linvel(), av = b.angvel();
      if (!b.isSleeping() && Math.hypot(lv.x, lv.y, lv.z) + Math.hypot(av.x, av.y, av.z) > 0.08) moving = true;
    });
    still = moving ? 0 : still + 1;
    if (still > 20) break;
  }
  world.free();
  return frames.map((f) => new Float32Array(f));
}

// ---------- stage ----------
export class DiceStage {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.className = 'dice-canvas';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 1, 400);
    this.camera.up.set(0, 0, -1);
    this.scene.add(new THREE.HemisphereLight(0xfff4e0, 0x3a2a1a, 1.4));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(-12, 30, 10);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera; sc.left = sc.bottom = -30; sc.right = sc.top = 30; sc.near = 1; sc.far = 80;
    sun.shadow.radius = 4;
    this.scene.add(sun);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.ShadowMaterial({ opacity: 0.38 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    this.active = [];
    this.running = false;
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
  }

  resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    const shortUnits = Math.min(w, h) < 520 ? 17 : 19; // dice look bigger on phones
    const halfShort = shortUnits / 2;
    const halfVert = w >= h ? halfShort : halfShort / this.camera.aspect;
    const dist = halfVert / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    this.camera.position.set(0, dist, 0);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();
    this.halfD = halfVert;
    this.halfW = halfVert * this.camera.aspect;
    this.renderer.render(this.scene, this.camera);
  }

  /** roll: {dice:[{type,value}], seed, color}. Resolves when dice settle. */
  async roll(roll) {
    await initPhysics();
    const frames = simulate(roll.dice, roll.seed, this.halfW - 1.4, this.halfD - 1.4);
    const set = { items: [], start: performance.now(), done: false, fadeAt: 0 };
    roll.dice.forEach((d, i) => {
      const def = defs()[d.type];
      const f = frames[i];
      const n = f.length / 7;
      const q = new THREE.Quaternion(f[(n - 1) * 7 + 3], f[(n - 1) * 7 + 4], f[(n - 1) * 7 + 5], f[(n - 1) * 7 + 6]);
      const landed = slotUp(d.type, q);
      const slots = [...def.values];
      const want = slots.indexOf(d.value);
      [slots[landed], slots[want]] = [slots[want], slots[landed]];
      const { group, mats } = buildMesh(d.type, roll.color || '#b3261e', slots);
      this.scene.add(group);
      set.items.push({ group, mats, frames: f, n });
    });
    // The result is known already; don't let it wait on animation frames, which browsers pause
    // in background tabs and on sleeping phones. Settle on a timer; the animation just catches up.
    const settleMs = (Math.max(...set.items.map((it) => it.n)) / 60) * 1000;
    if (document.hidden) set.start -= settleMs; // nobody's watching: jump straight to where the dice landed
    this.active.push(set);
    this.loop();
    return new Promise((res) => {
      set.resolve = res;
      setTimeout(() => { if (!set.done) { set.done = true; set.fadeAt = performance.now() + 4500; res(); } }, document.hidden ? 0 : settleMs + 50);
    });
  }

  loop() {
    if (this.running) return;
    this.running = true;
    const tick = () => {
      const now = performance.now();
      for (const set of this.active) {
        const fi = Math.floor(((now - set.start) / 1000) * 60);
        let settled = true;
        for (const it of set.items) {
          const k = Math.min(fi, it.n - 1) * 7, f = it.frames;
          it.group.position.set(f[k], f[k + 1], f[k + 2]);
          it.group.quaternion.set(f[k + 3], f[k + 4], f[k + 5], f[k + 6]);
          if (fi < it.n - 1) settled = false;
        }
        if (settled && !set.done) { set.done = true; set.fadeAt = now + 4500; set.resolve?.(); }
        if (set.done && now > set.fadeAt) {
          const a = Math.max(0, 1 - (now - set.fadeAt) / 700);
          for (const it of set.items) it.mats.forEach((m) => { m.opacity = a * (m.userData.base ??= m.opacity); });
          if (a === 0) set.dead = true;
        }
      }
      for (const set of this.active.filter((s) => s.dead)) {
        for (const it of set.items) {
          this.scene.remove(it.group);
          it.group.traverse((o) => { o.geometry?.dispose(); });
          it.mats.forEach((m) => m.dispose());
        }
      }
      this.active = this.active.filter((s) => !s.dead);
      this.renderer.render(this.scene, this.camera);
      if (this.active.length) requestAnimationFrame(tick);
      else this.running = false;
    };
    requestAnimationFrame(tick);
  }

  clear() { for (const s of this.active) { s.done = true; s.fadeAt = 0; s.resolve?.(); } }
}
