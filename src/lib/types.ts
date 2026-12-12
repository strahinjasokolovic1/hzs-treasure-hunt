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

export type Hint = { step: number; text: string };

/** Zadatak za fotku: tim je skenirao QR foto-checkpointa, checkpoint se zavrsava tek fotkom. */
export type PhotoTask = { step: number; task: string };

export type Me = {
  team: PublicTeam;
  code: string;
  has_route: boolean;
  hints: Hint[];
  photo: PhotoTask | null;
};

export type AuthResult = {
  token: string;
  code: string;
  team: PublicTeam;
};

export type StepResult = { ok: true; step: number; finished: boolean; rank: number | null; team: PublicTeam; hints: Hint[] };

export type ScanResult =
  | (StepResult & { photo_required?: undefined })
  | { ok: true; photo_required: true; step: number; task: string }
  | { ok: false; error: string };

export type PhotoResult = StepResult | { ok: false; error: string };

export const TOTAL_CHECKPOINTS = 5;
