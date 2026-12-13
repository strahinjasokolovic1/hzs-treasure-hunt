import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { characterById, teamName } from '@/characters/characters';
import { Sprite } from '@/characters/Sprite';
import { HintImage } from '@/components/HintImage';
import { PixelButton, PixelPanel, SlimeTitle, Spinner } from '@/components/Pixel';
import { me as fetchMe, hintImage, logout, requestRoute, scan, uploadPhoto } from '@/lib/api';
import { messageFor, toApiError } from '@/lib/errors';
import { composePhoto } from '@/lib/photo';
import { decodeQrFromFile } from '@/lib/qr';
import type { StoredSession } from '@/lib/session';
import { isMuted, setMuted, sfx } from '@/lib/sound';
import { TOTAL_CHECKPOINTS, type Game as GameState, type Hint, type Me, type PublicTeam } from '@/lib/types';
import { TreasureMap } from '@/map/TreasureMap';
import './Game.scss';

type Props = {
  session: StoredSession;
  teams: PublicTeam[] | null;
  game: GameState | null;
  online: boolean;
  onLogout: () => void;
};

type ScanState =
  | { kind: 'idle' }
  | { kind: 'reading' }
  | { kind: 'checking' }
  | { kind: 'manual'; error?: string }
  | { kind: 'success'; step: number; finished: boolean; hint?: Hint }
  // Fotka je sacuvana: sada se otkljucava skeniranje QR koda.
  | { kind: 'photo-sent' }
  | { kind: 'error'; message: string; decoded?: boolean }
  // Fotka sa checkpointa: fotka iz kamere -> pregled -> slanje (pa tek onda QR).
  | { kind: 'composing' }
  | { kind: 'photo-preview'; step: number; url: string; base64: string }
  | { kind: 'uploading'; url: string }
  | { kind: 'photo-error'; message: string };

// Fotka iz galerije starija od ovoga se ne prihvata: slika se pravi tokom igre.
const PHOTO_MAX_AGE_MS = 10 * 60 * 1000;

