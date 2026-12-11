// The AI Director's face in 3D (Roly, 30 Nov 2026): a head made in Meshy, shown with three.js and moved by the
// Engine of the screen it is on. The same file in every Director, like avatar.js, which uses it.
//
// The head has no bones or face shapes, so its face moves in the vertex shader: the jaw turns open below the
// lips (the gap between the teeth goes dark as it opens), the mouth's corners lift or drop, the lips purse
// for "oo" and a whistle, and each brow lifts or knits. The eyes look about and blink in the fragment shader:
// the iris is drawn from a little to one side, and a lid of skin from just above the eye closes over it.
// The head turns, tilts and nods; it breathes when idle and glances about.
//
// It talks from the speech server's audio (Kokoro), from how loud the sound is now (a WebAudio analyser on
// the clip), with the mouth's shape from the spelling of the word being said; from the browser's voice, word
// by word; or mimed at a voice's pace when the screen has no voice.
//
//   createFace3D({ tier, base, onFail })  the same face API as avatar.js's createFace; onFail(): no WebGL, or
//                                        the head would not load (avatar.js then uses its pictures instead)
// Pictures and model: /avatar/man/head-full.glb (the table), head-mobile.glb (phones, the host),
// poster-full.webp / poster-mobile.webp (shown while it loads). three.js (only what the face needs, made with
// esbuild): /avatar/three-face.js.

// Each look, as the head and face it heads for (anything not given is 0, the head at rest: its own smile).
//   yaw, pitch, roll: the head (radians); jaw 0..1; smile -1..1 (the corners); purse 0..1 (round lips);
//   close 0..1 (lips together); browL, browR -1..1; furrow 0..1 (brows knit); gazeX, gazeY -1..1; lid 0..1.
const POSE = {
  idle: {},
  listening: { yaw: 0.06, pitch: -0.03, roll: 0.07, smile: 0.1, browL: 0.25, browR: 0.3, gazeY: 0.05, close: 0.15 },
  thinking: { yaw: 0.28, pitch: -0.16, roll: 0.09, smile: -0.45, purse: 0.3, close: 0.75, browL: 0.55, browR: 0.05, furrow: 0.15, gazeX: 0.75, gazeY: 0.8, lid: 0.1 },
  talking: { browL: 0.12, browR: 0.12 },
  surprised: { pitch: -0.08, jaw: 0.55, smile: -0.25, purse: 0.3, browL: 1, browR: 1, gazeY: 0.15 },
  alarmed: { yaw: -0.12, pitch: -0.05, roll: -0.04, jaw: 0.3, smile: -0.65, browL: 0.85, browR: 0.85, furrow: 0.2, gazeX: -0.4 },
  angry: { pitch: 0.14, smile: -0.9, close: 0.85, purse: -0.15, browL: -0.2, browR: -0.2, furrow: 1, gazeY: -0.1, lid: 0.25 },
  happy: { pitch: -0.04, roll: 0.05, jaw: 0.1, smile: 0.6, browL: 0.35, browR: 0.35, gazeY: 0.1, lid: 0.15 },
  facepalm: { yaw: -0.1, pitch: 0.2, roll: -0.06, smile: -0.75, close: 0.9, browL: -0.1, browR: 0.2, furrow: 0.5, gazeY: -0.6, lid: 0.95 },
  prayToGod: { pitch: -0.38, jaw: 0.06, smile: -0.55, close: 0.4, purse: 0.2, browL: 0.8, browR: 0.8, furrow: 0.3, gazeY: 1 },
  grimacing: { yaw: 0.05, pitch: 0.06, roll: 0.05, smile: -0.4, purse: -0.5, browL: 0.1, browR: -0.1, furrow: 0.8, lid: 0.45 },
  eyebrowRaised: { yaw: 0.12, pitch: 0.02, roll: -0.07, smile: -0.25, close: 0.7, purse: 0.1, browL: -0.25, browR: 1, gazeX: -0.3, lid: 0.1 },
  whistling: { yaw: 0.18, pitch: -0.12, roll: 0.05, jaw: 0.05, smile: -0.3, purse: 1, close: 0.85, browL: 0.45, browR: 0.45, gazeX: 0.6, gazeY: 0.7 },
  lookLeft: { yaw: -0.38, roll: -0.03, browL: 0.1, browR: 0.1, gazeX: -0.9 },
  lookRight: { yaw: 0.38, roll: 0.03, browL: 0.1, browR: 0.1, gazeX: 0.9 },
};
const KEYS = ['yaw', 'pitch', 'roll', 'jaw', 'smile', 'purse', 'close', 'browL', 'browR', 'furrow', 'gazeX', 'gazeY', 'lid'];
const MOOD_MS = 2800;

