// Fotka sa foto-checkpointa: slika iz kamere se smanji, preko nje se docrta HZS ram
// (pikselasti zeleni okvir) i znacka sa logom u donjem desnom uglu, pa se salje kao JPEG.
import logoUrl from '@/assets/hzs-logo.png';
import { loadBitmap } from './qr';

const MAX_SIDE = 1600;
const QUALITY = 0.85;

const GREEN = '#76E671';
const LIGHT_GREEN = '#C4F2B5';
const DARK_GREEN = '#1DBB61';
const DARK_PURPLE = '#3B0D4A';
const BLACK = '#1C160D';
const GOLD = '#F2D45C';
const FONT = "'VT323', monospace";

export type ComposedPhoto = {
  /** JPEG za prikaz pre slanja. */
  blob: Blob;
  /** Isti JPEG kao base64 (bez "data:" prefiksa), za th_submit_photo. */
  base64: string;
};

let logoPromise: Promise<HTMLImageElement> | null = null;

function loadLogo(): Promise<HTMLImageElement> {
  logoPromise ??= (async () => {
    const img = new Image();
    img.src = logoUrl;
    await img.decode();
    return img;
  })().catch((e) => {
    logoPromise = null;
    throw e;
  });
  return logoPromise;
}

/** Pravougaonik sa "stepenastim" uglovima (kao pixel-corners u SCSS-u). */
function pixelRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, s: number) {
  ctx.beginPath();
  ctx.moveTo(x, y + s);
  ctx.lineTo(x + s, y + s);
  ctx.lineTo(x + s, y);
  ctx.lineTo(x + w - s, y);
  ctx.lineTo(x + w - s, y + s);
  ctx.lineTo(x + w, y + s);
  ctx.lineTo(x + w, y + h - s);
  ctx.lineTo(x + w - s, y + h - s);
  ctx.lineTo(x + w - s, y + h);
  ctx.lineTo(x + s, y + h);
  ctx.lineTo(x + s, y + h - s);
  ctx.lineTo(x, y + h - s);
  ctx.closePath();
}

/** Okvir oko cele slike: crna, zelena i tamnozelena traka, sa stepenastim uglovima. */
function drawFrame(ctx: CanvasRenderingContext2D, w: number, h: number, u: number) {
  const bands: [string, number][] = [
    [BLACK, 1.2 * u],
    [GREEN, 1.2 * u],
    [DARK_GREEN, 0.6 * u],
  ];
  let inset = 0;
  for (const [color, size] of bands) {
    ctx.fillStyle = color;
    ctx.fillRect(inset, inset, w - 2 * inset, size);
    ctx.fillRect(inset, h - inset - size, w - 2 * inset, size);
    ctx.fillRect(inset, inset, size, h - 2 * inset);
    ctx.fillRect(w - inset - size, inset, size, h - 2 * inset);
    inset += size;
  }
  // Pikselasti uglovi: kockice u bojama okvira ulaze u sliku.
  const sq = 1.8 * u;
  for (const [cx, cy, dx, dy] of [
    [inset, inset, 1, 1],
    [w - inset, inset, -1, 1],
    [inset, h - inset, 1, -1],
    [w - inset, h - inset, -1, -1],
  ]) {
    ctx.fillStyle = GREEN;
    ctx.fillRect(dx > 0 ? cx : cx - sq, dy > 0 ? cy : cy - sq, sq, sq);
    ctx.fillStyle = BLACK;
    ctx.fillRect(dx > 0 ? cx + sq : cx - 2 * sq, dy > 0 ? cy : cy - sq, sq * 0.5, sq);
  }
  return inset;
}

