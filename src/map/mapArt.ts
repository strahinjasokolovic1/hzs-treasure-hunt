// Mapa treasure hunta: pixel art 180 x 240, crta se jednom na platnu (kao igrica na sajtu HZS 2026).
// Nebo sa mesecom, fakultet na horizontu, brda u ditheringu (kao pozadina naslovne strane),
// groblje sa spomenicima i barama sluzi, i isprekidana staza kroz 5 checkpointa.

export const MAP_W = 180;
export const MAP_H = 240;

/** Polozaji na mapi (u pikselima mape): 0 = start, 1..5 = checkpoint po redu napretka. */
export const NODES: { x: number; y: number }[] = [
  { x: 90, y: 222 },
  { x: 38, y: 190 },
  { x: 140, y: 160 },
  { x: 44, y: 126 },
  { x: 138, y: 96 },
  { x: 86, y: 64 },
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

function drawSky(px: Px) {
  // Tri pojasa neba sa dithering prelazima (svetloljubicasta -> ljubicasta -> tamna).
  for (let y = 0; y < 96; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const t = y / 96;
      let col = C.lightPurple;
      if (t > 0.35) col = dither(x, y) < (t - 0.35) * 3 ? C.purple : C.lightPurple;
      if (t > 0.68) col = dither(x, y) < (t - 0.68) * 3.2 ? C.darkPurple : C.purple;
      px(x, y, col);
    }
  }
  // zvezde
  for (let i = 0; i < 46; i++) {
    const x = Math.floor(hash(i, 1, 7) * MAP_W);
    const y = Math.floor(hash(i, 2, 7) * 60);
    px(x, y, hash(i, 3, 7) > 0.7 ? C.lightGreen : C.white);
  }
  // mesec (kao na naslovnoj strani) sa par kratera
  const mx = 146;
  const my = 24;
  for (let y = -15; y <= 15; y++) {
    for (let x = -15; x <= 15; x++) {
      const d = x * x + y * y;
      if (d <= 14.5 * 14.5) px(mx + x, my + y, C.white);
      else if (d <= 16.5 * 16.5 && dither(mx + x, my + y) < 0.35) px(mx + x, my + y, C.lightGreen);
    }
  }
  for (const [cx, cy, r] of [[-5, -3, 3], [4, 5, 2], [6, -6, 1.5]] as const) {
    for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) if (x * x + y * y <= r * r) px(mx + cx + x, my + cy + y, '#C9D0DC');
  }
}

function drawBuilding(px: Px) {
  // Fakultet na horizontu: blok sa prozorima koji svetle (kao zgrade na naslovnoj).
  const base = 78;
  const blocks = [
    { x: 14, w: 22, h: 26 },
    { x: 36, w: 34, h: 38 },
    { x: 70, w: 16, h: 22 },
    { x: 100, w: 26, h: 30 },
    { x: 126, w: 14, h: 18 },
  ];
  for (const b of blocks) {
    for (let y = base - b.h; y < base; y++) {
      for (let x = b.x; x < b.x + b.w; x++) {
        const edge = x === b.x || x === b.x + b.w - 1 || y === base - b.h;
        px(x, y, edge ? C.black : C.deepPurple);
      }
    }
    for (let y = base - b.h + 3; y < base - 3; y += 4) {
      for (let x = b.x + 3; x < b.x + b.w - 3; x += 4) {
        const r = hash(x, y, 3);
        if (r < 0.45) continue;
        const col = r > 0.86 ? C.gold : r > 0.62 ? C.green : C.purple;
        px(x, y, col);
        px(x + 1, y, col);
        px(x, y + 1, col);
        px(x + 1, y + 1, col);
      }
    }
  }
  // antena sa crvenim svetlom
  for (let y = base - 46; y < base - 38; y++) px(52, y, C.black);
  px(52, base - 47, '#E0475E');
}