// The sounds of a word, from its spelling: how open the jaw is, and how round the lips are.
const PAIRS = { th: [0.25, 0], sh: [0.2, 0.5], ch: [0.25, 0.4], ng: [0.2, 0], ck: [0.25, 0], gh: [0.3, 0], wh: [0.2, 0.8], ph: [0.08, 0],
  oo: [0.3, 1], ou: [0.45, 0.8], ow: [0.5, 0.75], oa: [0.5, 0.6], oi: [0.45, 0.5], oy: [0.45, 0.5], ue: [0.3, 0.9], ui: [0.3, 0.7],
  ee: [0.3, 0], ea: [0.4, 0], ie: [0.45, 0], ei: [0.4, 0], ey: [0.35, 0], ay: [0.65, 0], ai: [0.6, 0], aw: [0.7, 0.4], au: [0.65, 0.4] };
const letter = (c) => ('mbp'.includes(c) ? [0, 0] : 'fv'.includes(c) ? [0.08, 0] : c === 'o' ? [0.5, 0.7] : c === 'u' ? [0.35, 0.8] : c === 'w' ? [0.2, 0.9]
  : c === 'a' ? [0.75, 0] : 'ei'.includes(c) ? [0.42, 0] : c === 'y' ? [0.35, 0] : 'rl'.includes(c) ? [0.3, 0.2] : [0.25, 0]);
export function sounds(word) {
  const raw = String(word || '');
  let w = raw.toLowerCase().replace(/[^a-z]/g, '');
  if (w.length > 3 && w.endsWith('e') && !/[aeiouy]e$/.test(w)) w = w.slice(0, -1);
  const out = [];
  for (let i = 0; i < w.length;) {
    let s = PAIRS[w.slice(i, i + 2)]; let n = 2;
    if (!s) { s = letter(w[i]); n = 1; }
    out.push(raw.includes('!') && s[0] > 0.5 ? [1, s[1]] : s);
    i += n;
  }
  return out.length ? out : [[0.4, 0]];
}
function wordTimes(text, seconds) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const weight = words.map((w) => w.replace(/[^\p{L}\p{N}]/gu, '').length + 1 + (/[.!?;:,]$/.test(w) ? 3 : 0));
  const total = weight.reduce((a, b) => a + b, 0);
  let t = 0;
  return words.map((w, i) => { const len = (weight[i] / total) * seconds; const seg = { word: w, start: t, end: t + len * 0.8 }; t += len; return seg; });
}
const sayTime = (text) => { const w = String(text || '').split(/\s+/).filter(Boolean).length; return Math.max(0.8, w / 2.6 + (String(text).match(/[.!?]/g) || []).length * 0.25); };
const reduced = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
const fxOn = () => !document.body.classList.contains('fx-off') && !reduced();

let glOk = null;
export function webglOk() {
  if (glOk !== null) return glOk;
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    glOk = !!gl;
    const lose = gl && gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
  } catch (e) { glOk = false; }
  return glOk;
}

// One AudioContext for the page, made and woken by a tap (browsers start it asleep until one).
let actx = null;
const routed = new WeakMap();
function audioContext() {
  try { if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = null; }
  return actx;
}
if (typeof document !== 'undefined') {
  const wake = () => { const c = audioContext(); if (c && c.state === 'suspended') c.resume().catch(() => {}); };
  for (const ev of ['pointerdown', 'touchend', 'keydown']) document.addEventListener(ev, wake, { capture: true, passive: true });
}
// An analyser on a speech clip's audio player: only once the context is running, or the clip would go silent.
function analyserFor(audio) {
  if (!audio) return null;
  if (routed.has(audio)) return routed.get(audio);
  const c = actx;
  if (!c || c.state !== 'running') return null;
  try {
    const src = c.createMediaElementSource(audio);
    const an = c.createAnalyser();
    an.fftSize = 512;
    an.smoothingTimeConstant = 0.35;
    src.connect(an); an.connect(c.destination);
    const out = { an, buf: new Float32Array(an.fftSize) };
    routed.set(audio, out);
    return out;
  } catch (e) { routed.set(audio, null); return null; }
}
function loudness(a) {
  a.an.getFloatTimeDomainData(a.buf);
  let sum = 0;
  for (let i = 0; i < a.buf.length; i++) sum += a.buf[i] * a.buf[i];
  return Math.sqrt(sum / a.buf.length);
}

