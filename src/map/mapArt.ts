// Mapa treasure hunta: pixel art 180 x 316, crta se jednom na platnu (kao igrica na sajtu HZS 2026).
// Sablasno groblje po uzoru na footer sajta (crno-sivo, magla, siluete grobova), radioaktivna
// bureta i krugovi, i put od sluzi kroz 5 checkpointa. Grobovi, kovceg i likovi su
// slike preko platna (TreasureMap.tsx), pa su krupni i ostri.

export const MAP_W = 180;
export const MAP_H = 316;

/** Polozaji na mapi (u pikselima mape): 0 = start, 1..5 = checkpoint po redu napretka. */
export const NODES: { x: number; y: number }[] = [
  { x: 90, y: 298 },
  { x: 46, y: 259 },
  { x: 134, y: 217 },
  { x: 46, y: 175 },
  { x: 134, y: 133 },
  { x: 90, y: 92 },
];

const C = {
  lightGreen: '#C4F2B5',
  green: '#76E671',
  darkGreen: '#1DBB61',
  lightPurple: '#89198E',
  purple: '#633174',
  darkPurple: '#3B0D4A',
  deepPurple: '#2A0A35',
  gray: '#6A717C',
  darkGray: '#4B4E53',
  white: '#E3E9F2',
  black: '#1C160D',
  gold: '#F2D45C',
  void: '#100D12',
  dusk: '#1E1C22',
  ash: '#2C2D33',
  goldDark: '#B88A26',
  goldLight: '#F8E9A6',
  toxicDeep: '#123A22',
};