/** Znacka u donjem desnom uglu: logo HZS-a, "HZS 2026", "TREASURE HUNT" i redovi teksta (tim, checkpoint, vreme). */
function drawBadge(
  ctx: CanvasRenderingContext2D,
  logo: HTMLImageElement,
  w: number,
  h: number,
  u: number,
  inset: number,
  lines: string[],
) {
  const pad = 2.2 * u;
  const logoH = 20 * u;
  const logoW = (logo.width / logo.height) * logoH;
  const big = 7.4 * u;
  const small = 3.6 * u;

  ctx.textBaseline = 'alphabetic';
  ctx.font = `${big}px ${FONT}`;
  const titleW = ctx.measureText('HZS 2026').width;
  ctx.font = `${small}px ${FONT}`;
  const textW = Math.max(titleW, ...['TREASURE HUNT', ...lines].map((l) => ctx.measureText(l).width));

  const bw = pad + logoW + 1.6 * u + textW + pad;
  const bh = pad + logoH + pad;
  const margin = inset + 2.5 * u;
  const x = w - margin - bw;
  const y = h - margin - bh;
  const s = 1.2 * u;

  // Senka, tamna podloga, zeleni rub.
  ctx.fillStyle = BLACK;
  pixelRect(ctx, x + 0.9 * u, y + 0.9 * u, bw, bh, s);
  ctx.fill();
  ctx.fillStyle = GREEN;
  pixelRect(ctx, x, y, bw, bh, s);
  ctx.fill();
  ctx.fillStyle = 'rgba(28, 22, 13, 0.92)';
  pixelRect(ctx, x + 0.7 * u, y + 0.7 * u, bw - 1.4 * u, bh - 1.4 * u, s);
  ctx.fill();
  ctx.fillStyle = DARK_PURPLE;
  ctx.globalAlpha = 0.55;
  pixelRect(ctx, x + 0.7 * u, y + 0.7 * u, bw - 1.4 * u, bh - 1.4 * u, s);
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.drawImage(logo, x + pad, y + pad, logoW, logoH);

  const tx = x + pad + logoW + 1.6 * u;
  let ty = y + pad + big * 0.72;
  ctx.font = `${big}px ${FONT}`;
  ctx.fillStyle = DARK_GREEN;
  ctx.fillText('HZS 2026', tx + 0.35 * u, ty + 0.35 * u);
  ctx.fillStyle = GREEN;
  ctx.fillText('HZS 2026', tx, ty);

  ctx.font = `${small}px ${FONT}`;
  ['TREASURE HUNT', ...lines].forEach((line, i) => {
    ty += small * 1.05;
    ctx.fillStyle = i === 1 ? GOLD : LIGHT_GREEN;
    ctx.fillText(line, tx, ty);
  });
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('photo_encode_failed'))), 'image/jpeg', QUALITY),
  );
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error ?? new Error('photo_read_failed'));
    reader.readAsDataURL(blob);
  });
}

/** Slika za hint (admin): smanji se na najvise `maxSide` px i posalje kao JPEG base64. */
export async function imageToJpegBase64(file: Blob, maxSide = 1200): Promise<string> {
  const source = await loadBitmap(file);
  try {
    const scale = Math.min(1, maxSide / Math.max(source.width, source.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(source.width * scale);
    canvas.height = Math.round(source.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas_unavailable');
    // Providna PNG pozadina postaje bela (JPEG nema providnost).
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    return await blobToBase64(await canvasToBlob(canvas));
  } finally {
    if ('close' in source) source.close();
  }
}

/** Fotka iz kamere -> JPEG sa HZS okvirom i znackom (tim, checkpoint, vreme). */
export async function composePhoto(file: Blob, info: { teamName: string; step: number }): Promise<ComposedPhoto> {
  const [source, logo] = await Promise.all([loadBitmap(file), loadLogo()]);
  // Font VT323 mora biti ucitan pre crtanja na canvas.
  await document.fonts?.load(`40px ${FONT}`).catch(() => undefined);

  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(source.width, source.height));
    const w = Math.round(source.width * scale);
    const h = Math.round(source.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas_unavailable');

    ctx.drawImage(source, 0, 0, w, h);
    ctx.imageSmoothingEnabled = true;

    // Jedinica velicine: 1% krace stranice (isti izgled na svakoj rezoluciji).
    const u = Math.min(w, h) / 100;
    const inset = drawFrame(ctx, w, h, u);
    const when = new Date().toLocaleString('sr-RS', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
    drawBadge(ctx, logo, w, h, u, inset, [`TIM ${info.teamName}`.toUpperCase(), `CHECKPOINT #${info.step}`, when]);

    const blob = await canvasToBlob(canvas);
    return { blob, base64: await blobToBase64(blob) };
  } finally {
    if ('close' in source) source.close();
  }
}