// ---- the heads (Roly's Meshy models, 30 Nov 2026) ----------------------------------------------------------
// Each head's own landmarks, measured on a front view of its model (x right, y up, the face looking down +z):
// the middles of the eyes, how far the eyes' surface stands out (z), the middle of the closed mouth and half its
// width, each eye's half-size, the brows' height, and where the camera looks (its middle and how tall a view).
// The shaders work on the first head's (the man's) numbers; every other head is moved onto them (canon below).
// eyeOn: which eyes move and close (the pirate's patch does not); neck: where the jaw stops pulling, in y.
export const AVATARS = {
  man: { name: 'Smiling man', eyes: [[-0.172, 0.252], [0.162, 0.252]], eyeZ: 0.448, mouth: [-0.005, -0.12], mouthHalf: 0.17, eyeHalf: [0.075, 0.032], brow: 0.345, look: [0, 0.2], span: 1.594, pivot: [0, 0, 0] },
  bust: { name: 'Man in a hat', eyes: [[-0.059, 0.334], [0.174, 0.316]], eyeZ: 0.313, mouth: [0.039, 0.09], mouthHalf: 0.118, eyeHalf: [0.056, 0.022], brow: 0.405, look: [0.05, 0.25], span: 1.34, pivot: [0.05, 0.05, 0] },
  guardian: { name: 'Helmeted gorilla', eyes: [[-0.146, 0.1735], [0.1425, 0.1735]], eyeZ: 0.426, mouth: [0, -0.16], mouthHalf: 0.2, eyeHalf: [0.056, 0.022], brow: 0.25, look: [0, 0.16], span: 1.36, pivot: [0, -0.1, 0] },
  pirate: { name: 'Pirate', eyes: [[-0.118, 0.299], [0.135, 0.29]], eyeOn: [1, 0], eyeZ: 0.318, mouth: [0.01, 0.035], mouthHalf: 0.14, eyeHalf: [0.046, 0.021], brow: 0.36, look: [0, 0.24], span: 1.36, pivot: [0, 0, 0] },
  gorilla: { name: 'Gorilla in work pants', eyes: [[-0.05, 0.6875], [0.0425, 0.6875]], eyeZ: 0.114, mouth: [0, 0.58], mouthHalf: 0.0625, eyeHalf: [0.019, 0.009], brow: 0.705, neck: 0.5, look: [0, 0.67], span: 0.44, pivot: [0, 0.55, 0] },
  turtlebust: { name: 'Turtle warrior', eyes: [[-0.1675, 0.5525], [0.1675, 0.5575]], eyeZ: 0.53, mouth: [0, 0.345], mouthHalf: 0.12, eyeHalf: [0.03, 0.016], brow: 0.59, neck: 0.22, look: [0, 0.46], span: 1.15, pivot: [0, 0.3, 0] },
  turtle: { name: 'Turtle soldier', eyes: [[-0.073, 0.831], [0.071, 0.834]], eyeZ: 0.379, mouth: [0, 0.743], mouthHalf: 0.092, eyeHalf: [0.026, 0.017], brow: 0.86, neck: 0.66, look: [0, 0.775], span: 0.62, pivot: [0, 0.72, 0] },
};
export const AVATAR_IDS = Object.keys(AVATARS);
// Canon: a turn, a scale (x from the eyes' spacing, y from eyes to mouth) and a depth that put this head's eyes
// and mouth where the man's are. The shaders move the head in canon and put it back.
const MAN = { mid: [-0.005, 0.252], gap: 0.334, drop: 0.372, z: 0.448 };
function canon(a) {
  const [[lx, ly], [rx, ry]] = a.eyes;
  const mid = [(lx + rx) / 2, (ly + ry) / 2];
  const th = Math.atan2(ry - ly, rx - lx);
  const c = Math.cos(-th); const s = Math.sin(-th);
  const rel = [a.mouth[0] - mid[0], a.mouth[1] - mid[1]];
  const drop = -(s * rel[0] + c * rel[1]);
  const sx = MAN.gap / Math.hypot(rx - lx, ry - ly); const sy = MAN.drop / drop;
  const toY = (y) => (y - mid[1]) * sy + MAN.mid[1];
  // canon -> the model's own place (for reading the lids' colour)
  const back = (x, y) => { const u = (x - MAN.mid[0]) / sx; const v = (y - MAN.mid[1]) / sy; return [c * u + s * v + mid[0], -s * u + c * v + mid[1]]; };
  return {
    mid, rc: [c, s], scl: [sx, sy], eyeZ: a.eyeZ, mw: (a.mouthHalf * sx) / 0.17, browY: toY(a.brow),
    eyeH: [a.eyeHalf[0] * sx, a.eyeHalf[1] * sy], eyeOn: a.eyeOn || [1, 1], neck: a.neck == null ? -0.64 : toY(a.neck), back,
  };
}