function hash(x: number, y: number, seed = 0): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const dither = (x: number, y: number) => (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;

function smoothNoise1d(x: number, scale: number, seed: number): number {
  const fx = x / scale;
  const x0 = Math.floor(fx);
  const t = fx - x0;
  const s = t * t * (3 - 2 * t);
  const a = hash(x0, 0, seed);
  const b = hash(x0 + 1, 0, seed);
  return a + (b - a) * s;
}

/** Staza: Catmull-Rom kroz cvorove, gusto uzorkovana (tacke na svakih ~0.5 px). */
export function pathPoints(): { x: number; y: number }[] {
  const pts = NODES;
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const steps = 120;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const x = 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const y = 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      out.push({ x, y });
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

type Px = (x: number, y: number, color: string) => void;

// Sablasna noc po uzoru na footer sajta HZS 2026: crno-sivo nebo, talasaste sive magle,
// crna brda sa siluetama grobova i krsta, a dole crna zemlja kroz koju se vuku pramenovi magle.
const FOG = (a: number) => `rgba(106, 113, 124, ${a})`;
const RIDGE_Y = 98;

const ridge = (x: number) => Math.round(RIDGE_Y + (smoothNoise1d(x, 34, 5) - 0.5) * 12 + (smoothNoise1d(x, 11, 6) - 0.5) * 3);

/** Talasasta traka magle sa stepenastim ivicama (kao na footeru). */
function fogBand(px: Px, y0: number, thick: number, amp: number, scale: number, seed: number, alpha: number) {
  for (let x = 0; x < MAP_W; x++) {
    const top = Math.round(y0 + (smoothNoise1d(x, scale, seed) - 0.5) * 2 * amp);
    const t = Math.max(2, Math.round(thick * (0.6 + smoothNoise1d(x, scale * 0.7, seed + 1) * 0.6)));
    for (let y = top; y < top + t; y++) px(x, y, FOG(alpha));
  }
}

function drawSky(px: Px) {
  // nebo: skoro crno gore, sivlje ka horizontu, prelazi u ditheringu
  for (let y = 0; y < RIDGE_Y + 12; y++) {
    const t = y / (RIDGE_Y + 12);
    for (let x = 0; x < MAP_W; x++) {
      let col = C.void;
      if (t > 0.3) col = dither(x, y) < (t - 0.3) * 2.4 ? C.dusk : C.void;
      if (t > 0.72) col = dither(x, y) < (t - 0.72) * 3.2 ? C.ash : C.dusk;
      px(x, y, col);
    }
  }
  // retke, blede zvezde
  for (let i = 0; i < 14; i++) {
    px(Math.floor(hash(i, 1, 7) * MAP_W), Math.floor(4 + hash(i, 2, 7) * 44), hash(i, 3, 7) > 0.6 ? C.gray : C.darkGray);
  }
  // bled mesec sa sivim oreolom
  const mx = 140;
  const my = 46;
  for (let y = -22; y <= 22; y++) {
    for (let x = -22; x <= 22; x++) {
      const d = Math.sqrt(x * x + y * y);
      if (d <= 13.5) px(mx + x, my + y, '#D5DAE2');
      else if (d <= 15) px(mx + x, my + y, C.gray);
      else if (d <= 21 && dither(mx + x, my + y) < (21 - d) / 14) px(mx + x, my + y, C.ash);
    }
  }
  for (const [cx, cy, r] of [[-4, -3, 3.2], [5, 4, 2.2], [5, -6, 1.6], [-5, 6, 1.4]] as const) {
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) if (x * x + y * y <= r * r) px(mx + cx + x, my + cy + y, '#B4BBC6');
  }
  // magle iza groblja (svetlije, kao na footeru)
  fogBand(px, 62, 10, 5, 40, 21, 0.16);
  fogBand(px, 74, 9, 5, 32, 22, 0.22);
  fogBand(px, 84, 9, 4, 26, 23, 0.3);
}

const TOMB = ['..kkkk..', '.kkkkkk.', 'kkkkkkkk', 'kkkkkkkk', 'kkkkkkkk', 'kkkkkkkk', 'kkkkkkkk', 'kkkkkkkk', 'kkkkkkkk'];
const CROSS = [
  '....k....',
  '...kkk...',
  '....k....',
  'k..kkk..k',
  'kkkkkkkkk',
  'k..kkk..k',
  '....k....',
  '...kkk...',
  '...kkk...',
  '...kkk...',
  '...kkk...',
  '..kkkkk..',
];

function stamp(px: Px, art: string[], ox: number, oy: number, color: string) {
  art.forEach((row, y) => [...row].forEach((ch, x) => ch === 'k' && px(ox + x, oy + y, color)));
}

function drawGraveyardHorizon(px: Px) {
  // bledi grobovi u magli, iza brda
  for (const [x, dy] of [[14, -14], [58, -12], [118, -15], [166, -11]] as const) {
    stamp(px, TOMB, x, ridge(x + 4) + dy, FOG(0.35));
  }
  stamp(px, CROSS, 100, ridge(104) - 22, FOG(0.3));
  // crna brda
  for (let x = 0; x < MAP_W; x++) {
    for (let y = ridge(x); y < MAP_H; y++) px(x, y, C.black);
  }
  // siluete na grebenu (dalje od kovcega u sredini)
  for (const x of [8, 34, 148]) stamp(px, TOMB, x, ridge(x + 4) - 8, C.black);
  stamp(px, CROSS, 160, ridge(164) - 11, C.black);
  stamp(px, CROSS, 20, ridge(24) - 11, C.black);
}

function drawGroundFog(px: Px) {
  // pramenovi magle preko crne zemlje
  fogBand(px, 128, 7, 4, 30, 31, 0.1);
  fogBand(px, 192, 8, 5, 36, 32, 0.09);
  fogBand(px, 240, 7, 4, 28, 33, 0.1);
  fogBand(px, 286, 9, 4, 34, 34, 0.12);
}

// Znak radijacije 7 x 7: tri lopatice i tacka u sredini.
const TREFOIL = ['kkk.kkk', 'kkk.kkk', '.kk.kk.', '...k...', '.......', '..kkk..', '..kkk..'];

/** Radioaktivno bure 16 x 22: zuto, zaobljeno, sa dva obruca, znakom radijacije i sluzi na poklopcu. */
function drawBarrel(px: Px, ox: number, oy: number) {
  const W = 16;
  const H = 22;
  const inside = (x: number, y: number) => {
    if (y < 0 || y >= H || x < 0 || x >= W) return false;
    const cut = y === 0 || y === H - 1 ? 3 : y === 1 || y === H - 2 ? 1 : 0; // zaobljeni uglovi
    return x >= cut && x < W - cut;
  };
  // senka na zemlji (spljostena)
  for (let x = 1; x < W - 1; x++) px(ox + x, oy + H, C.void);
  for (let x = 3; x < W - 3; x++) px(ox + x, oy + H + 1, C.void);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!inside(x, y)) continue;
      const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
      let c = x <= 3 ? C.goldLight : x >= 12 ? C.goldDark : C.gold;
      if (y === 6 || y === 7 || y === 15 || y === 16) c = x <= 3 ? C.gray : x >= 12 ? C.black : C.darkGray; // obruci
      px(ox + x, oy + y, edge ? C.black : c);
    }
  }
  TREFOIL.forEach((row, y) => [...row].forEach((ch, x) => ch === 'k' && px(ox + 4 + x, oy + 8 + y, C.black)));
  // sluz na poklopcu i curi niz bure
  for (let x = 2; x < W - 2; x++) {
    px(ox + x, oy + 1, C.green);
    px(ox + x, oy + 2, x % 4 === 1 ? C.lightGreen : C.darkGreen);
  }
  for (const [x, len] of [[3, 5], [7, 3], [11, 7]] as const) {
    for (let k = 0; k < len; k++) px(ox + x, oy + 3 + k, k === len - 1 ? C.darkGreen : C.green);
    px(ox + x + 1, oy + 3, C.darkGreen);
  }
}

