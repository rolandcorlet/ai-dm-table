// Battle map with fog of war. The DM paints fog away (or back) with a brush; changes stream to every player.
export const GW = 48, GH = 32, TILE = 32, MW = GW * TILE, MH = GH * TILE;

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- procedural dungeon ----------
function generateDungeon(seed) {
  const rnd = mulberry32(seed);
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const tiles = new Uint8Array(GW * GH); // 0 rock, 1 room, 2 corridor
  const rooms = [];
  for (let tries = 0; tries < 200 && rooms.length < 11; tries++) {
    const w = ri(4, 10), h = ri(4, 7);
    const x = ri(1, GW - w - 2), y = ri(1, GH - h - 2);
    if (rooms.some((r) => x < r.x + r.w + 2 && x + w + 2 > r.x && y < r.y + r.h + 2 && y + h + 2 > r.y)) continue;
    rooms.push({ x, y, w, h, cx: x + (w >> 1), cy: y + (h >> 1) });
  }
  for (const r of rooms) for (let j = r.y; j < r.y + r.h; j++) for (let i = r.x; i < r.x + r.w; i++) tiles[j * GW + i] = 1;
  const carve = (i, j) => { if (tiles[j * GW + i] === 0) tiles[j * GW + i] = 2; };
  const connect = (a, b) => {
    let { cx: x, cy: y } = a;
    const horizFirst = rnd() < 0.5;
    const stepX = () => { while (x !== b.cx) { carve(x, y); x += Math.sign(b.cx - x); } };
    const stepY = () => { while (y !== b.cy) { carve(x, y); y += Math.sign(b.cy - y); } };
    if (horizFirst) { stepX(); stepY(); } else { stepY(); stepX(); }
  };
  const order = [...rooms].sort((a, b) => a.cx - b.cx);
  for (let k = 1; k < order.length; k++) connect(order[k - 1], order[k]);
  for (let k = 0; k < 2 && order.length > 3; k++) connect(order[ri(0, order.length - 1)], order[ri(0, order.length - 1)]);
  return { tiles, rooms, rnd };
}

function drawDungeon(g, seed) {
  const { tiles, rooms, rnd } = generateDungeon(seed);
  const floor = (i, j) => i >= 0 && j >= 0 && i < GW && j < GH && tiles[j * GW + i] > 0;
  // rock background
  g.fillStyle = '#17130f';
  g.fillRect(0, 0, MW, MH);
  for (let k = 0; k < 2600; k++) {
    g.fillStyle = `rgba(${rnd() < 0.5 ? '255,240,210' : '0,0,0'},${0.03 + rnd() * 0.05})`;
    const s = 2 + rnd() * 6;
    g.fillRect(rnd() * MW, rnd() * MH, s, s);
  }
  // floor shadow halo
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.9)';
  g.shadowBlur = 24;
  g.fillStyle = '#2a2118';
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) if (floor(i, j)) g.fillRect(i * TILE - 6, j * TILE - 6, TILE + 12, TILE + 12);
  g.restore();
  // floor tiles
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    if (!floor(i, j)) continue;
    const corridor = tiles[j * GW + i] === 2;
    const base = corridor ? [176, 160, 128] : [201, 182, 142];
    const v = (rnd() - 0.5) * 18;
    g.fillStyle = `rgb(${base[0] + v},${base[1] + v},${base[2] + v})`;
    g.fillRect(i * TILE, j * TILE, TILE, TILE);
    if (rnd() < 0.12) { g.fillStyle = 'rgba(80,60,40,0.18)'; g.beginPath(); g.arc(i * TILE + rnd() * TILE, j * TILE + rnd() * TILE, 2 + rnd() * 5, 0, 7); g.fill(); }
  }
  // grid
  g.strokeStyle = 'rgba(60,44,28,0.22)';
  g.lineWidth = 1;
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) if (floor(i, j)) g.strokeRect(i * TILE + 0.5, j * TILE + 0.5, TILE, TILE);
  // walls
  g.strokeStyle = '#2b2017';
  g.lineWidth = 6;
  g.lineCap = 'round';
  g.beginPath();
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    if (!floor(i, j)) continue;
    const x = i * TILE, y = j * TILE;
    if (!floor(i, j - 1)) { g.moveTo(x, y); g.lineTo(x + TILE, y); }
    if (!floor(i, j + 1)) { g.moveTo(x, y + TILE); g.lineTo(x + TILE, y + TILE); }
    if (!floor(i - 1, j)) { g.moveTo(x, y); g.lineTo(x, y + TILE); }
    if (!floor(i + 1, j)) { g.moveTo(x + TILE, y); g.lineTo(x + TILE, y + TILE); }
  }
  g.stroke();
  // details: pillars, braziers, room keys
  rooms.forEach((r, n) => {
    if (r.w >= 7 && r.h >= 5) {
      for (const [px, py] of [[r.x + 1.5, r.y + 1.5], [r.x + r.w - 1.5, r.y + 1.5], [r.x + 1.5, r.y + r.h - 1.5], [r.x + r.w - 1.5, r.y + r.h - 1.5]]) {
        g.fillStyle = '#5b4a36'; g.beginPath(); g.arc(px * TILE, py * TILE, 10, 0, 7); g.fill();
        g.strokeStyle = '#2b2017'; g.lineWidth = 3; g.stroke();
      }
    }
    if (rnd() < 0.5) {
      const bx = (r.x + 1 + rnd() * (r.w - 2)) * TILE, by = (r.y + 1 + rnd() * (r.h - 2)) * TILE;
      const glow = g.createRadialGradient(bx, by, 2, bx, by, 70);
      glow.addColorStop(0, 'rgba(255,170,60,0.55)'); glow.addColorStop(1, 'rgba(255,170,60,0)');
      g.fillStyle = glow; g.fillRect(bx - 70, by - 70, 140, 140);
      g.fillStyle = '#ffcf6b'; g.beginPath(); g.arc(bx, by, 5, 0, 7); g.fill();
    }
    g.fillStyle = 'rgba(120,20,16,0.85)';
    g.font = '700 20px Georgia, serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(n + 1), (r.x + 0.8) * TILE, (r.y + 0.8) * TILE);
  });
}

