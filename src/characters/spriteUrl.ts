import { characterById, PIXEL_COLORS } from './characters';

const cache = new Map<string, string>();

/** PNG (data URL) crteza u pravoj velicini (1 px = 1 piksel); browser ga uvecava ostro. */
export function artUrl(key: string, art: string[], rows?: [number, number]): string {
  const hit = cache.get(key);
  if (hit) return hit;

  const [from, to] = rows ?? [0, art.length];
  const w = art[0].length;
  const h = to - from;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d');
  if (!g) return '';
  for (let y = from; y < to; y++) {
    for (let x = 0; x < w; x++) {
      const ch = art[y][x];
      if (ch === '.') continue;
      g.fillStyle = PIXEL_COLORS[ch];
      g.fillRect(x, y - from, 1, 1);
    }
  }
  const url = canvas.toDataURL('image/png');
  cache.set(key, url);
  return url;
}

export const spriteUrl = (characterId: number, rows?: [number, number]) =>
  artUrl(`char:${characterId}:${rows?.join('-') ?? 'all'}`, characterById(characterId).art, rows);