// ---- the shaders' additions --------------------------------------------------------------------------
// Positions are the model's own (metres-ish, the face looking down +z): mouth at y -0.12, eyes at y 0.25.
const VERT_HEAD = `
uniform float uJaw, uSmile, uPurse, uBrowL, uBrowR, uFurrow, uClose, uEyeZ, uMW, uBrowY, uNeck;
uniform vec2 uMid, uRc, uScl;
varying vec3 vRest;
`;
const VERT_MOVE = `
// Into canon (the man's numbers), moved there, and back.
mat2 toC = mat2(uRc.x, uRc.y, -uRc.y, uRc.x);
mat2 fromC = mat2(uRc.x, -uRc.y, uRc.y, uRc.x);
vec3 p = vec3((toC * (position.xy - uMid)) * uScl + vec2(-0.005, 0.252), (position.z - uEyeZ) * uScl.x + 0.448);
vRest = p;
float front = smoothstep(-0.12, 0.2, p.z);
// The jaw: everything under the lips turns down about a hinge in front of the ears. Inside the mouth the
// change is sharp (between the teeth); out on the cheeks it spreads, so the skin stretches.
float mx = 1.0 - smoothstep(0.15, 0.27, abs(p.x) / uMW);
float yTop = mix(-0.02, -0.117, mx);
float yFull = mix(-0.30, -0.137, mx);
float wj = 1.0 - smoothstep(yFull, yTop, p.y);
wj *= front * (1.0 - smoothstep(0.36, 0.5, abs(p.x))) * smoothstep(uNeck, uNeck + 0.17, p.y);
// Lips together first (a closed mouth, m, b and p, a whistle): the smile's open band squeezes shut.
float band = exp(-(p.x * p.x / (0.022 * uMW * uMW) + pow(p.y + 0.12, 2.0) / 0.0022)) * front;
p.y += (-0.12 - p.y) * clamp(uClose, 0.0, 1.0) * 0.8 * band;
float ang = uJaw * 0.17 * wj;
vec3 q = p - vec3(0.0, 0.03, -0.12);
q = vec3(q.x, q.y * cos(ang) - q.z * sin(ang), q.y * sin(ang) + q.z * cos(ang));
p = q + vec3(0.0, 0.03, -0.12);
// The mouth: corners up (smile) or down; the lips pursed (in and forward) or drawn wide.
float sx = abs(p.x);
float corner = exp(-(pow(sx / uMW - 0.17, 2.0) / 0.0035 + pow(p.y + 0.11, 2.0) / 0.004)) * front;
p.y += uSmile * 0.028 * corner;
p.x += sign(p.x) * uSmile * 0.012 * corner;
float lips = exp(-(p.x * p.x / (0.03 * uMW * uMW) + pow(p.y + 0.125, 2.0) / 0.006)) * front;
p.x -= p.x * uPurse * 0.42 * lips;
p.z += max(uPurse, 0.0) * 0.035 * lips;
// The brows: each side lifts on its own; knitting draws them down and in.
float side = smoothstep(-0.04, 0.04, p.x);
float brow = exp(-pow(p.y - uBrowY, 2.0) / 0.0045) * smoothstep(0.03, 0.09, sx) * (1.0 - smoothstep(0.3, 0.42, sx)) * front;
float lift = mix(uBrowL, uBrowR, side);
p.y += lift * 0.032 * brow;
float inner = 1.0 - smoothstep(0.08, 0.26, sx);
p.y -= uFurrow * 0.024 * brow * (0.4 + 0.6 * inner);
p.x -= sign(p.x) * uFurrow * 0.014 * brow * inner;
vec3 transformed = vec3(fromC * ((p.xy - vec2(-0.005, 0.252)) / uScl) + uMid, (p.z - 0.448) / uScl.x + uEyeZ);
`;
const FRAG_HEAD = `
uniform vec2 uGaze, uEyeH, uEyeOn;
uniform float uMW;
uniform vec3 uLidL, uLidR;
uniform float uLid;
varying vec3 vRest;
`;
// Each eye: its middle and half-size in the model's x and y.
const FRAG_MAP = `
#ifdef USE_MAP
  vec2 uvNow = vMapUv;
  vec2 dX = dFdx(vRest.xy); vec2 dY = dFdy(vRest.xy);
  vec2 uX = dFdx(vMapUv); vec2 uY = dFdy(vMapUv);
  float det = dX.x * dY.y - dX.y * dY.x;
  mat2 J = mat2(0.0);
  if (abs(det) > 1e-12) {
    mat2 inv = mat2(dY.y, -dX.y, -dY.x, dX.x) / det;
    J = mat2(uX, uY) * inv;
  }
  vec4 col = texture2D(map, vMapUv);
  lidCover = 0.0;
  for (int i = 0; i < 2; i++) {
    vec2 c = i == 0 ? vec2(-0.172, 0.252) : vec2(0.162, 0.252);
    vec2 h = uEyeH;
    vec2 d = (vRest.xy - c) / h;
    float r = length(d);
    float inEye = (1.0 - smoothstep(0.7, 1.0, r)) * step(0.05, vRest.z);
    float lidMask = (1.0 - smoothstep(1.05, 1.35, r)) * step(0.05, vRest.z) * (i == 0 ? uEyeOn.x : uEyeOn.y);
    inEye *= i == 0 ? uEyeOn.x : uEyeOn.y;
    if (lidMask > 0.0) {
      vec2 shift = J * (uGaze * vec2(0.022, 0.011));
      vec4 eye = texture2D(map, vMapUv - shift);
      col = mix(col, eye, inEye);
      // The lid: from the top of the eye down to where it is closed now, skin from just above the eye.
      float lidY = 1.15 - uLid * 2.3;
      float under = smoothstep(lidY - 0.12, lidY + 0.12, d.y) * lidMask;
      // The lid's colour: the skin just above this eye (found when the head loaded), a little darker low down.
      vec4 skin = vec4((i == 0 ? uLidL : uLidR) * (0.86 + 0.14 * clamp(d.y * 0.5 + 0.5, 0.0, 1.0)), 1.0);
      float lash = (1.0 - smoothstep(0.0, 0.16, abs(d.y - lidY))) * step(0.02, uLid) * (1.0 - smoothstep(0.8, 1.1, abs(d.x)));
      col = mix(col, skin, under * step(0.02, uLid));
      lidCover = max(lidCover, under * step(0.02, uLid));
      col.rgb *= 1.0 - 0.55 * lash;
    }
  }
  // The open mouth: the stretched gap between the teeth is the dark inside of the mouth.
  {
    float ax = abs(vRest.x) / uMW;
    float mx = 1.0 - smoothstep(0.15, 0.27, ax);
    float wj = 1.0 - smoothstep(mix(-0.30, -0.137, mx), mix(-0.02, -0.117, mx), vRest.y);
    float gap = smoothstep(0.0, 0.08, wj) * (1.0 - smoothstep(0.92, 1.0, wj)) * (1.0 - smoothstep(0.13, 0.19, ax)) * step(-0.2, vRest.y) * step(0.1, vRest.z);
    col.rgb = mix(col.rgb, vec3(0.07, 0.02, 0.03), clamp(gap * smoothstep(0.0, 0.1, uJawF), 0.0, 0.96));
  }
  diffuseColor *= col;
#endif
`;

