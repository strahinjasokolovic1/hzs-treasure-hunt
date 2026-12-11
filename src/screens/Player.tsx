import { useCallback, useState } from 'react';
import { clearSession, loadSession, saveSession, type StoredSession } from '@/lib/session';
import type { AuthResult } from '@/lib/types';
import { useLive } from '@/lib/useLive';
import { Game } from './Game';
import { Onboarding } from './Onboarding';

/** Igrac: bez sesije -> prijava tima / ulaz kodom; sa sesijom -> igra. */
export default function Player() {
  const [session, setSession] = useState<StoredSession | null>(loadSession);
  const live = useLive();

  const onAuthenticated = useCallback((auth: AuthResult) => {
    const s = { token: auth.token, code: auth.code, teamId: auth.team.id };
    saveSession(s);
    setSession(s);
    window.scrollTo(0, 0);
  }, []);

  const onLogout = useCallback(() => {
    clearSession();
    setSession(null);
  }, []);

  if (!session) {
    return <Onboarding teams={live.teams} game={live.game} onAuthenticated={onAuthenticated} />;
  }
  return <Game session={session} teams={live.teams} game={live.game} online={live.online} onLogout={onLogout} />;
}
