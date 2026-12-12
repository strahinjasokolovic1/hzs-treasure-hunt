import { useCallback, useEffect, useState } from 'react';
import { CHARACTERS } from '@/characters/characters';
import { Sprite } from '@/characters/Sprite';
import { PixelButton } from '@/components/Pixel';
import { toApiError } from '@/lib/errors';
import { sfx } from '@/lib/sound';
import './CharacterSelect.scss';

type Props = {
  /** Likovi koje su drugi timovi vec izabrali (uzivo). */
  taken: Set<number>;
  onBack: () => void;
  onConfirm: (characterId: number) => Promise<void>;
};

const COLS = 5;

/**
 * Izbor lika kao u fighting igrama: veliki lik na sceni, mreza portreta ispod,
 * kursor "P1" se pomera strelicama ili dodirom. Zauzeti likovi su sivi i ne mogu da se izaberu.
 * Izabrani lik je i ime tima.
 */
export function CharacterSelect({ taken, onBack, onConfirm }: Props) {
  const firstFree = CHARACTERS.findIndex((c) => !taken.has(c.id));
  const [cursor, setCursor] = useState(Math.max(0, firstFree));
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [animKey, setAnimKey] = useState(0);

  const current = CHARACTERS[cursor];
  const isTaken = taken.has(current.id);

  const move = useCallback(
    (to: number) => {
      if (locked) return;
      const next = (to + CHARACTERS.length) % CHARACTERS.length;
      if (next === cursor) return;
      sfx.move();
      setCursor(next);
      setAnimKey((k) => k + 1);
      setError(null);
    },
    [cursor, locked],
  );

  const confirm = useCallback(async () => {
    if (locked) return;
    if (isTaken) {
      sfx.error();
      setError(`${current.name} je već u igri. Izaberite drugog lika.`);
      return;
    }
    sfx.select();
    setLocked(true);
    setError(null);
    try {
      // Kratka animacija "SPREMAN!" pre prelaska na sledeci ekran.
      await Promise.all([onConfirm(current.id), new Promise((r) => setTimeout(r, 900))]);
    } catch (e) {
      sfx.error();
      setError(toApiError(e).message);
      setLocked(false);
    }
  }, [current, locked, onConfirm, isTaken]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'ArrowRight') move(cursor + 1);
      else if (e.key === 'ArrowLeft') move(cursor - 1);
      else if (e.key === 'ArrowDown') move(cursor + COLS);
      else if (e.key === 'ArrowUp') move(cursor - COLS);
      else if (e.key === 'Enter') void confirm();
      else if (e.key === 'Escape' && !locked) onBack();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirm, cursor, locked, move, onBack]);

  return (
    <main
      className={`cs ${locked ? 'cs--locked' : ''}`}
      style={{ '--accent': current.accent } as React.CSSProperties}
    >
      <header className="cs-head">
        <h2 className="cs-title">Izaberi lika</h2>
        <span className="cs-player">
          <b>P1</b> Lik je i ime vašeg tima
        </span>
      </header>

      <section className={`cs-stage ${isTaken ? 'cs-stage--taken' : ''}`} aria-live="polite">
        <div className="cs-stage-lines" aria-hidden="true" />
        <div className="cs-stage-figure" key={`f${animKey}`}>
          <div className="cs-stage-spot" aria-hidden="true" />
          <Sprite characterId={current.id} className="cs-stage-sprite" alt={current.name} />
          <div className="cs-stage-pedestal" aria-hidden="true" />
        </div>
        <div className="cs-stage-info" key={`i${animKey}`}>
          <span className="cs-stage-num">#{String(current.id).padStart(2, '0')}</span>
          <h3 className="cs-stage-name">{current.name}</h3>
          <p className="cs-stage-tag">{current.tagline}</p>
          <dl className="cs-stats">
            {(Object.entries(current.stats) as [string, number][]).map(([label, value]) => (
              <div key={label} className="cs-stat">
                <dt>{label}</dt>
                <dd>
                  {Array.from({ length: 10 }, (_, i) => (
                    <i key={i} className={i < value ? 'on' : ''} style={{ animationDelay: `${i * 30}ms` }} />
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </div>
        {isTaken && (
          <div className="cs-taken-stamp">
            Zauzet
            <small>već je u igri</small>
          </div>
        )}
        {locked && <div className="cs-ready">Spreman!</div>}
      </section>

      <div className="cs-grid" role="listbox" aria-label="Likovi">
        {CHARACTERS.map((c, i) => {
          const cellTaken = taken.has(c.id);
          return (
            <button
              key={c.id}
              type="button"
              role="option"
              aria-selected={i === cursor}
              aria-label={`${c.name}${cellTaken ? ', zauzet' : ''}`}
              className={`cs-cell ${i === cursor ? 'is-cursor' : ''} ${cellTaken ? 'is-taken' : ''}`}
              style={{ '--cell-accent': c.accent } as React.CSSProperties}
              onClick={() => (i === cursor ? void confirm() : move(i))}
            >
              <Sprite characterId={c.id} portrait className="cs-cell-sprite" />
              {i === cursor && <span className="cs-cell-p1">P1</span>}
              {cellTaken && <span className="cs-cell-x" aria-hidden="true" />}
            </button>
          );
        })}
      </div>

      <p className="cs-error" role="alert">
        {error ?? ' '}
      </p>

      <div className="cs-actions">
        <PixelButton variant="ghost" onClick={onBack} disabled={locked}>
          Nazad
        </PixelButton>
        <PixelButton size="lg" variant={isTaken ? 'primary' : 'green'} onClick={() => void confirm()} disabled={locked || isTaken}>
          {isTaken ? 'Zauzet' : 'Izaberi!'}
        </PixelButton>
      </div>
    </main>
  );
}
