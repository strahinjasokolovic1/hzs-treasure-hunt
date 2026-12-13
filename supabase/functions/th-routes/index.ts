// Edge funkcija th-routes: dodela nasumicnih ruta (redosleda checkpointa).
//
// POST { action: "start", password }  -> admin pokrece igru: svaki tim bez rute dobija svoju rutu,
//                                         igra prelazi u "running".
// POST { action: "assign", token }    -> tim koji se prijavio posle pocetka igre dobija rutu.
// POST { action: "photo", token, image } -> fotka tima (JPEG base64) za checkpoint na koji sada ide:
//                                         cuva se u Storage bucket "treasure-hunt", folder cpN/.
// POST { action: "admin_photo_url", password, id }   -> potpisan link do fotke (1 h), za admin panel.
// POST { action: "admin_delete_photo", password, id } -> brise fotku iz Storage-a i iz baze.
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

const BUCKET = 'treasure-hunt';
// Telefon salje JPEG do 1600 px (oko 0.3-1 MB); vece se odbija.
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

const storageHeaders = () => ({ apikey: serviceKey, Authorization: `Bearer ${serviceKey}` });

async function isAdmin(password: string | undefined): Promise<boolean> {
  const { error } = await rpc('th_admin_check', { p_password: password ?? '' });
  return !error;
}

function decodeBase64(data: string): Uint8Array | null {
  try {
    const bin = atob(data.replace(/^data:[^,]*,/, '').replace(/\s/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

type PhotoTarget =
  | { ok: true; team_id: string; character_id: number; step: number; checkpoint_id: number }
  | { ok: false; error: string };

/** Fotka tima -> Storage (cpN/...) + zapis u bazi; posle nje tim moze da skenira QR tog checkpointa. */
async function savePhoto(token: string, image: string): Promise<Response> {
  const { data: target, error } = await rpc<PhotoTarget>('th_svc_photo_target', { p_token: token });
  if (error || !target) {
    return error?.message === 'invalid_session' ? json({ error: 'invalid_session' }, 401) : json({ error: 'photo_failed' }, 500);
  }
  if (!target.ok) return json({ ok: false, error: target.error });

  if (image.length > MAX_PHOTO_BYTES * 1.4) return json({ ok: false, error: 'photo_too_large' });
  const bytes = decodeBase64(image);
  // JPEG pocinje bajtovima FF D8 FF.
  if (!bytes || bytes.length < 1024 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    return json({ ok: false, error: 'invalid_photo' });
  }
  if (bytes.length > MAX_PHOTO_BYTES) return json({ ok: false, error: 'photo_too_large' });

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const path = `cp${target.checkpoint_id}/lik${target.character_id}-korak${target.step}-${stamp}-${target.team_id.slice(0, 8)}.jpg`;
  const upload = await fetch(`${url}/storage/v1/object/${BUCKET}/${path}`, {
    method: 'POST',
    headers: { ...storageHeaders(), 'Content-Type': 'image/jpeg', 'x-upsert': 'false' },
    body: bytes,
  });
  if (!upload.ok) {
    console.error('th-routes upload', upload.status, await upload.text().catch(() => ''));
    return json({ error: 'photo_failed' }, 500);
  }

  const saved = await rpc('th_svc_record_photo', {
    p_team_id: target.team_id,
    p_checkpoint_id: target.checkpoint_id,
    p_path: path,
    p_size: bytes.length,
  });
  if (saved.error) throw new Error(saved.error.message ?? 'photo_failed');
  return json({ ok: true, step: target.step });
}

async function photoPath(id: unknown): Promise<string | null> {
  const { data } = await rpc<string | null>('th_svc_photo_path', { p_id: Number(id) });
  return data ?? null;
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

  let body: { action?: string; password?: string; token?: string; image?: string; id?: number };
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

    if (body.action === 'photo') {
      return await savePhoto(body.token ?? '', body.image ?? '');
    }

    if (body.action === 'admin_photo_url') {
      if (!(await isAdmin(body.password))) return json({ error: 'admin_unauthorized' }, 401);
      const path = await photoPath(body.id);
      if (!path) return json({ error: 'photo_not_found' }, 404);
      const res = await fetch(`${url}/storage/v1/object/sign/${BUCKET}/${path}`, {
        method: 'POST',
        headers: { ...storageHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ expiresIn: 3600 }),
      });
      const signed = await res.json().catch(() => null);
      if (!res.ok || !signed?.signedURL) return json({ error: 'photo_not_found' }, 404);
      return json({ ok: true, url: `${url}/storage/v1${signed.signedURL}` });
    }

    if (body.action === 'admin_delete_photo') {
      if (!(await isAdmin(body.password))) return json({ error: 'admin_unauthorized' }, 401);
      const path = await photoPath(body.id);
      if (path) {
        await fetch(`${url}/storage/v1/object/${BUCKET}`, {
          method: 'DELETE',
          headers: { ...storageHeaders(), 'Content-Type': 'application/json' },
          body: JSON.stringify({ prefixes: [path] }),
        });
      }
      await rpc('th_svc_delete_photo', { p_id: Number(body.id) });
      return json({ ok: true });
    }

    return json({ error: 'unknown_action' }, 400);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error('th-routes', message);
    return json({ error: message }, message === 'too_many_teams' ? 409 : 500);
  }
});
