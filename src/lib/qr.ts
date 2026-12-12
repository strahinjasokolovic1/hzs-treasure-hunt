// Citanje QR koda sa fotografije.
// 1) BarcodeDetector API (ugradjen u Chrome/Android i noviji Safari) - brz i precizan.
// 2) Ako ga nema ili ne nadje kod: biblioteka jsQR na nekoliko velicina slike
//    (fotografija sa telefona je velika, a QR na papiru moze biti mali ili ukoso).

type Detector = { detect(source: ImageBitmapSource): Promise<{ rawValue: string }[]> };
type DetectorCtor = new (opts: { formats: string[] }) => Detector;

export async function loadBitmap(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    } catch {
      // pada na nekim formatima (HEIC na starijim browserima) -> <img>
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function withBarcodeDetector(source: ImageBitmap | HTMLImageElement): Promise<string | null> {
  const Ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
  if (!Ctor) return null;
  try {
    const found = await new Ctor({ formats: ['qr_code'] }).detect(source);
    return found[0]?.rawValue ?? null;
  } catch {
    return null;
  }
}

async function withJsQr(source: ImageBitmap | HTMLImageElement): Promise<string | null> {
  const { default: jsQR } = await import('jsqr');
  const w = source.width;
  const h = source.height;
  // Od manje ka vecoj: mala slika je brza, a velika hvata sitan QR.
  for (const max of [800, 1200, 1800, 2600]) {
    const scale = Math.min(1, max / Math.max(w, h));
    const cw = Math.round(w * scale);
    const ch = Math.round(h * scale);
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(source, 0, 0, cw, ch);
    const data = ctx.getImageData(0, 0, cw, ch);
    const code = jsQR(data.data, cw, ch, { inversionAttempts: 'attemptBoth' });
    if (code?.data) return code.data;
    if (scale === 1) break;
  }
  return null;
}

/** Tekst iz QR koda na fotografiji, ili null ako kod nije pronadjen. */
export async function decodeQrFromFile(file: Blob): Promise<string | null> {
  const source = await loadBitmap(file);
  try {
    return (await withBarcodeDetector(source)) ?? (await withJsQr(source));
  } finally {
    if ('close' in source) source.close();
  }
}
