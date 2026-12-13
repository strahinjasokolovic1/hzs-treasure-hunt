import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { characterById, teamName } from '@/characters/characters';
import { Sprite } from '@/characters/Sprite';
import { HintImage } from '@/components/HintImage';
import { PixelButton, PixelPanel, SlimeTitle, Spinner } from '@/components/Pixel';
import { admin, adminStart, type AdminCheckpoint, type AdminPhoto, type AdminState } from '@/lib/api';
import { messageFor, toApiError } from '@/lib/errors';
import { imageToJpegBase64 } from '@/lib/photo';
import { TOTAL_CHECKPOINTS } from '@/lib/types';
import { useLive } from '@/lib/useLive';
import { TreasureMap } from '@/map/TreasureMap';
import './Admin.scss';

const PW_KEY = 'hzs-th-admin';

const STATUS_LABEL = { lobby: 'Čeka start', running: 'U toku', finished: 'Završena' } as const;

const RESULT_LABEL: Record<string, string> = {
  ok: 'pronađen',
  wrong_checkpoint: 'pogrešan redosled',
  already_scanned: 'već skeniran',
  unknown_code: 'nepoznat kod',
  photo: 'fotka poslata',
  photo_step: 'skenirao QR umesto fotke',
};

const time = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('sr-RS', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '–';

export default function Admin() {
  const [password, setPassword] = useState<string | null>(() => sessionStorage.getItem(PW_KEY));

  if (!password) {
    return (
      <AdminLogin
        onLogin={(pw) => {
          sessionStorage.setItem(PW_KEY, pw);
          setPassword(pw);
        }}
      />
    );
  }
  return (
    <Dashboard
      password={password}
      onLogout={() => {
        sessionStorage.removeItem(PW_KEY);
        setPassword(null);
      }}
    />
  );
}

function AdminLogin({ onLogin }: { onLogin: (pw: string) => void }) {
  const [pw, setPw] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <main className="adm adm-login">
      <SlimeTitle className="adm-login-title">Admin</SlimeTitle>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await admin.check(pw);
            onLogin(pw);
          } catch (err) {
            setError(toApiError(err).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <input
          type="password"
          autoFocus
          value={pw}
          onChange={(e) => setPw(e.target.value)}
          placeholder="Lozinka"
          aria-label="Admin lozinka"
          className="adm-input"
        />
        <PixelButton type="submit" disabled={!pw || busy}>
          {busy ? '...' : 'Uđi'}
        </PixelButton>
        <p className="adm-error">{error ?? ' '}</p>
      </form>
    </main>
  );
}

function Dashboard({ password, onLogout }: { password: string; onLogout: () => void }) {
  const live = useLive();
  const [state, setState] = useState<AdminState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setState(await admin.state(password));
    } catch (e) {
      const err = toApiError(e);
      if (err.code === 'admin_unauthorized') onLogout();
    }
  }, [password, onLogout]);

  // Osvezavanje: na svaku promenu uzivo (live.teams/live.game) i na 5 s (skeniranja nisu javna).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- ucitavanje sa servera
    void load();
  }, [load, live.teams, live.game]);

  useEffect(() => {
    const t = window.setInterval(load, 5000);
    return () => window.clearInterval(t);
  }, [load]);

  const run = async (label: string, fn: () => Promise<unknown>, success: string) => {
    setBusy(label);
    setNotice(null);
    try {
      await fn();
      setNotice({ ok: true, text: success });
      await load();
    } catch (e) {
      setNotice({ ok: false, text: toApiError(e).message });
    } finally {
      setBusy(null);
    }
  };

  if (!state) {
    return (
      <main className="adm adm-loading">
        <Spinner label="Učitavanje..." />
      </main>
    );
  }

  // photos/photo ne postoje dok se ne primeni migracija za foto-checkpoint.
  const { game, teams, checkpoints, scans, photos = [] } = state;

  return (
    <main className="adm">
      <header className="adm-head">
        <SlimeTitle as="h1" className="adm-title">
          Treasure Hunt · Admin
        </SlimeTitle>
        <div className="adm-head-actions">
          <Link to="/admin/qr" className="adm-link">
            Štampaj QR kodove
          </Link>
          <button type="button" className="adm-link" onClick={onLogout}>
            Odjava
          </button>
        </div>
      </header>

      {notice && (
        <p className={`adm-notice ${notice.ok ? 'is-ok' : 'is-error'}`} onClick={() => setNotice(null)}>
          {notice.text}
        </p>
      )}

      <div className="adm-grid">
        <section className="adm-col">
          <PixelPanel tone="dark" className="adm-card">
            <h2>Igra</h2>
            <p className="adm-status">
              Status: <b className={`adm-status-${game.status}`}>{STATUS_LABEL[game.status]}</b>
              {game.started_at && <span> · start {time(game.started_at)}</span>}
            </p>
            <p className="adm-muted">
              Timova: {teams.length} · završilo: {teams.filter((t) => t.finished_at).length}
            </p>
            <div className="adm-actions">
              {game.status === 'lobby' && (
                <PixelButton
                  variant="green"
                  size="lg"
                  disabled={!!busy || teams.length === 0}
                  onClick={() =>
                    window.confirm(`Pokrenuti igru? Svaki od ${teams.length} timova dobija nasumičan, jedinstven redosled checkpointa i prvi hint.`) &&
                    run('start', () => adminStart(password), 'Igra je pokrenuta! Timovi su dobili rute i prvi hint.')
                  }
                >
                  {busy === 'start' ? '...' : 'Pokreni igru'}
                </PixelButton>
              )}
              {game.status === 'running' && (
                <PixelButton
                  variant="danger"
                  disabled={!!busy}
                  onClick={() =>
                    window.confirm('Završiti igru? Skeniranje se zaključava.') &&
                    run('finish', () => admin.setStatus(password, 'finished'), 'Igra je završena.')
                  }
                >
                  Završi igru
                </PixelButton>
              )}
              {game.status === 'finished' && (
                <PixelButton
                  disabled={!!busy}
                  onClick={() => run('resume', () => admin.setStatus(password, 'running'), 'Igra je nastavljena.')}
                >
                  Nastavi igru
                </PixelButton>
              )}
              <PixelButton
                variant="ghost"
                disabled={!!busy}
                onClick={() =>
                  window.confirm('Nova runda: timovi ostaju, a napredak, rute i log se brišu. Nastaviti?') &&
                  run('reset', () => admin.reset(password, false), 'Nova runda: igra čeka start.')
                }
              >
                Nova runda
              </PixelButton>
              <PixelButton
                variant="ghost"
                disabled={!!busy}
                onClick={() =>
                  window.prompt('Brišu se SVI timovi i njihovi kodovi. Upišite OBRIŠI za potvrdu.') === 'OBRIŠI' &&
                  run('wipe', () => admin.reset(password, true), 'Svi timovi su obrisani.')
                }
              >
                Obriši sve timove
              </PixelButton>
            </div>
          </PixelPanel>

          <PixelPanel tone="dark" className="adm-card adm-map">
            <h2>Mapa uživo</h2>
            <TreasureMap teams={live.teams ?? teams} />
          </PixelPanel>
        </section>

        <section className="adm-col adm-col--wide">
          <PixelPanel tone="dark" className="adm-card">
            <h2>Timovi ({teams.length})</h2>
            {teams.length === 0 ? (
              <p className="adm-muted">Još nema prijavljenih timova.</p>
            ) : (
              <div className="adm-table-wrap">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th />
                      <th>Tim</th>
                      <th>Kod</th>
                      <th>Redosled checkpointa</th>
                      <th>Napredak</th>
                      <th>Uređaji</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {teams.map((t) => (
                      <tr key={t.id}>
                        <td>
                          <Sprite characterId={t.character_id} portrait className="adm-sprite" />
                        </td>
                        <td>
                          <b>{teamName(t.character_id)}</b>
                          <small>{characterById(t.character_id).tagline}</small>
                        </td>
                        <td className="adm-code">{t.code}</td>
                        <td>
                          {t.route ? (
                            <span className="adm-route">
                              {t.route.map((cp, i) => (
                                <i
                                  key={i}
                                  className={[
                                    i < t.progress ? 'done' : i === t.progress ? 'next' : '',
                                    checkpoints.find((c) => c.id === cp)?.photo ? 'photo' : '',
                                  ].join(' ')}
                                  title={checkpoints.find((c) => c.id === cp)?.name}
                                >
                                  {cp}
                                </i>
                              ))}
                            </span>
                          ) : (
                            <span className="adm-muted">nema (čeka start)</span>
                          )}
                        </td>
                        <td>
                          {t.finished_at ? (
                            <b className="adm-done">★ {time(t.finished_at)}</b>
                          ) : (
                            `${t.progress}/${TOTAL_CHECKPOINTS}`
                          )}
                        </td>
                        <td className="adm-muted">
                          {t.devices}
                          <small>{time(t.last_seen_at)}</small>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="adm-del"
                            disabled={!!busy}
                            onClick={() =>
                              window.confirm(`Obrisati tim ${teamName(t.character_id)}? Lik postaje slobodan za drugi tim.`) &&
                              run('del', () => admin.deleteTeam(password, t.id), `Tim ${teamName(t.character_id)} je obrisan.`)
                            }
                            aria-label={`Obriši ${teamName(t.character_id)}`}
                          >
                            ✕
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </PixelPanel>

          <PixelPanel tone="dark" className="adm-card">
            <h2>Checkpointi i hintovi</h2>
            <p className="adm-muted">
              Hint checkpointa vodi <b>do</b> tog checkpointa. Tim dobija hint za svoj prvi checkpoint na startu, a
              posle svakog skeniranja hint za sledeći po svom redosledu.
            </p>
            <p className="adm-muted">
              <b>Foto-checkpoint</b> nema QR kod: tim dobija zagonetku kao i za ostale, a na lokaciji se slika
              kamerom iz aplikacije (sa HZS okvirom). Slanjem fotke završava checkpoint, a fotka stiže ovde.
            </p>
            <p className="adm-muted">
              Uz hint može da ide i <b>slika</b> (npr. rebus): tim je vidi ispod zagonetke kad otključa taj hint.
            </p>
            <div className="adm-cps">
              {checkpoints.map((cp) => (
                <CheckpointEditor
                  key={cp.id}
                  cp={cp}
                  password={password}
                  disabled={!!busy}
                  onSetImage={(image) =>
                    run(
                      'img',
                      () => admin.setHintImage(password, cp.id, image),
                      image ? `Slika uz hint ${cp.id} je sačuvana.` : `Slika uz hint ${cp.id} je uklonjena.`,
                    )
                  }
                  onSave={(name, hint, photo) =>
                    run('cp', () => admin.saveCheckpoint(password, cp.id, name, hint, photo), `Checkpoint ${cp.id} je sačuvan.`)
                  }
                  onRegenerate={() =>
                    window.confirm('Nova tajna znači da stari odštampani QR kod više ne važi. Nastaviti?') &&
                    run('secret', () => admin.regenerateSecret(password, cp.id), `Checkpoint ${cp.id} ima novi QR kod. Odštampajte ga ponovo.`)
                  }
                />
              ))}
            </div>
          </PixelPanel>

          <PixelPanel tone="dark" className="adm-card">
            <h2>Poslednja skeniranja</h2>
            {scans.length === 0 ? (
              <p className="adm-muted">Još nema skeniranja.</p>
            ) : (
              <ul className="adm-log">
                {scans.map((s, i) => (
                  <li key={i} className={s.result === 'ok' || s.result === 'photo' ? 'is-ok' : 'is-bad'}>
                    <span>{time(s.created_at)}</span>
                    <b>{teamName(s.character_id)}</b>
                    <span>{s.checkpoint_id ? `CP ${s.checkpoint_id}` : '–'}</span>
                    <em>{RESULT_LABEL[s.result] ?? s.result}</em>
                  </li>
                ))}
              </ul>
            )}
          </PixelPanel>

          <PixelPanel tone="dark" className="adm-card">
            <h2>Fotke timova ({photos.length})</h2>
            {photos.length === 0 ? (
              <p className="adm-muted">Još nema fotki sa foto-checkpointa.</p>
            ) : (
              <div className="adm-photos">
                {photos.map((p) => (
                  <PhotoCard
                    key={p.id}
                    photo={p}
                    password={password}
                    disabled={!!busy}
                    onDelete={() =>
                      window.confirm(`Obrisati fotku tima ${teamName(p.character_id)}? Napredak tima se ne menja.`) &&
                      run('photo', () => admin.deletePhoto(password, p.id), 'Fotka je obrisana.')
                    }
                  />
                ))}
              </div>
            )}
          </PixelPanel>

          <PasswordChange password={password} onChanged={onLogout} />
        </section>
      </div>
    </main>
  );
}

function CheckpointEditor({
  cp,
  password,
  disabled,
  onSave,
  onSetImage,
  onRegenerate,
}: {
  cp: AdminCheckpoint;
  password: string;
  disabled: boolean;
  onSave: (name: string, hint: string, photo: boolean) => void;
  onSetImage: (image: string | null) => Promise<unknown>;
  onRegenerate: () => void;
}) {
  const imageRef = useRef<HTMLInputElement>(null);
  // Menja se posle svake izmene slike, pa se pregled ucitava ponovo.
  const [imageVersion, setImageVersion] = useState(0);
  const [name, setName] = useState(cp.name);
  const [hint, setHint] = useState(cp.hint);
  const [photo, setPhoto] = useState(!!cp.photo);
  const dirty = name !== cp.name || hint !== cp.hint || photo !== !!cp.photo;

  return (
    <form
      className="adm-cp"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(name, hint, photo);
      }}
    >
      <div className="adm-cp-head">
        <span className="adm-cp-num">{cp.id}</span>
        <input className="adm-input" value={name} onChange={(e) => setName(e.target.value)} aria-label={`Lokacija checkpointa ${cp.id}`} placeholder="Lokacija (vide samo organizatori)" />
      </div>
      <label className="adm-cp-photo">
        <input type="checkbox" checked={photo} onChange={(e) => setPhoto(e.target.checked)} />
        Foto-checkpoint (bez QR koda, tim šalje fotku)
      </label>
      <textarea
        className="adm-input"
        rows={3}
        value={hint}
        onChange={(e) => setHint(e.target.value)}
        aria-label={`Hint za checkpoint ${cp.id}`}
        placeholder={photo ? 'Zagonetka koja vodi do mesta gde se tim slika' : 'Zagonetka koja vodi do ovog checkpointa'}
      />
      {cp.has_image && (
        <HintImage
          cacheKey={`admin:${cp.id}:${imageVersion}`}
          load={() => admin.hintImage(password, cp.id)}
          alt={`Slika uz hint ${cp.id}`}
        />
      )}
      <div className="adm-cp-image">
        <button type="button" className="adm-link" disabled={disabled} onClick={() => imageRef.current?.click()}>
          {cp.has_image ? 'Promeni sliku uz hint' : '+ Slika uz hint'}
        </button>
        {cp.has_image && (
          <button
            type="button"
            className="adm-link"
            disabled={disabled}
            onClick={() =>
              window.confirm('Ukloniti sliku uz ovaj hint?') &&
              void onSetImage(null).then(() => setImageVersion((v) => v + 1))
            }
          >
            Ukloni sliku
          </button>
        )}
        <input
          ref={imageRef}
          type="file"
          accept="image/*"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            try {
              await onSetImage(await imageToJpegBase64(file));
            } catch {
              window.alert('Slika nije mogla da se obradi. Probajte JPEG ili PNG.');
            }
            setImageVersion((v) => v + 1);
          }}
        />
      </div>
      <div className="adm-cp-foot">
        {photo ? (
          <span className="adm-muted">Bez QR koda: fotka završava checkpoint</span>
        ) : (
          <>
            <span className="adm-muted">
              QR: <code>{cp.qr_secret}</code>
            </span>
            <button type="button" className="adm-link" onClick={onRegenerate} disabled={disabled}>
              Novi QR
            </button>
          </>
        )}
        <PixelButton type="submit" disabled={disabled || !dirty || !name.trim() || !hint.trim()}>
          Sačuvaj
        </PixelButton>
      </div>
    </form>
  );
}

