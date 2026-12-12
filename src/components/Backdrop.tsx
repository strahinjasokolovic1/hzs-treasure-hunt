import { useEffect, useRef } from 'react';
import './Backdrop.scss';

// Pozadina cele aplikacije: pixel art na platnu, nacrtan jednom za velicinu ekrana.
// Tamna ljubicasta noc sa izmaglicom pri dnu, a odozgo curi zelena sluz (kao naslovi na sajtu
// HZS 2026). Sluz je samo uska traka pri vrhu, ostatak ostaje cist i ljubicast.

const PX = 4; // jedan piksel pozadine = 4 CSS piksela

const C = {
  lightGreen: '#C4F2B5',
  green: '#76E671',
  darkGreen: '#1DBB61',
  lightPurple: '#89198E',
  purple: '#633174',
  darkPurple: '#3B0D4A',
  deepPurple: '#2A0A35',
  night: '#1F0828',
  black: '#1C160D',
};

function hash(x: number, y: number, seed = 0): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const dither = (x: number, y: number) => (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;

function noise1d(x: number, scale: number, seed: number): number {
  const fx = x / scale;
  const x0 = Math.floor(fx);
  const t = fx - x0;
  const s = t * t * (3 - 2 * t);
  const a = hash(x0, 0, seed);
  const b = hash(x0 + 1, 0, seed);
  return a + (b - a) * s;
}

type Drip = { x: number; len: number; w: number };

/** Kapi koje vise sa sluzi. Iznad sadrzaja su kratke (da ne idu preko naslova);
 *  duze kapi su samo uz levu i desnu ivicu ekrana. */
function makeDrips(w: number): Drip[] {
  const drips: Drip[] = [];
  const side = 3; // pojas uz ivicu (12 CSS piksela), da duge kapi ne idu preko sadrzaja
  let x = 1;
  let i = 0;
  while (x < w - 2) {
    const r = hash(i, 3, 7);
    const atSide = x < side || x > w - side - 3;
    const len = atSide ? Math.round(8 + r * 22) : Math.round(1 + r * r * 4);
    drips.push({ x, len, w: hash(i, 5, 7) > 0.55 ? 3 : 2 });
    // poslednja kap uvek ide uz desnu ivicu
    const step = 7 + Math.floor(hash(i, 4, 7) * 12);
    x = x < w - side - 3 && x + step >= w - side - 3 ? w - side : x + step;
    i++;
  }
  return drips;
}

/** Noc: tamno gore, ljubicasta izmaglica pri dnu, prelazi u ditheringu. */
function paintNight(w: number, h: number, px: (x: number, y: number, color: string) => void) {
  for (let y = 0; y < h; y++) {
    const t = y / h;
    for (let x = 0; x < w; x++) {
      const d = dither(x, y);
      let c = C.night;
      if (t > 0.35) c = d < (t - 0.35) * 2.2 ? C.deepPurple : C.night;
      if (t > 0.62) c = d < (t - 0.62) * 2.4 ? C.darkPurple : C.deepPurple;
      if (t > 0.86) c = d < (t - 0.86) * 3.2 ? C.purple : C.darkPurple;
      px(x, y, c);
    }
  }
}

/** Crta noc (part = 'night') ili samo sluz sa kapima na providnoj podlozi (part = 'slime'). */
function draw(canvas: HTMLCanvasElement, w: number, h: number, drips: Drip[], part: 'night' | 'slime') {
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const img = ctx.createImageData(w, h);
  const rgb = (hex: string) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
  const cache = new Map<string, number[]>();
  const px = (x: number, y: number, color: string) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    let c = cache.get(color);
    if (!c) cache.set(color, (c = rgb(color)));
    const i = (y * w + x) * 4;
    img.data[i] = c[0];
    img.data[i + 1] = c[1];
    img.data[i + 2] = c[2];
    img.data[i + 3] = 255;
  };

  if (part === 'night') {
    paintNight(w, h, px);
    ctx.putImageData(img, 0, 0);
    return;
  }

  // Sluz pri vrhu: talasasta ivica, senka ispod, odsjaj gore.
  const edgeY = (x: number) => Math.round(1 + noise1d(x, 9, 4) * 2.5 + noise1d(x, 3, 8) * 1.2);
  for (let x = 0; x < w; x++) {
    const e = edgeY(x);
    for (let y = 0; y <= e; y++) {
      px(x, y, y === e ? C.darkGreen : y === 0 || (y === 1 && hash(x, 1, 2) > 0.7) ? C.lightGreen : C.green);
    }
    px(x, e + 1, C.black);
  }

  // Kapi: vise sa ivice sluzi, svaka sa okruglim krajem i odsjajem.
  for (const d of drips) {
    const top = edgeY(d.x);
    const end = top + d.len;
    for (let y = top; y <= end; y++) {
      for (let k = 0; k < d.w; k++) px(d.x + k, y, k === d.w - 1 ? C.darkGreen : C.green);
      px(d.x - 1, y, C.black);
      px(d.x + d.w, y, C.black);
    }
    // kraj kapi je deblji
    for (let k = -1; k <= d.w; k++) {
      px(d.x + k, end + 1, k === -1 || k === d.w ? C.black : C.darkGreen);
      px(d.x + k, end, k === d.w ? C.darkGreen : C.green);
    }
    px(d.x - 2, end, C.black);
    px(d.x + d.w + 1, end, C.black);
    for (let k = 0; k < d.w; k++) px(d.x + k, end + 2, C.black);
    px(d.x, top + 1, C.lightGreen);
    if (d.len > 6) px(d.x, end - 1, C.lightGreen);
  }

  ctx.putImageData(img, 0, 0);
}

export function Backdrop() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const slimeRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const render = () => {
      const canvas = canvasRef.current;
      const slime = slimeRef.current;
      if (!canvas || !slime) return;
      const w = Math.ceil(window.innerWidth / PX);
      const h = Math.ceil(window.innerHeight / PX);
      const drips = makeDrips(w);
      draw(canvas, w, h, drips, 'night');
      draw(slime, w, h, drips, 'slime');
    };
    render();
    let raf = 0;
    const onResize = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(render);
    };
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  return (
    <div className="backdrop" aria-hidden="true">
      <canvas ref={canvasRef} className="backdrop-canvas" />
      <canvas ref={slimeRef} className="backdrop-canvas backdrop-slime" />
    </div>
  );
}
