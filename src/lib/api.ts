import { ApiError, toApiError } from './errors';
import { FUNCTIONS_URL, PUBLISHABLE_KEY, supabase } from './supabase';
import type { AuthResult, Game, Me, PhotoResult, PublicTeam, ScanResult } from './types';

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  let res;
  try {
    res = await supabase.rpc(fn, args);
  } catch (e) {
    throw toApiError(e);
  }
  if (res.error) throw toApiError(res.error);
  return res.data as T;
}

// ---------- Javno (mapa) ----------

export async function fetchTeams(): Promise<PublicTeam[]> {
  const { data, error } = await supabase
    .from('th_teams')
    .select('id, character_id, progress, created_at, updated_at, finished_at')
    .order('created_at');
  if (error) throw toApiError(error);
  return data as PublicTeam[];
}

export async function fetchGame(): Promise<Game> {
  const { data, error } = await supabase.from('th_game').select('status, started_at, finished_at').single();
  if (error) throw toApiError(error);
  return data as Game;
}

// ---------- Tim ----------

/** Prijava tima = izbor lika (tim se zove kao lik). */
export const signup = (characterId: number) => rpc<AuthResult>('th_signup', { p_character_id: characterId });

export async function login(code: string): Promise<AuthResult> {
  const res = await rpc<AuthResult | { error: string }>('th_login', { p_code: code });
  if ('error' in res) throw new ApiError(res.error);
  return res;
}

export const me = (token: string) => rpc<Me>('th_me', { p_token: token });

export const logout = (token: string) => rpc<void>('th_logout', { p_token: token });

export const scan = (token: string, payload: string) =>
  rpc<ScanResult>('th_scan', { p_token: token, p_payload: payload });


/** Slika uz otkljucan hint (korak `step` u redosledu tima). */
export const hintImage = (token: string, step: number) =>
  rpc<{ mime: string; data: string }>('th_hint_image', { p_token: token, p_step: step });

// ---------- Edge funkcija th-routes (nasumicne rute, fotke u Storage-u) ----------

async function routesFn<T = { ok?: boolean; assigned?: number; error?: string }>(body: Record<string, unknown>): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${FUNCTIONS_URL}/th-routes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: PUBLISHABLE_KEY,
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError('network');
  }
  const data = await res.json().catch(() => ({}));
  // { ok: false, error } je odgovor igre (npr. pogresan korak), ne greska veze.
  if (data.ok === false) return data as T;
  if (!res.ok || data.error) throw new ApiError(data.error ?? 'network');
  return data as T;
}

/**
 * Fotka sa checkpointa (JPEG kao base64): cuva se u Supabase Storage (bucket treasure-hunt, folder cpN)
 * i otkljucava skeniranje QR koda tog checkpointa.
 */
export const uploadPhoto = (token: string, base64: string) =>
  routesFn<PhotoResult>({ action: 'photo', token, image: base64 });

/** Tim koji se prijavio posle pocetka igre trazi svoju rutu. */
export const requestRoute = (token: string) => routesFn({ action: 'assign', token });

/** Admin: pokretanje igre (svaki tim dobija nasumican, jedinstven redosled). */
export const adminStart = (password: string) => routesFn({ action: 'start', password });

// ---------- Admin ----------

export type AdminTeam = PublicTeam & {
  code: string;
  route: number[] | null;
  last_seen_at: string | null;
  devices: number;
};

export type AdminCheckpoint = { id: number; name: string; hint: string; qr_secret: string; photo: boolean; has_image?: boolean };

export type AdminPhoto = { id: number; character_id: number; checkpoint_id: number; created_at: string; size: number; path?: string | null };

export type AdminState = {
  game: Game;
  teams: AdminTeam[];
  checkpoints: AdminCheckpoint[];
  scans: { created_at: string; result: string; checkpoint_id: number | null; character_id: number }[];
  photos: AdminPhoto[];
};

export const admin = {
  check: (pw: string) => rpc<boolean>('th_admin_check', { p_password: pw }),
  state: (pw: string) => rpc<AdminState>('th_admin_state', { p_password: pw }),
  saveCheckpoint: (pw: string, id: number, name: string, hint: string, photo: boolean) =>
    rpc<void>('th_admin_save_checkpoint', { p_password: pw, p_id: id, p_name: name, p_hint: hint, p_photo: photo }),
  /** Potpisan link do fotke u Storage-u (vazi 1 h). */
  photoUrl: (pw: string, id: number) => routesFn<{ url: string }>({ action: 'admin_photo_url', password: pw, id }),
  deletePhoto: (pw: string, id: number) => routesFn({ action: 'admin_delete_photo', password: pw, id }),
  hintImage: (pw: string, id: number) => rpc<{ mime: string; data: string }>('th_admin_hint_image', { p_password: pw, p_id: id }),
  /** base64 JPEG/PNG, ili null za brisanje slike. */
  setHintImage: (pw: string, id: number, image: string | null) =>
    rpc<void>('th_admin_set_hint_image', { p_password: pw, p_id: id, p_image: image }),
  regenerateSecret: (pw: string, id: number) => rpc<string>('th_admin_regenerate_secret', { p_password: pw, p_id: id }),
  setStatus: (pw: string, status: 'running' | 'finished') =>
    rpc<void>('th_admin_set_status', { p_password: pw, p_status: status }),
  reset: (pw: string, deleteTeams: boolean) =>
    rpc<void>('th_admin_reset', { p_password: pw, p_delete_teams: deleteTeams }),
  deleteTeam: (pw: string, teamId: string) => rpc<void>('th_admin_delete_team', { p_password: pw, p_team_id: teamId }),
  changePassword: (pw: string, next: string) =>
    rpc<void>('th_admin_change_password', { p_password: pw, p_new_password: next }),
};

/** Sadrzaj QR koda za checkpoint (stampa se iz admin panela). */
export const qrPayload = (secret: string) => `HZSTH:${secret}`;