/** Fotka tima: ucitava se tek kad se kartica pojavi na ekranu (fotke su velike). */
function PhotoCard({
  photo,
  password,
  disabled,
  onDelete,
}: {
  photo: AdminPhoto;
  password: string;
  disabled: boolean;
  onDelete: () => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let objectUrl: string | null = null;
    let cancelled = false;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        admin
          .photo(password, photo.id)
          .then(async (p) => {
            const blob = await (await fetch(`data:${p.mime};base64,${p.data}`)).blob();
            if (cancelled) return;
            objectUrl = URL.createObjectURL(blob);
            setUrl(objectUrl);
          })
          .catch(() => !cancelled && setFailed(true));
      },
      { rootMargin: '200px' },
    );
    observer.observe(el);
    return () => {
      cancelled = true;
      observer.disconnect();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [password, photo.id]);

  const fileName = `hzs-th-${teamName(photo.character_id).toLowerCase()}-cp${photo.checkpoint_id}-${photo.id}.jpg`;

  return (
    <figure className="adm-photo" ref={ref}>
      <div className="adm-photo-img">
        {url ? (
          <a href={url} target="_blank" rel="noreferrer">
            <img src={url} alt={`Fotka tima ${teamName(photo.character_id)}`} />
          </a>
        ) : failed ? (
          <span className="adm-muted">Greška pri učitavanju</span>
        ) : (
          <Spinner />
        )}
      </div>
      <figcaption>
        <b>{teamName(photo.character_id)}</b>
        <span className="adm-muted">
          CP {photo.checkpoint_id} · {time(photo.created_at)} · {Math.round(photo.size / 1024)} KB
        </span>
        <span className="adm-photo-actions">
          {url && (
            <a className="adm-link" href={url} download={fileName}>
              Preuzmi
            </a>
          )}
          <button type="button" className="adm-link" onClick={onDelete} disabled={disabled}>
            Obriši
          </button>
        </span>
      </figcaption>
    </figure>
  );
}

function PasswordChange({ password, onChanged }: { password: string; onChanged: () => void }) {
  const [next, setNext] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <PixelPanel tone="dark" className="adm-card">
      <h2>Admin lozinka</h2>
      <form
        className="adm-inline"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await admin.changePassword(password, next);
            window.alert('Lozinka je promenjena. Prijavite se novom lozinkom.');
            onChanged();
          } catch (err) {
            setMsg(messageFor(toApiError(err).code));
          }
        }}
      >
        <input className="adm-input" type="password" value={next} onChange={(e) => setNext(e.target.value)} placeholder="Nova lozinka (min. 8 znakova)" aria-label="Nova lozinka" />
        <PixelButton type="submit" disabled={next.length < 8}>
          Promeni
        </PixelButton>
      </form>
      {msg && <p className="adm-error">{msg}</p>}
    </PixelPanel>
  );
}
