// Kodovi gresaka iz baze (raise exception '...') i edge funkcije -> poruke za igrace.
const MESSAGES: Record<string, string> = {
  invalid_name: 'Ime tima mora imati od 2 do 24 znaka.',
  name_taken: 'Tim sa tim imenom već postoji. Izaberite drugo ime.',
  invalid_character: 'Izaberite lika.',
  character_taken: 'Neko je upravo izabrao tog lika! Izaberite drugog.',
  game_finished: 'Igra je završena, prijave su zatvorene.',
  no_free_code: 'Nema slobodnih kodova. Javite se organizatorima.',
  invalid_code: 'Ne postoji tim sa tim kodom.',
  too_many_attempts: 'Previše pogrešnih pokušaja. Sačekajte par minuta.',
  invalid_session: 'Sesija je istekla. Uđite ponovo sa kodom tima.',
  game_not_running: 'Igra trenutno nije aktivna.',
  no_route: 'Još niste dobili redosled checkpointa. Sačekajte trenutak.',
  already_finished: 'Već ste pronašli svih 5 checkpointa!',
  too_many_scans: 'Previše pogrešnih skeniranja. Sačekajte par minuta.',
  unknown_code: 'Ovo nije QR kod sa checkpointa.',
  wrong_checkpoint: 'Ovo nije vaš sledeći checkpoint. Pratite hint!',
  already_scanned: 'Ovaj checkpoint ste već pronašli.',
  admin_unauthorized: 'Pogrešna lozinka.',
  teams_without_route: 'Neki timovi nemaju rutu. Pokrenite igru dugmetom START.',
  game_not_started: 'Igra još nije pokrenuta.',
  password_too_short: 'Lozinka mora imati bar 8 znakova.',
  too_many_teams: 'Previše timova za jedinstvene rute.',
  network: 'Nema veze sa serverom. Proverite internet i probajte ponovo.',
};

export class ApiError extends Error {
  constructor(public code: string) {
    super(MESSAGES[code] ?? `Greška: ${code}`);
  }
}

export const messageFor = (code: string) => MESSAGES[code] ?? `Greška: ${code}`;

export function toApiError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  if (e && typeof e === 'object' && 'message' in e) {
    const msg = String((e as { message: unknown }).message);
    if (MESSAGES[msg]) return new ApiError(msg);
    if (/fetch|network|Failed to/i.test(msg)) return new ApiError('network');
    return new ApiError(msg);
  }
  return new ApiError('network');
}