function fogPattern() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#0b0a0d';
  g.fillRect(0, 0, 256, 256);
  const rnd = mulberry32(7);
  for (let k = 0; k < 60; k++) {
    const x = rnd() * 256, y = rnd() * 256, r = 20 + rnd() * 60;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(70,66,90,0.10)'); gr.addColorStop(1, 'rgba(70,66,90,0)');
    g.fillStyle = gr;
    for (const dx of [-256, 0, 256]) for (const dy of [-256, 0, 256]) { g.save(); g.translate(dx, dy); g.fillRect(x - r, y - r, 2 * r, 2 * r); g.restore(); }
  }
  return c;
}

export class MapView {
  constructor(container, { isDM, onFogEdit }) {
    this.container = container;
    this.isDM = isDM;
    this.onFogEdit = onFogEdit;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'map-canvas';
    container.appendChild(this.canvas);
    this.g = this.canvas.getContext('2d');
    this.mapCanvas = Object.assign(document.createElement('canvas'), { width: MW, height: MH });
    this.mask = Object.assign(document.createElement('canvas'), { width: GW * 4, height: GH * 4 });
    this.fogLayer = document.createElement('canvas');
    this.pattern = null;
    this.target = new Uint8Array(GW * GH);
    this.alpha = new Float32Array(GW * GH);
    this.tool = isDM ? 'reveal' : 'none';
    this.brush = 2.2;
    this.pending = { 1: new Set(), 0: new Set() };
    this.spec = null;
    this.hover = null;
    this.dirty = true;
    this.last = performance.now();
    new ResizeObserver(() => { this.resize(); }).observe(container);
    this.resize();
    if (isDM) this.bindBrush();
    this.frame = this.frame.bind(this);
    requestAnimationFrame(this.frame);
    setInterval(() => this.flush(), 90);
  }

  resize() {
    const dpr = Math.min(devicePixelRatio, 2);
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
    this.fogLayer.width = this.canvas.width; this.fogLayer.height = this.canvas.height;
    const s = Math.min(this.canvas.width / MW, this.canvas.height / MH);
    this.fit = { s, x: (this.canvas.width - MW * s) / 2, y: (this.canvas.height - MH * s) / 2, dpr };
    this.dirty = true;
  }

  setMap(spec) {
    this.spec = spec;
    const g = this.mapCanvas.getContext('2d');
    if (spec.kind === 'url') {
      g.fillStyle = '#111'; g.fillRect(0, 0, MW, MH);
      const img = new Image();
      img.onload = () => {
        const s = Math.min(MW / img.width, MH / img.height);
        g.fillStyle = '#111'; g.fillRect(0, 0, MW, MH);
        g.drawImage(img, (MW - img.width * s) / 2, (MH - img.height * s) / 2, img.width * s, img.height * s);
        this.dirty = true;
      };
      img.onerror = () => { g.fillStyle = '#d9b779'; g.font = '28px Georgia'; g.textAlign = 'center'; g.fillText('Could not load that map image', MW / 2, MH / 2); this.dirty = true; };
      img.src = spec.url;
    } else {
      drawDungeon(g, spec.seed);
    }
    this.dirty = true;
  }

  // ----- fog state -----
  getFogB64() {
    const bytes = new Uint8Array(Math.ceil((GW * GH) / 8));
    this.target.forEach((v, i) => { if (v) bytes[i >> 3] |= 1 << (i & 7); });
    let s = ''; bytes.forEach((b) => (s += String.fromCharCode(b)));
    return btoa(s);
  }
  setFogB64(b64, instant = false) {
    const s = atob(b64);
    for (let i = 0; i < GW * GH; i++) this.target[i] = (s.charCodeAt(i >> 3) >> (i & 7)) & 1;
    if (instant) this.alpha.set(this.target);
    this.dirty = true;
  }
  applyFogDelta({ v, c }) { for (const i of c) this.target[i] = v; this.dirty = true; }
  setAll(v) { this.target.fill(v); this.dirty = true; }

