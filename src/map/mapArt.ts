// Mapa treasure hunta: pixel art 180 x 340, crta se jednom na platnu (kao igrica na sajtu HZS 2026).
// Nebo sa mesecom, fakultet na horizontu, brda u ditheringu (kao pozadina naslovne strane),
// cisto tamno tlo i debela isprekidana staza kroz 5 checkpointa. Grobovi, kovceg i likovi su
// slike preko platna (TreasureMap.tsx), pa su krupni i ostri.

export const MAP_W = 180;
export const MAP_H = 340;

/** Polozaji na mapi (u pikselima mape): 0 = start, 1..5 = checkpoint po redu napretka. */
export const NODES: { x: number; y: number }[] = [
  { x: 90, y: 322 },
  { x: 46, y: 278 },
  { x: 134, y: 230 },
  { x: 46, y: 182 },
  { x: 134, y: 136 },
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
  ground: '#1A0D1F',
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

const SKY_H = 92;

function drawSky(px: Px) {
  // Tri pojasa neba sa dithering prelazima (svetloljubicasta -> ljubicasta -> tamna).
  for (let y = 0; y < SKY_H + 20; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const t = y / SKY_H;
      let col = C.lightPurple;
      if (t > 0.35) col = dither(x, y) < (t - 0.35) * 3 ? C.purple : C.lightPurple;
      if (t > 0.68) col = dither(x, y) < (t - 0.68) * 3.2 ? C.darkPurple : C.purple;
      px(x, y, col);
    }
  }
  // malo zvezda, samo visoko na nebu
  for (let i = 0; i < 18; i++) {
    const x = Math.floor(hash(i, 1, 7) * MAP_W);
    const y = Math.floor(4 + hash(i, 2, 7) * 40);
    px(x, y, C.white);
    if (hash(i, 3, 7) > 0.75) {
      px(x - 1, y, C.lightGreen);
      px(x + 1, y, C.lightGreen);
      px(x, y - 1, C.lightGreen);
      px(x, y + 1, C.lightGreen);
    }
  }
  // mesec (kao na naslovnoj strani) sa par kratera
  const mx = 146;
  const my = 26;
  for (let y = -16; y <= 16; y++) {
    for (let x = -16; x <= 16; x++) {
      const d = x * x + y * y;
      if (d <= 15.5 * 15.5) px(mx + x, my + y, C.white);
      else if (d <= 17.5 * 17.5 && dither(mx + x, my + y) < 0.35) px(mx + x, my + y, C.lightGreen);
    }
  }
  for (const [cx, cy, r] of [[-5, -3, 3.2], [5, 5, 2.2], [6, -6, 1.6]] as const) {
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) if (x * x + y * y <= r * r) px(mx + cx + x, my + cy + y, '#C9D0DC');
  }
}

function drawBuilding(px: Px) {
  // Fakultet na horizontu: blokovi sa prozorima koji svetle (kao zgrade na naslovnoj).
  const base = 84;
  const blocks = [
    { x: 8, w: 26, h: 26 },
    { x: 34, w: 36, h: 40 },
    { x: 70, w: 14, h: 20 },
    { x: 106, w: 28, h: 32 },
    { x: 134, w: 18, h: 20 },
  ];
  for (const b of blocks) {
    for (let y = base - b.h; y < base; y++) {
      for (let x = b.x; x < b.x + b.w; x++) {
        const edge = x === b.x || x === b.x + b.w - 1 || y === base - b.h;
        px(x, y, edge ? C.black : C.deepPurple);
      }
    }
    for (let y = base - b.h + 4; y < base - 4; y += 5) {
      for (let x = b.x + 4; x < b.x + b.w - 4; x += 5) {
        const r = hash(x, y, 3);
        if (r < 0.4) continue;
        const col = r > 0.85 ? C.gold : r > 0.6 ? C.green : C.purple;
        for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 2; dx++) px(x + dx, y + dy, col);
      }
    }
  }
  // antena sa crvenim svetlom
  for (let y = base - 50; y < base - 40; y++) px(52, y, C.black);
  px(52, base - 51, '#E0475E');
}

function drawHills(px: Px) {
  const layers = [
    { top: 80, amp: 9, scale: 30, seed: 11, a: C.purple, b: C.darkPurple },
    { top: 96, amp: 8, scale: 24, seed: 23, a: C.darkPurple, b: C.deepPurple },
    { top: 112, amp: 6, scale: 20, seed: 37, a: C.deepPurple, b: C.ground },
  ];
  for (const L of layers) {
    for (let x = 0; x < MAP_W; x++) {
      const ridge = Math.round(L.top + (smoothNoise1d(x, L.scale, L.seed) - 0.5) * 2 * L.amp);
      for (let y = ridge; y < MAP_H; y++) {
        const depth = (y - ridge) / 50;
        px(x, y, dither(x, y) < depth * 0.9 ? L.b : L.a);
      }
    }
  }
}

function drawPath(px: Px, path: { x: number; y: number }[]) {
  // Debela isprekidana staza: crtice 7 px, razmak 5 px, sa crnim obodom i senkom.
  const marks: { x: number; y: number }[] = [];
  let dist = 0;
  let last = path[0];
  for (const p of path) {
    dist += Math.hypot(p.x - last.x, p.y - last.y);
    last = p;
    if (dist % 12 < 7) marks.push({ x: Math.round(p.x), y: Math.round(p.y) });
  }
  // senka i obod
  for (const m of marks) {
    for (let dy = -2; dy <= 3; dy++) for (let dx = -2; dx <= 2; dx++) px(m.x + dx, m.y + dy, C.black);
  }
  for (const m of marks) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) px(m.x + dx, m.y + dy, dy === 1 ? C.darkGreen : C.green);
    px(m.x, m.y - 1, C.lightGreen);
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
  drawPath(px, path);
}