/** Radioaktivni krug na zemlji: svetleci zeleni prsten (spljosten) sa znakom radijacije. */
function drawToxicRing(px: Px, cx: number, cy: number, r: number) {
  const sq = 0.5;
  for (let y = -Math.ceil(r * sq) - 2; y <= Math.ceil(r * sq) + 2; y++) {
    for (let x = -r - 2; x <= r + 2; x++) {
      const d = Math.sqrt(x * x + (y / sq) * (y / sq));
      const X = cx + x;
      const Y = cy + y;
      if (d <= r - 3) px(X, Y, C.toxicDeep);
      else if (d <= r - 2) px(X, Y, C.darkGreen);
      else if (d <= r - 1) px(X, Y, C.green);
      else if (d <= r) px(X, Y, C.lightGreen);
      else if (d <= r + 1.5) px(X, Y, C.toxicDeep);
    }
  }
  TREFOIL.forEach((row, y) => [...row].forEach((ch, x) => ch === 'k' && px(cx - 3 + x, cy - 3 + y, C.gold)));
}

function drawProps(px: Px) {
  drawToxicRing(px, 22, 130, 13);
  drawToxicRing(px, 163, 163, 11);
  drawBarrel(px, 6, 196);
  drawBarrel(px, 156, 236);
}

/** Tacke duz staze na svakih `spacing` px (po duzini puta), sa smerom (tangentom). */
export function pathSamples(spacing: number): { x: number; y: number; tx: number; ty: number; s: number }[] {
  const path = pathPoints();
  const out: { x: number; y: number; tx: number; ty: number; s: number }[] = [];
  let dist = 0;
  let next = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (d === 0) continue;
    while (next <= dist + d) {
      const t = (next - dist) / d;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, tx: (b.x - a.x) / d, ty: (b.y - a.y) / d, s: next });
      next += spacing;
    }
    dist += d;
  }
  return out;
}

function disc(px: Px, cx: number, cy: number, r: number, color: string, squash = 1) {
  const R = Math.ceil(r) + 1;
  for (let y = -R; y <= R; y++) {
    for (let x = -R; x <= R; x++) {
      const dx = x + 0.5 - (cx - Math.floor(cx));
      const dy = (y + 0.5 - (cy - Math.floor(cy))) / squash;
      if (dx * dx + dy * dy <= r * r) px(Math.floor(cx) + x, Math.floor(cy) + y, color);
    }
  }
}

type Blob = { x: number; y: number; r: number; squash: number };