  // ----- DM brush -----
  bindBrush() {
    const el = this.canvas;
    el.style.touchAction = 'none';
    let down = false;
    const at = (e) => {
      const r = el.getBoundingClientRect();
      const px = (e.clientX - r.left) * this.fit.dpr, py = (e.clientY - r.top) * this.fit.dpr;
      return { mx: (px - this.fit.x) / this.fit.s, my: (py - this.fit.y) / this.fit.s };
    };
    const paint = ({ mx, my }) => {
      if (this.tool === 'none') return;
      const v = this.tool === 'reveal' ? 1 : 0;
      const cx = mx / TILE, cy = my / TILE, r = this.brush;
      for (let j = Math.floor(cy - r); j <= Math.ceil(cy + r); j++) for (let i = Math.floor(cx - r); i <= Math.ceil(cx + r); i++) {
        if (i < 0 || j < 0 || i >= GW || j >= GH) continue;
        if (Math.hypot(i + 0.5 - cx, j + 0.5 - cy) > r) continue;
        const k = j * GW + i;
        if (this.target[k] !== v) { this.target[k] = v; this.pending[v].add(k); this.pending[1 - v].delete(k); }
      }
      this.dirty = true;
    };
    el.addEventListener('pointerdown', (e) => { if (this.tool === 'none') return; down = true; el.setPointerCapture(e.pointerId); paint(at(e)); });
    el.addEventListener('pointermove', (e) => { this.hover = at(e); this.dirty = true; if (down) paint(this.hover); });
    el.addEventListener('pointerup', () => { down = false; this.flush(); });
    el.addEventListener('pointerleave', () => { this.hover = null; this.dirty = true; });
  }
  flush() {
    for (const v of [1, 0]) {
      if (this.pending[v].size) { this.onFogEdit?.({ v, c: [...this.pending[v]] }); this.pending[v].clear(); }
    }
  }

  // ----- render -----
  frame(now) {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    let animating = false;
    const speed = this.isDM ? 12 : 2.2; // players see a slow, dramatic reveal
    for (let i = 0; i < this.alpha.length; i++) {
      const d = this.target[i] - this.alpha[i];
      if (Math.abs(d) > 0.002) { this.alpha[i] += Math.sign(d) * Math.min(Math.abs(d), dt * speed); animating = true; }
      else this.alpha[i] = this.target[i];
    }
    if (animating || this.dirty) this.draw();
    this.dirty = false;
    requestAnimationFrame(this.frame);
  }

  draw() {
    const { g } = this;
    const { s, x, y } = this.fit;
    const W = this.canvas.width, H = this.canvas.height;
    g.clearRect(0, 0, W, H);
    g.drawImage(this.mapCanvas, x, y, MW * s, MH * s);

    // fog mask: 4 px per cell, smoothstep-interpolated so revealed areas get soft, rounded edges
    const mg = this.mask.getContext('2d');
    const MW4 = GW * 4, MH4 = GH * 4;
    const img = mg.createImageData(MW4, MH4);
    const A = this.alpha;
    const cell = (i, j) => A[Math.min(GH - 1, Math.max(0, j)) * GW + Math.min(GW - 1, Math.max(0, i))];
    const sm = (t) => t * t * (3 - 2 * t);
    for (let py = 0; py < MH4; py++) {
      const v = (py + 0.5) / 4 - 0.5, j = Math.floor(v), fy = sm(v - j);
      for (let px = 0; px < MW4; px++) {
        const u = (px + 0.5) / 4 - 0.5, i = Math.floor(u), fx = sm(u - i);
        const a = cell(i, j) * (1 - fx) + cell(i + 1, j) * fx;
        const b = cell(i, j + 1) * (1 - fx) + cell(i + 1, j + 1) * fx;
        img.data[(py * MW4 + px) * 4 + 3] = (a * (1 - fy) + b * fy) * 255;
      }
    }
    mg.putImageData(img, 0, 0);

    const fg = this.fogLayer.getContext('2d');
    fg.globalCompositeOperation = 'source-over';
    fg.clearRect(0, 0, W, H);
    this.pattern ??= fg.createPattern(fogPattern(), 'repeat');
    fg.fillStyle = this.pattern;
    fg.fillRect(x, y, MW * s, MH * s);
    fg.globalCompositeOperation = 'destination-out';
    fg.imageSmoothingEnabled = true;
    fg.imageSmoothingQuality = 'high';
    fg.drawImage(this.mask, x, y, MW * s, MH * s);

    g.save();
    g.globalAlpha = this.isDM ? 0.55 : 1;
    g.drawImage(this.fogLayer, 0, 0);
    g.restore();

    if (this.isDM && this.hover && this.tool !== 'none') {
      g.strokeStyle = this.tool === 'reveal' ? 'rgba(255,214,120,0.9)' : 'rgba(150,140,255,0.9)';
      g.lineWidth = 2 * this.fit.dpr;
      g.setLineDash([6, 5]);
      g.beginPath();
      g.arc(x + this.hover.mx * s, y + this.hover.my * s, this.brush * TILE * s, 0, 7);
      g.stroke();
      g.setLineDash([]);
    }
  }
}