// The skin just above each eye, read from the head's own picture (where a ray from the front lands), for the
// lids when the eyes close. In linear colour, as the shader works.
function lidColours(T, model, uniforms, cn) {
  try {
    let map = null;
    model.traverse((o) => { if (o.isMesh && o.material.map) map = o.material.map; });
    const img = map && map.image;
    if (!img) return;
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
    model.updateMatrixWorld(true);
    const ray = new T.Raycaster();
    const lin = (v) => Math.pow(v / 255, 2.2);
    for (const [name, x] of [['uLidL', -0.172], ['uLidR', 0.162]]) {
      const sum = [0, 0, 0]; let n = 0;
      for (const [dx, dy] of [[-0.03, 0.04], [0, 0.042], [0.03, 0.04], [0, 0.05]]) {
        const [mx, my] = cn.back(x + dx, 0.252 + dy);
        ray.set(new T.Vector3(mx, my, 3), new T.Vector3(0, 0, -1));
        const hit = ray.intersectObject(model, true)[0];
        if (!hit || !hit.uv) continue;
        const u = hit.uv.x - Math.floor(hit.uv.x); const v = hit.uv.y - Math.floor(hit.uv.y);
        const px = g.getImageData(Math.min(c.width - 1, Math.floor(u * c.width)), Math.min(c.height - 1, Math.floor((map.flipY ? 1 - v : v) * c.height)), 1, 1).data;
        sum[0] += lin(px[0]); sum[1] += lin(px[1]); sum[2] += lin(px[2]); n += 1;
      }
      if (n) uniforms[name].value.set(sum[0] / n, sum[1] / n, sum[2] / n);
    }
  } catch (e) { /* the default skin tone stays */ }
}