/** Mrlja sluzi ispod checkpointa: sredina + latice u krug + kapljice rasute okolo. */
function splat(cx: number, cy: number, R: number, seed: number): Blob[] {
  const sq = 0.5; // gledano iskosa: mrlja je spljostena
  const out: Blob[] = [{ x: cx, y: cy, r: R * 0.72, squash: sq }];
  const lobes = 9;
  for (let i = 0; i < lobes; i++) {
    const a = (i / lobes) * Math.PI * 2 + hash(i, 1, seed) * 0.5;
    const d = R * (0.45 + hash(i, 2, seed) * 0.25);
    out.push({ x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d * sq, r: R * (0.3 + hash(i, 3, seed) * 0.22), squash: sq });
  }
  const drops = 11;
  for (let i = 0; i < drops; i++) {
    const a = (i / drops) * Math.PI * 2 + hash(i, 4, seed) * 0.6;
    const d = R * (1.05 + hash(i, 5, seed) * 0.5);
    out.push({ x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d * sq, r: 1.2 + hash(i, 6, seed) * 1.6, squash: 0.75 });
  }
  return out;
}

function drawSlimeRoad(px: Px) {
  // Sirok put od sluzi: crni obod sa senkom, tamnozelene ivice, zeleno telo i svetli odsjaj.
  // Ivice su neravne (grudve), a pored puta su rasute kapljice; ispod svakog checkpointa je
  // okrugla mrlja sluzi sa kapljicama u krug.
  const pts = pathSamples(0.5);
  const radius = (s: number) => 4.6 + smoothNoise1d(s, 14, 61) * 1.6 + (smoothNoise1d(s, 5, 62) > 0.8 ? 1.2 : 0);
  const blobs: Blob[] = pts.map((p) => ({ x: p.x, y: p.y, r: radius(p.s), squash: 1 }));

  // grudve uz ivice i kapljice pored puta
  pathSamples(5).forEach((p, i) => {
    const side = hash(i, 7, 64) > 0.5 ? 1 : -1;
    const nx = -p.ty * side;
    const ny = p.tx * side;
    const r = radius(p.s);
    if (hash(i, 8, 64) > 0.45) {
      const br = 1.6 + hash(i, 9, 64) * 1.4;
      blobs.push({ x: p.x + nx * (r + br * 0.3), y: p.y + ny * (r + br * 0.3), r: br, squash: 1 });
    }
    if (hash(i, 10, 64) > 0.55) {
      const d = r + 3 + hash(i, 11, 64) * 4;
      blobs.push({ x: p.x + nx * d, y: p.y + ny * d, r: 0.9 + hash(i, 12, 64) * 1.1, squash: 1 });
    }
  });

  // mrlje ispod checkpointa (start i kovceg imaju manju)
  NODES.forEach((n, i) => {
    const R = i === 0 ? 15 : i === NODES.length - 1 ? 24 : 27;
    blobs.push(...splat(n.x, n.y + (i === 0 ? 1 : 5), R, 70 + i));
  });

  for (const b of blobs) disc(px, b.x, b.y + 1.4, b.r + 1, C.black, b.squash);
  for (const b of blobs) disc(px, b.x, b.y, b.r, C.darkGreen, b.squash);
  for (const b of blobs) if (b.r > 1.4) disc(px, b.x, b.y - 0.6, b.r - 1.1, C.green, b.squash);

  // odsjaj: kratke svetle crtice na gornjoj ivici puta
  for (const p of pts) {
    if (smoothNoise1d(p.s, 7, 63) < 0.45) continue;
    const r = radius(p.s) - 2.2;
    let nx = -p.ty;
    let ny = p.tx;
    if (ny > 0) {
      nx = -nx;
      ny = -ny;
    }
    px(Math.round(p.x + nx * r), Math.round(p.y - 0.6 + ny * r), C.lightGreen);
  }
  // odsjaj na vecim grudvama i kapljicama
  for (const b of blobs) {
    if (b.squash === 1 && b.r >= 1.6 && b.r < 4) px(Math.round(b.x - b.r * 0.4), Math.round(b.y - b.r * 0.5), C.lightGreen);
  }
}

export function drawMap(canvas: HTMLCanvasElement) {
  canvas.width = MAP_W;
  canvas.height = MAP_H;
  const g = canvas.getContext('2d');
  if (!g) return;
  const px: Px = (x, y, color) => {
    if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) return;
    g.fillStyle = color;
    g.fillRect(x, y, 1, 1);
  };
  drawSky(px);
  drawGraveyardHorizon(px);
  drawGroundFog(px);
  drawProps(px);
  drawSlimeRoad(px);
}
