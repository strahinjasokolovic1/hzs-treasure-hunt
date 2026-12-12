import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchGame, fetchTeams } from './api';
import { DB_SCHEMA, supabase } from './supabase';
import type { Game, PublicTeam } from './types';

/**
 * Javno stanje igre (svi timovi i status), uzivo preko Supabase Realtime.
 * Na svaku promenu ponovo ucita listu (timova je malo), a uz to osvezava na 15 s
 * i kad se aplikacija vrati u fokus (telefon je bio zakljucan).
 */
export function useLive() {
  const [teams, setTeams] = useState<PublicTeam[] | null>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [online, setOnline] = useState(true);
  const pending = useRef<number | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [t, g] = await Promise.all([fetchTeams(), fetchGame()]);
      setTeams(t);
      setGame(g);
      setOnline(true);
    } catch {
      setOnline(false);
    }
  }, []);

  useEffect(() => {
    // Vise dogadjaja zaredom (start igre menja sve timove) -> jedno ucitavanje.
    const schedule = () => {
      if (pending.current) window.clearTimeout(pending.current);
      pending.current = window.setTimeout(refresh, 150);
    };

    const channel = supabase
      .channel('th-live')
      .on('postgres_changes', { event: '*', schema: DB_SCHEMA, table: 'th_teams' }, schedule)
      .on('postgres_changes', { event: '*', schema: DB_SCHEMA, table: 'th_game' }, schedule)
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') schedule();
      });

    const initial = window.setTimeout(refresh, 0);
    const timer = window.setInterval(refresh, 15000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', refresh);

    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
      if (pending.current) window.clearTimeout(pending.current);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', refresh);
      supabase.removeChannel(channel);
    };
  }, [refresh]);

  return { teams, game, online, refresh };
}
