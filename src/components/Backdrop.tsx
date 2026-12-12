import { useEffect, useRef } from 'react';
import './Backdrop.scss';

// Pozadina cele aplikacije: pixel art na platnu, nacrtan jednom za velicinu ekrana.
// Tamna ljubicasta noc sa izmaglicom pri dnu, prelazi u ditheringu.

const PX = 4; // jedan piksel pozadine = 4 CSS piksela

const C = {
  purple: '#633174',
  darkPurple: '#3B0D4A',
  deepPurple: '#2A0A35',
  night: '#1F0828',
};

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const dither = (x: number, y: number) => (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;

function draw(canvas: HTMLCanvasElement, w: number, h: number) {
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const img = ctx.createImageData(w, h);
  const rgb = (hex: string) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
  const colors = Object.fromEntries(Object.entries(C).map(([k, v]) => [k, rgb(v)])) as Record<keyof typeof C, number[]>;

  for (let y = 0; y < h; y++) {
    const t = y / h;
    for (let x = 0; x < w; x++) {
      const d = dither(x, y);
      let c: keyof typeof C = 'night';
      if (t > 0.35) c = d < (t - 0.35) * 2.2 ? 'deepPurple' : 'night';
      if (t > 0.62) c = d < (t - 0.62) * 2.4 ? 'darkPurple' : 'deepPurple';
      if (t > 0.86) c = d < (t - 0.86) * 3.2 ? 'purple' : 'darkPurple';
      const i = (y * w + x) * 4;
      const [r, g, b] = colors[c];
      img.data[i] = r;
      img.data[i + 1] = g;
      img.data[i + 2] = b;
      img.data[i + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
}

export function Backdrop() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const render = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      draw(canvas, Math.ceil(window.innerWidth / PX), Math.ceil(window.innerHeight / PX));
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
    </div>
  );
}