function drawHills(px: Px) {
  const layers = [
    { top: 72, amp: 10, scale: 26, seed: 11, a: C.purple, b: C.darkPurple },
    { top: 86, amp: 9, scale: 20, seed: 23, a: C.darkPurple, b: C.deepPurple },
    { top: 100, amp: 7, scale: 16, seed: 37, a: C.deepPurple, b: C.black },
  ];
  for (const L of layers) {
    for (let x = 0; x < MAP_W; x++) {
      const ridge = Math.round(L.top + (smoothNoise1d(x, L.scale, L.seed) - 0.5) * 2 * L.amp);
      for (let y = ridge; y < MAP_H; y++) {
        const depth = (y - ridge) / 60;
        px(x, y, dither(x, y) < depth * 0.9 ? L.b : L.a);
      }
    }
  }
  // tlo: tamno sa sitnom travom (svetlije tackice) da ne bude ravna povrsina
  for (let y = 108; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const r = hash(x, y, 91);
      if (r > 0.985) px(x, y, C.purple);
      else if (r > 0.975) px(x, y, C.darkGreen);
    }
  }
}

const TOMB = ['.kkkk.', 'kssssk', 'kswssk', 'kssssk', 'kstssk', 'kssssk', 'kkkkkk'];
const CROSS = ['..k..', '.ksk.', 'kssss', '.ksk.', '.ksk.', '.ksk.', 'kkkkk'];
const TREE = [
  '..k...k..',
  'k.k..k..k',
  '.kk.k..k.',
  '..kkk.k..',
  '...kkk...',
  '...kk....',
  '...kk....',
  '..kkkk...',
];
const PUDDLE = ['..kkkkkk..', '.kggllggk.', 'kdggggggdk', '.kddddddk.', '..kkkkkk..'];

function stamp(px: Px, art: string[], ox: number, oy: number) {
  const map: Record<string, string> = { k: C.black, s: C.gray, t: C.darkGray, w: C.white, g: C.green, l: C.lightGreen, d: C.darkGreen };
  art.forEach((row, y) => [...row].forEach((ch, x) => ch !== '.' && px(ox + x, oy + y, map[ch])));
}

function nearPath(x: number, y: number, path: { x: number; y: number }[], r: number) {
  for (let i = 0; i < path.length; i += 6) {
    const p = path[i];
    if (Math.abs(p.x - x) < r && Math.abs(p.y - y) < r) return true;
  }
  return false;
}

function drawGraveyard(px: Px, path: { x: number; y: number }[]) {
  const props: { art: string[]; w: number; h: number }[] = [
    { art: TOMB, w: 6, h: 7 },
    { art: CROSS, w: 5, h: 7 },
    { art: TOMB, w: 6, h: 7 },
    { art: TREE, w: 9, h: 8 },
    { art: PUDDLE, w: 10, h: 5 },
  ];
  let placed = 0;
  for (let i = 0; i < 400 && placed < 26; i++) {
    const p = props[Math.floor(hash(i, 5, 55) * props.length)];
    const x = Math.floor(4 + hash(i, 6, 55) * (MAP_W - 8 - p.w));
    const y = Math.floor(104 + hash(i, 7, 55) * (MAP_H - 108 - p.h));
    if (nearPath(x + p.w / 2, y + p.h / 2, path, 14)) continue;
    stamp(px, p.art, x, y);
    placed++;
  }
}

function drawPath(px: Px, path: { x: number; y: number }[]) {
  // Isprekidana linija: 4 px crtica, 3 px razmak, sa senkom ispod.
  let dist = 0;
  let last = path[0];
  for (const p of path) {
    dist += Math.hypot(p.x - last.x, p.y - last.y);
    last = p;
    if (dist % 7 > 4) continue;
    const x = Math.round(p.x);
    const y = Math.round(p.y);
    px(x, y + 2, C.black);
    px(x + 1, y + 2, C.black);
    px(x, y + 1, C.darkGreen);
    px(x + 1, y + 1, C.darkGreen);
    px(x, y, C.lightGreen);
    px(x + 1, y, C.lightGreen);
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
  const path = pathPoints();
  drawSky(px);
  drawBuilding(px);
  drawHills(px);
  drawGraveyard(px, path);
  drawPath(px, path);
}
