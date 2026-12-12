// Edge funkcija th-routes: dodela nasumicnih ruta (redosleda checkpointa).
//
// POST { action: "start", password }  -> admin pokrece igru: svaki tim bez rute dobija svoju rutu,
//                                         igra prelazi u "running".
// POST { action: "assign", token }    -> tim koji se prijavio posle pocetka igre dobija rutu.
//
// Baza pamti rute u th_private.team_secrets (jedinstven indeks: nijedna ruta se ne ponavlja).
// Ako dva tima istovremeno dobiju istu rutu, baza odbije drugu i funkcija pokusa ponovo.
import { pickRoutes, type Route } from './routes.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const url = Deno.env.get('SUPABASE_URL') ?? '';
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
// Sema sa funkcijama igre (PostgREST je bira zaglavljem Content-Profile).
const DB_SCHEMA = 'public-hzs-treasure-hunt';

type RpcError = { code?: string; message?: string };

/** Poziv SQL funkcije preko PostgREST-a (service_role). */
async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<{ data?: T; error?: RpcError }> {
  const res = await fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      'Content-Profile': DB_SCHEMA,
      'Accept-Profile': DB_SCHEMA,
    },
    body: JSON.stringify(args),
  });
  const body = await res.json().catch(() => null);
  return res.ok ? { data: body as T } : { error: (body ?? { message: res.statusText }) as RpcError };
}

type RouteState = { status: string; teams: { team_id: string; route: Route | null }[] };

async function routeState(): Promise<RouteState> {
  const { data, error } = await rpc<RouteState>('th_svc_route_state');
  if (error || !data) throw new Error(error?.message ?? 'route_state_failed');
  return data;
}

/** Rute za timove bez rute; ponavlja se ako se neka ruta u medjuvremenu zauzme. */
async function assign(teamIds: string[] | 'all-without-route', start: boolean): Promise<number> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const state = await routeState();
    const used = state.teams.flatMap((t) => (t.route ? [t.route] : []));
    const targets = state.teams
      .filter((t) => !t.route && (teamIds === 'all-without-route' || teamIds.includes(t.team_id)))
      .map((t) => t.team_id);

    const routes = pickRoutes(targets.length, used);
    const payload = targets.map((team_id, i) => ({ team_id, route: routes[i] }));
    const { data, error } = await rpc<number>('th_svc_apply_routes', { p_routes: payload, p_start: start });
    if (!error) return data ?? 0;
    // 23505 = unique_violation: ista ruta je upravo dodeljena drugom timu.
    if (error.code !== '23505') throw new Error(error.message);
  }
  throw new Error('route_conflict');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  let body: { action?: string; password?: string; token?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad_request' }, 400);
  }

  try {
    if (body.action === 'start') {
      // Lozinka se proverava istom SQL funkcijom kao u admin panelu.
      const { error } = await rpc('th_admin_check', { p_password: body.password ?? '' });
      if (error) return json({ error: 'admin_unauthorized' }, 401);

      const assigned = await assign('all-without-route', true);
      return json({ ok: true, assigned });
    }

    if (body.action === 'assign') {
      const { data: teamId, error } = await rpc<string>('th_svc_team_from_token', { p_token: body.token ?? '' });
      if (error || !teamId) return json({ error: 'invalid_session' }, 401);

      const state = await routeState();
      if (state.status !== 'running') return json({ ok: true, assigned: 0, status: state.status });

      const assigned = await assign([teamId], false);
      return json({ ok: true, assigned });
    }

    return json({ error: 'unknown_action' }, 400);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error('th-routes', message);
    return json({ error: message }, message === 'too_many_teams' ? 409 : 500);
  }
});
