export type GameStatus = 'lobby' | 'running' | 'finished';

export type Game = {
  status: GameStatus;
  started_at: string | null;
  finished_at: string | null;
};

/** Javni podaci tima: vide ih svi na mapi. */
export type PublicTeam = {
  id: string;
  /** Lik je ujedno i ime tima (teamName u characters.ts). */
  character_id: number;
  progress: number;
  created_at?: string;
  /** Kad se napredak tima poslednji put promenio (= kad je stigao na trenutni checkpoint). */
  updated_at?: string;
  finished_at: string | null;
};

/**
 * image: uz hint ide slika (npr. rebus), ucitava se posebno (hintImage).
 */
export type Hint = { step: number; text: string; photo?: boolean; image?: boolean };

export type Me = {
  team: PublicTeam;
  code: string;
  has_route: boolean;
  hints: Hint[];
  /** Tim je poslao fotku za checkpoint na koji sada ide: tek tada moze da skenira QR. */
  photo_done?: boolean;
};

export type AuthResult = {
  token: string;
  code: string;
  team: PublicTeam;
};

export type StepResult = { ok: true; step: number; finished: boolean; rank: number | null; team: PublicTeam; hints: Hint[] };

export type ScanResult = StepResult | { ok: false; error: string };

export type PhotoResult = { ok: true; step: number } | { ok: false; error: string };

export const TOTAL_CHECKPOINTS = 5;