export function Game({ session, teams, game, online, onLogout }: Props) {
  const [me, setMe] = useState<Me | null>(null);
  const [scanState, setScanState] = useState<ScanState>({ kind: 'idle' });
  const [menuOpen, setMenuOpen] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [muted, setMutedState] = useState(isMuted());
  const fileRef = useRef<HTMLInputElement>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const routeRequested = useRef(false);

  const liveMe = teams?.find((t) => t.id === session.teamId);
  // Veci od dva: odgovor na skeniranje/fotku stigne pre osvezavanja uzivo (realtime).
  // Posle "Nove runde" se me ponovo ucita (menja se status igre), pa ostaje tacno.
  const progress = Math.max(liveMe?.progress ?? 0, me?.team.progress ?? 0);
  const status = game?.status ?? 'lobby';

  const refreshMe = useCallback(async () => {
    try {
      setMe(await fetchMe(session.token));
    } catch (e) {
      if (toApiError(e).code === 'invalid_session') onLogout();
    }
  }, [session.token, onLogout]);

  // Hintovi se osvezavaju kad se promeni status igre ili napredak tima (npr. skenirao drugi telefon).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- ucitavanje sa servera
    void refreshMe();
  }, [refreshMe, status, progress]);

  // Tim prijavljen posle pocetka igre: trazi svoju nasumicnu rutu.
  useEffect(() => {
    if (status !== 'running' || !me || me.has_route || routeRequested.current) return;
    routeRequested.current = true;
    requestRoute(session.token)
      .then(refreshMe)
      .catch(() => {
        window.setTimeout(() => {
          routeRequested.current = false;
          void refreshMe();
        }, 3000);
      });
  }, [status, me, session.token, refreshMe]);

  const team = liveMe ?? me?.team;
  const character = team ? characterById(team.character_id) : null;
  const hints = me?.hints ?? [];
  const currentHint = hints.find((h) => h.step === progress + 1);
  const previousHints = hints.filter((h) => h.step <= progress).reverse();
  const finished = progress >= TOTAL_CHECKPOINTS;
  // Na svakom checkpointu prvo fotka, pa QR: dok fotka nije poslata, skeniranje se ne vidi.
  const photoDone = !!me?.photo_done;

  // Pregled fotke je blob URL (isti dok traje slanje); oslobadja se kad se pregled zatvori.
  const previewUrl = scanState.kind === 'photo-preview' || scanState.kind === 'uploading' ? scanState.url : null;
  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const ranking = useMemo(
    () =>
      [...(teams ?? [])].sort(
        (a, b) =>
          b.progress - a.progress ||
          (a.finished_at ?? '9').localeCompare(b.finished_at ?? '9') ||
          (a.created_at ?? '').localeCompare(b.created_at ?? ''),
      ),
    [teams],
  );
  const finishRank = team?.finished_at
    ? ranking.filter((t) => t.finished_at && t.finished_at <= team.finished_at!).length
    : null;

  const submitPayload = async (payload: string, fromManual = false) => {
    setScanState({ kind: 'checking' });
    try {
      const res = await scan(session.token, payload);
      if (res.ok) {
        if (res.finished) sfx.fanfare();
        else sfx.success();
        setMe((m) => (m ? { ...m, team: res.team, hints: res.hints } : m));
        setScanState({
          kind: 'success',
          step: res.step,
          finished: res.finished,
          hint: res.hints.find((h) => h.step === res.step + 1),
        });
      } else {
        sfx.error();
        if (res.error === 'photo_required') void refreshMe();
        if (fromManual) setScanState({ kind: 'manual', error: messageFor(res.error) });
        else setScanState({ kind: 'error', message: messageFor(res.error), decoded: true });
      }
    } catch (e) {
      sfx.error();
      const err = toApiError(e);
      if (err.code === 'invalid_session') return onLogout();
      setScanState({ kind: 'error', message: err.message });
    }
  };

  const onPhoto = async (file: File | undefined) => {
    if (!file) return;
    setScanState({ kind: 'reading' });
    const text = await decodeQrFromFile(file).catch(() => null);
    if (!text) {
      sfx.error();
      setScanState({
        kind: 'error',
        message: 'Na slici nije pronađen QR kod. Slikajte ga izbliza, ceo u kadru i bez odsjaja.',
      });
      return;
    }
    await submitPayload(text);
  };

  const openCamera = () => {
    if (fileRef.current) {
      fileRef.current.value = '';
      fileRef.current.click();
    }
  };

  const openPhotoCamera = () => {
    if (photoRef.current) {
      photoRef.current.value = '';
      photoRef.current.click();
    }
  };

  const onTeamPhoto = async (file: File | undefined) => {
    if (!file || !currentHint || !team) return;
    if (file.lastModified && Date.now() - file.lastModified > PHOTO_MAX_AGE_MS) {
      sfx.error();
      setScanState({ kind: 'photo-error', message: messageFor('photo_not_fresh') });
      return;
    }
    setScanState({ kind: 'composing' });
    try {
      const photo = await composePhoto(file, { teamName: teamName(team.character_id), step: currentHint.step });
      setScanState({ kind: 'photo-preview', step: currentHint.step, url: URL.createObjectURL(photo.blob), base64: photo.base64 });
    } catch {
      sfx.error();
      setScanState({ kind: 'photo-error', message: 'Fotka nije mogla da se obradi. Slikajte ponovo.' });
    }
  };

  const sendPhoto = async (url: string, base64: string) => {
    setScanState({ kind: 'uploading', url });
    try {
      const res = await uploadPhoto(session.token, base64);
      if (res.ok) {
        sfx.success();
        setMe((m) => (m ? { ...m, photo_done: true } : m));
        setScanState({ kind: 'photo-sent' });
        void refreshMe();
      } else {
        sfx.error();
        void refreshMe();
        setScanState({ kind: 'photo-error', message: messageFor(res.error) });
      }
    } catch (e) {
      sfx.error();
      const err = toApiError(e);
      if (err.code === 'invalid_session') return onLogout();
      setScanState({ kind: 'photo-error', message: err.message });
    }
  };

  return (
    <div className="gm">
      <header className="gm-head">
        <button type="button" className="gm-avatar" onClick={() => setMenuOpen(true)} aria-label="Meni">
          {team && <Sprite characterId={team.character_id} portrait />}
        </button>
        <div className="gm-head-info">
          <strong className="gm-team-name">{team ? teamName(team.character_id) : '...'}</strong>
          <span className="gm-pips" aria-label={`${progress} od ${TOTAL_CHECKPOINTS}`}>
            {Array.from({ length: TOTAL_CHECKPOINTS }, (_, i) => (
              <i key={i} className={i < progress ? 'on' : ''} />
            ))}
            <em>
              {progress}/{TOTAL_CHECKPOINTS}
            </em>
          </span>
        </div>
        <button type="button" className="gm-code-chip" onClick={() => setShowCode((v) => !v)}>
          <span>KOD</span>
          <b>{showCode ? session.code : '••••'}</b>
        </button>
        <button type="button" className="gm-menu-btn" onClick={() => setMenuOpen(true)} aria-label="Meni">
          <i />
          <i />
          <i />
        </button>
      </header>

      {!online && <div className="gm-offline">Nema veze sa serverom, pokušavam ponovo...</div>}

      <main className="gm-body">
        <div className="gm-map-wrap">
          {teams ? (
            <TreasureMap teams={teams} myTeamId={session.teamId} myProgress={progress} />
          ) : (
            <div className="gm-map-loading">
              <Spinner label="Učitavam mapu..." />
            </div>
          )}
        </div>

        <section className="gm-panel">
          {status === 'lobby' && (
            <PixelPanel tone="dark" className="gm-wait">
              <SlimeTitle as="h2" className="gm-wait-title">
                Čekamo start
              </SlimeTitle>
              <p>
                Organizatori će uskoro pokrenuti igru. Tada dobijate <b>prvi hint</b> i svoj tajni redosled checkpointa.
              </p>
              <p className="gm-wait-code">
                Kod za ostale telefone u timu: <b>{session.code}</b>
              </p>
              <Spinner />
            </PixelPanel>
          )}

          {status !== 'lobby' && finished && (
            <PixelPanel tone="green" className="gm-finished">
              <SlimeTitle as="h2" className="gm-finished-title">
                Blago je vaše!
              </SlimeTitle>
              <p>
                Pronašli ste svih 5 checkpointa
                {finishRank ? (
                  <>
                    {' '}
                    kao <b>{finishRank}. tim</b>
                  </>
                ) : null}
                . Javite se organizatorima!
              </p>
            </PixelPanel>
          )}

          {status === 'running' && !finished && (
            <>
              {currentHint ? (
                <PixelPanel tone="green" className="gm-hint">
                  <span className="gm-hint-label">Hint #{currentHint.step}</span>
                  <p className="gm-hint-text">{currentHint.text}</p>
                  {currentHint.image && <HintPicture token={session.token} hint={currentHint} />}
                </PixelPanel>
              ) : (
                <PixelPanel tone="dark" className="gm-wait">
                  <Spinner label="Dobijate redosled checkpointa..." />
                </PixelPanel>
              )}

              {currentHint && !photoDone && (
                <>
                  <p className="gm-step-note">
                    <b>Korak 1:</b> na lokaciji uradite zadatak i slikajte se kamerom iz aplikacije.
                  </p>
                  <PixelButton size="lg" variant="green" className="gm-scan-btn" onClick={openPhotoCamera}>
                    <span className="gm-photo-icon" aria-hidden="true" />
                    Slikaj fotku
                  </PixelButton>
                </>
              )}

              {currentHint && photoDone && (
                <>
                  <p className="gm-step-note">
                    <span className="gm-step-done">✓ Fotka poslata.</span> <b>Korak 2:</b> skenirajte QR kod koji vam
                    pokaže osoba na checkpointu.
                  </p>
                  <PixelButton size="lg" variant="green" className="gm-scan-btn" onClick={openCamera}>
                    <span className="gm-scan-icon" aria-hidden="true" />
                    Slikaj QR kod
                  </PixelButton>
                  <button type="button" className="gm-link" onClick={() => setScanState({ kind: 'manual' })}>
                    QR ne radi? Unesite kod ručno
                  </button>
                </>
              )}
            </>
          )}

          {status === 'finished' && !finished && (
            <PixelPanel tone="dark" className="gm-wait">
              <SlimeTitle as="h2" className="gm-wait-title">
                Kraj igre
              </SlimeTitle>
              <p>
                Igra je završena. Pronašli ste {progress} od {TOTAL_CHECKPOINTS} checkpointa.
              </p>
            </PixelPanel>
          )}

          {previousHints.length > 0 && (
            <details className="gm-history">
              <summary>Prethodni hintovi ({previousHints.length})</summary>
              <ol>
                {previousHints.map((h) => (
                  <li key={h.step}>
                    <b>#{h.step}</b> {h.text}
                  </li>
                ))}
              </ol>
            </details>
          )}

        </section>
      </main>

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => void onPhoto(e.target.files?.[0])}
      />
      <input
        ref={photoRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => void onTeamPhoto(e.target.files?.[0])}
      />

      {scanState.kind !== 'idle' && (
        <ScanOverlay
          token={session.token}
          state={scanState}
          onClose={() => setScanState({ kind: 'idle' })}
          onRetry={openCamera}
          onManual={() => setScanState({ kind: 'manual' })}
          onManualSubmit={(code) => void submitPayload(code, true)}
          onPhoto={openPhotoCamera}
          onSendPhoto={(url, base64) => void sendPhoto(url, base64)}
        />
      )}

      {menuOpen && (
        <div className="gm-sheet-backdrop" onClick={() => setMenuOpen(false)}>
          <PixelPanel tone="purple" className="gm-sheet">
            <div onClick={(e) => e.stopPropagation()}>
              <div className="gm-sheet-team">
                {character && <Sprite characterId={character.id} className="gm-sheet-sprite" />}
                <div>
                  <strong>{character?.name}</strong>
                  <span>{character?.tagline}</span>
                  <span className="gm-sheet-code">
                    Kod tima: <b>{session.code}</b>
                  </span>
                </div>
              </div>
              <div className="gm-sheet-actions">
                <PixelButton
                  variant="ghost"
                  onClick={() => {
                    setMuted(!muted);
                    setMutedState(!muted);
                  }}
                >
                  Zvuk: {muted ? 'isključen' : 'uključen'}
                </PixelButton>
                <PixelButton
                  variant="danger"
                  onClick={() => {
                    if (window.confirm(`Odjaviti se sa ovog telefona? Ponovo ulazite kodom ${session.code}.`)) {
                      void logout(session.token).catch(() => undefined);
                      onLogout();
                    }
                  }}
                >
                  Odjavi se
                </PixelButton>
                <PixelButton onClick={() => setMenuOpen(false)}>Zatvori</PixelButton>
              </div>
            </div>
          </PixelPanel>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

/** Slika uz hint (npr. rebus); kljuc je tim + korak, pa se ne ucitava ponovo. */
function HintPicture({ token, hint }: { token: string; hint: Hint }) {
  return (
    <HintImage
      cacheKey={`${token}:${hint.step}`}
      load={() => hintImage(token, hint.step)}
      alt={`Slika uz hint #${hint.step}`}
    />
  );
}

function ScanOverlay({
  token,
  state,
  onClose,
  onRetry,
  onManual,
  onManualSubmit,
  onPhoto,
  onSendPhoto,
}: {
  token: string;
  state: ScanState;
  onClose: () => void;
  onRetry: () => void;
  onManual: () => void;
  onManualSubmit: (code: string) => void;
  onPhoto: () => void;
  onSendPhoto: (url: string, base64: string) => void;
}) {
  const [manual, setManual] = useState('');

  return (
    <div className="gm-overlay" role="dialog" aria-modal="true">
      {(state.kind === 'reading' || state.kind === 'checking') && (
        <div className="gm-overlay-box">
          <div className="gm-scanner" aria-hidden="true">
            <i />
          </div>
          <Spinner label={state.kind === 'reading' ? 'Čitam QR kod...' : 'Proveravam checkpoint...'} />
        </div>
      )}

      {state.kind === 'composing' && (
        <div className="gm-overlay-box">
          <Spinner label="Pripremam fotku..." />
        </div>
      )}

      {(state.kind === 'photo-preview' || state.kind === 'uploading') && (
        <PixelPanel tone="dark" className="gm-overlay-box gm-photo-preview">
          <img src={state.url} alt="Vaša fotka sa HZS okvirom" />
          {state.kind === 'uploading' ? (
            <Spinner label="Šaljem fotku..." />
          ) : (
            <div className="gm-overlay-actions">
              <PixelButton variant="green" onClick={() => onSendPhoto(state.url, state.base64)}>
                Pošalji
              </PixelButton>
              <PixelButton variant="ghost" onClick={onPhoto}>
                Slikaj ponovo
              </PixelButton>
            </div>
          )}
        </PixelPanel>
      )}

      {state.kind === 'photo-error' && (
        <PixelPanel tone="dark" className="gm-overlay-box gm-error">
          <SlimeTitle as="h2" className="gm-error-title">
            Ups!
          </SlimeTitle>
          <p>{state.message}</p>
          <div className="gm-overlay-actions">
            <PixelButton variant="green" onClick={onPhoto}>
              Slikaj ponovo
            </PixelButton>
            <PixelButton variant="ghost" onClick={onClose}>
              Zatvori
            </PixelButton>
          </div>
        </PixelPanel>
      )}

      {state.kind === 'photo-sent' && (
        <PixelPanel tone="green" className="gm-overlay-box gm-success">
          <span className="gm-success-burst" aria-hidden="true" />
          <SlimeTitle as="h2" className="gm-success-title">
            Fotka je tu!
          </SlimeTitle>
          <p>Sada skenirajte QR kod koji vam pokaže osoba na checkpointu.</p>
          <div className="gm-overlay-actions">
            <PixelButton variant="green" onClick={onRetry}>
              Slikaj QR kod
            </PixelButton>
            <PixelButton variant="ghost" onClick={onClose}>
              Kasnije
            </PixelButton>
          </div>
        </PixelPanel>
      )}

      {state.kind === 'success' && (
        <PixelPanel tone="green" className="gm-overlay-box gm-success">
          <span className="gm-success-burst" aria-hidden="true" />
          <SlimeTitle as="h2" className="gm-success-title">
            {state.finished ? 'Blago!' : `Checkpoint ${state.step}/${TOTAL_CHECKPOINTS}`}
          </SlimeTitle>
          {state.finished ? (
            <p>
              Pronašli ste svih pet checkpointa! Brzo do organizatora!
            </p>
          ) : (
            <>
              <p>
                Bravo! Novi hint je otključan:
              </p>
              {state.hint && <p className="gm-success-hint">{state.hint.text}</p>}
              {state.hint?.image && <HintPicture token={token} hint={state.hint} />}
            </>
          )}
          <PixelButton onClick={onClose}>Nastavi</PixelButton>
        </PixelPanel>
      )}

      {state.kind === 'error' && (
        <PixelPanel tone="dark" className="gm-overlay-box gm-error">
          <SlimeTitle as="h2" className="gm-error-title">
            {state.decoded ? 'Pogrešan kod' : 'Ups!'}
          </SlimeTitle>
          <p>{state.message}</p>
          <div className="gm-overlay-actions">
            <PixelButton variant="green" onClick={onRetry}>
              Slikaj ponovo
            </PixelButton>
            <PixelButton variant="ghost" onClick={onManual}>
              Unesi ručno
            </PixelButton>
            <PixelButton variant="ghost" onClick={onClose}>
              Zatvori
            </PixelButton>
          </div>
        </PixelPanel>
      )}

      {state.kind === 'manual' && (
        <PixelPanel tone="purple" className="gm-overlay-box gm-manual">
          <h2>Kod sa checkpointa</h2>
          <p>Ispod QR koda na papiru piše kod od 8 znakova.</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (manual.trim()) onManualSubmit(manual.trim());
            }}
          >
            <input
              autoFocus
              value={manual}
              maxLength={20}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              placeholder="npr. K7MPQ2XA"
              onChange={(e) => setManual(e.target.value.toUpperCase())}
              aria-label="Kod checkpointa"
            />
            <p className="gm-manual-error">{state.error ?? ' '}</p>
            <div className="gm-overlay-actions">
              <PixelButton type="submit" variant="green" disabled={!manual.trim()}>
                Proveri
              </PixelButton>
              <PixelButton type="button" variant="ghost" onClick={onClose}>
                Otkaži
              </PixelButton>
            </div>
          </form>
        </PixelPanel>
      )}
    </div>
  );
}
