import { useEffect, useState } from 'react';
import { Spinner } from './Pixel';
import './HintImage.scss';

type ImageData = { mime: string; data: string };

// Ucitane slike se pamte dok je aplikacija otvorena (hint se prikazuje na vise mesta).
const cache = new Map<string, string>();

/** Slika uz hint (npr. rebus). Ucitava se posebno, tek kad treba da se prikaze. */
export function HintImage({ cacheKey, load, alt }: { cacheKey: string; load: () => Promise<ImageData>; alt: string }) {
  const [loaded, setLoaded] = useState<{ key: string; src: string | null } | null>(null);
  const cached = cache.get(cacheKey);

  useEffect(() => {
    if (cache.has(cacheKey)) return;
    let cancelled = false;
    load()
      .then((img) => {
        const src = `data:${img.mime};base64,${img.data}`;
        cache.set(cacheKey, src);
        if (!cancelled) setLoaded({ key: cacheKey, src });
      })
      .catch(() => !cancelled && setLoaded({ key: cacheKey, src: null }));
    return () => {
      cancelled = true;
    };
    // load se menja na svaki render; slika zavisi samo od kljuca
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey]);

  const src = cached ?? (loaded?.key === cacheKey ? loaded.src : undefined);

  return (
    <div className="hint-img">
      {src ? (
        <img src={src} alt={alt} />
      ) : src === null ? (
        <span>Slika nije mogla da se učita.</span>
      ) : (
        <Spinner label="Učitavam sliku..." />
      )}
    </div>
  );
}