export function createFace3D({ tier = 'mobile', base = '/avatar', onFail = null, avatar = 'man' } = {}) {
  let who = AVATARS[avatar] ? avatar : 'man';
  const el = document.createElement('div');
  el.className = 'dface dface3d idle';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `<img class="dface3d-poster" src="${base}/${who}/poster-${tier}.webp" alt="" draggable="false" decoding="async"><canvas class="dface3d-canvas"></canvas><div class="dface-ring"></div>`;
  const poster = el.querySelector('img');
  const canvas = el.querySelector('canvas');

  let state = 'idle'; let mood = ''; let thinking = false;
  let moodTimer = null; let listenTimer = null;
  let speech = null; // { text, audio, start, times, boundary, said }
  const now = Object.fromEntries(KEYS.map((k) => [k, 0]));
  const want = Object.fromEntries(KEYS.map((k) => [k, 0]));
  let blink = 0; let blinkAt = 2; let glance = null; let glanceAt = 12; let t0 = performance.now(); let clock = 0;
  let level = 0; // the voice's loudness, smoothed
  let three = null; // { renderer, scene, camera, head, uniforms }
  let raf = 0; let visible = true; let gone = false;

  function draw() { el.className = `dface dface3d ${state}${mood && state !== 'talking' ? ` mood m-${mood}` : ''}${three ? ' live' : ''}`; }
  function set(s) { state = s; draw(); }

  // ---- three.js: loaded once, when the face first goes on a screen; a new head swaps in (use) ----
  async function load() {
    if (!webglOk()) throw new Error('no WebGL');
    const T = await import(`${base}/three-face.js`);
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
    renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    const scene = new T.Scene();
    scene.add(new T.HemisphereLight(0xfff4ea, 0x3a3a48, 1.9));
    const key = new T.DirectionalLight(0xffffff, 1.35); key.position.set(0.9, 1.1, 2.4); scene.add(key);
    const rim = new T.DirectionalLight(0xbcd4ff, 0.6); rim.position.set(-2, 0.6, -1.5); scene.add(rim);
    const camera = new T.PerspectiveCamera(22, 1, 0.1, 50);
    const head = new T.Group();
    scene.add(head);
    const uniforms = {
      uLidL: { value: new T.Vector3(0.6, 0.38, 0.32) }, uLidR: { value: new T.Vector3(0.6, 0.38, 0.32) }, uClose: { value: 0 }, uJaw: { value: 0 }, uJawF: { value: 0 },
      uSmile: { value: 0 }, uPurse: { value: 0 }, uBrowL: { value: 0 }, uBrowR: { value: 0 }, uFurrow: { value: 0 }, uGaze: { value: new T.Vector2() }, uLid: { value: 0 },
      uMid: { value: new T.Vector2() }, uRc: { value: new T.Vector2(1, 0) }, uScl: { value: new T.Vector2(1, 1) }, uEyeZ: { value: 0.448 }, uMW: { value: 1 },
      uBrowY: { value: 0.345 }, uNeck: { value: -0.64 }, uEyeH: { value: new T.Vector2(0.075, 0.032) }, uEyeOn: { value: new T.Vector2(1, 1) },
    };
    three = { T, renderer, scene, camera, head, uniforms, model: null, id: null };
    await loadModel(who);
    fit();
    draw();
  }
  let swapping = null;
  async function loadModel(id) {
    const { T, renderer, scene, camera, head, uniforms } = three;
    const a = AVATARS[id];
    const gltf = await new T.GLTFLoader().loadAsync(`${base}/${id}/head-${tier}.glb`);
    if (gone) return;
    const cn = canon(a);
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      const m = o.material;
      m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, uniforms);
        sh.vertexShader = VERT_HEAD + sh.vertexShader.replace('#include <begin_vertex>', VERT_MOVE);
        // A closed lid is smooth: the eye's bumps in the normal map do not show through it.
        sh.fragmentShader = FRAG_HEAD.replace('uniform float uLid;', 'uniform float uLid, uJawF;\nfloat lidCover = 0.0;') + sh.fragmentShader.replace('#include <map_fragment>', FRAG_MAP)
          .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  normal = normalize(mix(normal, nonPerturbedNormal, lidCover));');
      };
      m.needsUpdate = true;
      o.frustumCulled = false;
    });
    // The old head goes (its geometry and pictures freed), the new one turns about its own neck.
    if (three.model) {
      head.remove(three.model);
      three.model.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); for (const k of ['map', 'normalMap']) if (o.material[k]) o.material[k].dispose(); o.material.dispose(); } });
    }
    head.rotation.set(0, 0, 0);
    head.position.set(a.pivot[0], a.pivot[1], a.pivot[2]);
    gltf.scene.position.set(-a.pivot[0], -a.pivot[1], -a.pivot[2]);
    head.add(gltf.scene);
    const u = uniforms;
    u.uMid.value.set(cn.mid[0], cn.mid[1]); u.uRc.value.set(cn.rc[0], cn.rc[1]); u.uScl.value.set(cn.scl[0], cn.scl[1]);
    u.uEyeZ.value = cn.eyeZ; u.uMW.value = cn.mw; u.uBrowY.value = cn.browY; u.uNeck.value = cn.neck;
    u.uEyeH.value.set(cn.eyeH[0], cn.eyeH[1]); u.uEyeOn.value.set(cn.eyeOn[0], cn.eyeOn[1]);
    scene.updateMatrixWorld(true);
    lidColours(T, gltf.scene, uniforms, cn);
    // The camera: the head's own middle and height of view (22 degrees).
    const dist = a.span / 2 / Math.tan((11 * Math.PI) / 180);
    camera.position.set(a.look[0], a.look[1] + a.span * 0.025, dist);
    camera.lookAt(a.look[0], a.look[1], 0);
    three.model = gltf.scene; three.id = id;
    renderer.compile(scene, camera);
  }
  // Another head: the poster now, the model when it has loaded (the old one talks until then).
  function use(id) {
    if (!AVATARS[id] || id === who) return;
    who = id;
    poster.src = `${base}/${id}/poster-${tier}.webp`;
    if (!three) return;
    const go = () => { if (who === three.id) return null; const want = who; return loadModel(want).catch((e) => console.warn('That head did not load:', e && e.message)); };
    swapping = (swapping || Promise.resolve()).then(go).then(() => { swapping = null; });
  }
  function fit() {
    if (!three) return;
    const r = el.getBoundingClientRect();
    const size = Math.max(16, Math.round(r.width || 96));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (three.size !== size || three.dpr !== dpr) {
      three.size = size; three.dpr = dpr;
      three.renderer.setPixelRatio(dpr);
      three.renderer.setSize(size, size, false);
    }
  }

  // ---- what the face is doing now -> the pose it is heading for ----
  function aim(dt) {
    const look = mood || (state === 'talking' ? 'talking' : state === 'thinking' ? 'thinking' : state === 'listening' ? 'listening' : glance || 'idle');
    const p = POSE[look] || POSE.idle;
    for (const k of KEYS) want[k] = p[k] || 0;
    const live = fxOn();
    // Alive: breathing, a slow sway, and while thinking a slow drift of the eyes.
    if (live) {
      want.pitch += Math.sin(clock * 0.9) * 0.015;
      want.yaw += Math.sin(clock * 0.37) * 0.03;
      want.roll += Math.sin(clock * 0.53) * 0.015;
      if (state === 'thinking' && !mood) { want.gazeX += Math.sin(clock * 0.8) * 0.25; want.yaw += Math.sin(clock * 0.45) * 0.08; }
    }
    // Talking: the jaw follows the voice (its loudness, the spelling's shapes); the head nods with it.
    if (state === 'talking' && speech) {
      const s = mouthNow();
      want.jaw = s[0];
      want.close = s[0] < 0.06 ? 0.9 : Math.max(0, 0.35 - s[0]) + s[1] * 0.5;
      want.purse = Math.max(want.purse, s[1] * 0.9);
      want.smile = 0.05 - s[1] * 0.3;
      want.pitch += level * 0.18 - 0.02;
      want.browL += level * 0.5; want.browR += level * 0.5;
      want.yaw += live ? Math.sin(clock * 1.7) * 0.05 : 0;
    }
    // Blinking: now and then, quick.
    if (live) {
      blinkAt -= dt;
      if (blinkAt <= 0) { blink = 0.16; blinkAt = 2.4 + Math.random() * 3.8; }
      // A glance when idle (or, now and then, a whistle).
      glanceAt -= dt;
      if (glanceAt <= 0) {
        if (state === 'idle' && !mood && !glance) { const r = Math.random(); glance = r < 0.18 ? 'whistling' : r < 0.59 ? 'lookLeft' : 'lookRight'; glanceAt = glance === 'whistling' ? 2.6 : 1.4; }
        else { glance = null; glanceAt = 9 + Math.random() * 14; }
      }
      if (state !== 'idle' && glance) { glance = null; glanceAt = 6; }
    } else { glance = null; }
    if (blink > 0) { blink -= dt; }
  }
  // The mouth now: [jaw 0..1, roundness 0..1].
  function mouthNow() {
    const sp = speech;
    const a = sp.audio;
    const t = a && !a.paused && Number.isFinite(a.currentTime) ? a.currentTime : (performance.now() - sp.start) / 1000;
    if (a && Number.isFinite(a.duration) && a.duration > 0 && !sp.timed) { sp.times = wordTimes(sp.text, a.duration); sp.timed = true; }
    let shape = [0.05, 0];
    if (sp.boundary) {
      const w = sp.said; const n = performance.now();
      if (w && n < w.till) shape = w.shapes[Math.min(w.shapes.length - 1, Math.floor(((n - w.from) / (w.till - w.from)) * w.shapes.length))];
    } else {
      const seg = sp.times.find((s) => t >= s.start && t < s.end);
      if (seg) { seg.shapes = seg.shapes || sounds(seg.word); shape = seg.shapes[Math.min(seg.shapes.length - 1, Math.floor(((t - seg.start) / (seg.end - seg.start)) * seg.shapes.length))]; }
      else if (!a && t > (sp.times.length ? sp.times[sp.times.length - 1].end + 0.3 : 0)) { speech = null; afterSpeech(); return [0, 0]; }
    }
    // The real voice: how loud it is now opens the jaw; the spelling still closes it for m, b and p.
    const an = analyserFor(a);
    if (an && a && !a.paused) {
      const v = Math.min(1, loudness(an) * 7);
      level += (v - level) * 0.5;
      return [Math.min(1, level * (shape[0] === 0 ? 0.25 : 0.55 + shape[0] * 0.6)), shape[1]];
    }
    level += ((shape[0] > 0.1 ? 0.5 : 0.1) - level) * 0.2;
    return shape;
  }

  // ---- each frame ----
  function frame() {
    raf = 0;
    if (gone) return;
    const n = performance.now();
    const dt = Math.min(0.1, (n - t0) / 1000); t0 = n; clock += dt;
    aim(dt);
    // Ease toward the pose: the mouth fast, the head slower.
    for (const k of KEYS) {
      const rate = k === 'jaw' || k === 'purse' || k === 'close' ? 22 : k === 'gazeX' || k === 'gazeY' ? 9 : k === 'lid' ? 14 : 5.5;
      now[k] += (want[k] - now[k]) * Math.min(1, dt * rate);
    }
    if (three && visible) {
      fit();
      const u = three.uniforms;
      u.uJaw.value = now.jaw; u.uJawF.value = now.jaw;
      u.uSmile.value = now.smile; u.uPurse.value = now.purse; u.uClose.value = now.close;
      u.uBrowL.value = now.browL; u.uBrowR.value = now.browR; u.uFurrow.value = now.furrow;
      u.uGaze.value.set(now.gazeX, now.gazeY);
      u.uLid.value = Math.max(Math.min(1, Math.max(0, now.lid)), blink > 0 ? 1 : 0);
      three.head.rotation.set(now.pitch, now.yaw, now.roll, 'YXZ');
      three.renderer.render(three.scene, three.camera);
    }
    raf = requestAnimationFrame(frame);
  }
  function start() { if (!raf && !gone) { t0 = performance.now(); raf = requestAnimationFrame(frame); } }
  document.addEventListener('visibilitychange', () => { visible = !document.hidden; if (visible) start(); });
  try { new IntersectionObserver((es) => { visible = es.some((e) => e.isIntersecting) && !document.hidden; if (visible) start(); }).observe(el); } catch (e) { /* always on */ }

  let loading = null;
  function ensure() {
    if (loading) return;
    loading = load().then(() => { poster.classList.add('gone'); start(); }, (e) => { console.warn('The 3D face did not load:', e && e.message); if (onFail) onFail(); });
  }

  // ---- talking, thinking, moods: the same as the pictures' face (avatar.js) ----
  function afterSpeech() {
    clearTimeout(listenTimer);
    set(thinking ? 'thinking' : 'listening');
    if (!thinking) listenTimer = setTimeout(() => { if (state === 'listening') set('idle'); }, 9000);
  }
  function speak(text, { audio = null } = {}) {
    clearTimeout(listenTimer);
    mood = ''; clearTimeout(moodTimer);
    speech = { text, audio, start: performance.now(), times: wordTimes(text, sayTime(text)), boundary: false, said: null };
    if (audio) { audioContext(); analyserFor(audio); }
    set('talking'); start();
  }
  function word(len = 4, from = -1) {
    if (!speech) speak('');
    speech.boundary = true;
    const text = from >= 0 ? (speech.text.slice(from).match(/^\S+/) || [''])[0] : '';
    const t = performance.now();
    speech.said = { from: t, till: t + Math.min(520, 90 + (text.length || len) * 55), shapes: text ? sounds(text) : [[0.4, 0], [0.7, 0], [0.25, 0]].slice(0, Math.max(1, Math.min(3, Math.round(len / 2)))) };
  }
  function quiet() { speech = null; level = 0; afterSpeech(); }
  function mime(text) { speak(text); }
  function think(on) {
    thinking = !!on;
    if (state === 'talking') return;
    if (thinking) { clearTimeout(listenTimer); set('thinking'); } else if (state === 'thinking') set('listening');
    if (!thinking && state === 'listening') { clearTimeout(listenTimer); listenTimer = setTimeout(() => { if (state === 'listening') set('idle'); }, 9000); }
  }
  return {
    el,
    three3d: true,
    place(slot) { if (slot && el.parentNode !== slot) slot.appendChild(el); if (slot) { ensure(); start(); } },
    think, speak, word, quiet, mime, set, use,
    get avatar() { return who; },
    react(texts, moodOf) {
      let m = '';
      for (const t of [].concat(texts || [])) { const x = moodOf ? moodOf(t) : ''; if (x) { m = x; break; } }
      if (!m || state === 'talking') return '';
      mood = m; draw();
      clearTimeout(moodTimer);
      moodTimer = setTimeout(() => { mood = ''; draw(); }, MOOD_MS);
      return m;
    },
    get state() { return mood || state; },
    destroy() { gone = true; if (raf) cancelAnimationFrame(raf); clearTimeout(moodTimer); clearTimeout(listenTimer); if (three) { three.renderer.dispose(); three.renderer.forceContextLoss(); } el.remove(); },
  };
}
