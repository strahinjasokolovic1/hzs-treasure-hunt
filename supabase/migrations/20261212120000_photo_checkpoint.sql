-- Foto-checkpoint: checkpoint na kome tim, posle skeniranja QR koda, mora i da se slika.
--
-- Checkpoint sa zadatkom (checkpoints.photo_task nije null) se ne zavrsava skeniranjem:
--   1) th_scan prepozna tacan QR, ali napredak ne raste: tim dobija zadatak za fotku
--      (team_secrets.photo_pending = id checkpointa).
--   2) Tim slika fotku kamerom iz aplikacije (aplikacija na nju docrta HZS ram i logo)
--      i salje je funkcijom th_submit_photo: fotka se cuva u bazi (th_private.photos),
--      a tim tek tada dobija checkpoint i sledeci hint.
-- Fotke vidi samo admin (th_admin_photo), timovi ih ne mogu citati.

alter table th_private.checkpoints
  add column photo_task text check (photo_task is null or char_length(btrim(photo_task)) > 0);

alter table th_private.team_secrets
  add column photo_pending smallint references th_private.checkpoints (id);

create table th_private.photos (
  id bigint generated always as identity primary key,
  team_id uuid not null references "public-hzs-treasure-hunt".th_teams (id) on delete cascade,
  checkpoint_id smallint not null references th_private.checkpoints (id),
  image bytea not null,
  mime text not null default 'image/jpeg',
  created_at timestamptz not null default now()
);

create index photos_team_idx on th_private.photos (team_id, created_at desc);

alter table th_private.photos enable row level security;

-- Jedan checkpoint je podrazumevano foto-checkpoint (menja se u admin panelu).
update th_private.checkpoints
   set photo_task = 'Slikajte ceo tim zajedno na ovom checkpointu!'
 where id = 3;

-- ---------------------------------------------------------------------------
-- Pomocne funkcije
-- ---------------------------------------------------------------------------

-- Zadatak za fotku koji tim trenutno ima (null ako ga nema).
create or replace function th_private.team_photo_task(p_team_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('step', t.progress + 1, 'task', c.photo_task)
    from th_private.team_secrets ts
    join "public-hzs-treasure-hunt".th_teams t on t.id = ts.team_id
    join th_private.checkpoints c on c.id = ts.photo_pending
   where ts.team_id = p_team_id
     and ts.photo_pending = ts.route[t.progress + 1]
     and c.photo_task is not null;
$$;

-- Tim je zavrsio checkpoint (posle skeniranja ili posle fotke): napredak + sledeci hint.
create or replace function th_private.advance_team(p_team_id uuid, p_progress smallint)
returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  update th_private.team_secrets set photo_pending = null where team_id = p_team_id;

  update "public-hzs-treasure-hunt".th_teams
     set progress = p_progress + 1,
         finished_at = case when p_progress + 1 = 5 then now() else null end
   where id = p_team_id;

  return jsonb_build_object(
    'ok', true,
    'step', p_progress + 1,
    'finished', p_progress + 1 = 5,
    'rank', case when p_progress + 1 = 5
                 then (select count(*) from "public-hzs-treasure-hunt".th_teams where finished_at is not null)
            end,
    'team', th_private.team_json(p_team_id),
    'hints', th_private.team_hints(p_team_id)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- API za timove
-- ---------------------------------------------------------------------------

create or replace function "public-hzs-treasure-hunt".th_me(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_team uuid := th_private.team_from_token(p_token);
begin
  return jsonb_build_object(
    'team', th_private.team_json(v_team),
    'code', (select access_code from th_private.team_secrets where team_id = v_team),
    'has_route', (select route is not null from th_private.team_secrets where team_id = v_team),
    'hints', th_private.team_hints(v_team),
    'photo', case when exists (select 1 from "public-hzs-treasure-hunt".th_game g where g.status = 'running')
                  then th_private.team_photo_task(v_team) end
  );
end;
$$;

-- Skeniran QR kod. Sadrzaj koda je "HZSTH:<tajna>"; rucno se moze uneti i samo tajna.
-- Rezultat: ok=true (napredak, sledeci hint), ok=true + photo_required (tacan QR na foto-checkpointu,
-- napredak tek posle fotke) ili error: unknown_code / wrong_checkpoint / already_scanned /
-- already_finished / game_not_running / no_route / too_many_scans.
create or replace function "public-hzs-treasure-hunt".th_scan(p_token text, p_payload text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_team uuid := th_private.team_from_token(p_token);
  v_status text;
  v_route smallint[];
  v_progress smallint;
  v_secret text;
  v_checkpoint smallint;
  v_photo_task text;
  v_result text;
begin
  select status into v_status from "public-hzs-treasure-hunt".th_game where id;
  if v_status <> 'running' then
    return jsonb_build_object('ok', false, 'error', 'game_not_running');
  end if;

  -- Red tima se zakljucava: dva telefona istog tima ne mogu istovremeno da preskoce korak.
  select t.progress, ts.route into v_progress, v_route
    from "public-hzs-treasure-hunt".th_teams t
    join th_private.team_secrets ts on ts.team_id = t.id
   where t.id = v_team
     for update of t;

  if v_route is null then
    return jsonb_build_object('ok', false, 'error', 'no_route');
  end if;
  if v_progress >= 5 then
    return jsonb_build_object('ok', false, 'error', 'already_finished');
  end if;

  if (select count(*) from th_private.scans
       where team_id = v_team and created_at > now() - interval '5 minutes' and result not in ('ok', 'photo_pending', 'photo')) >= 20 then
    return jsonb_build_object('ok', false, 'error', 'too_many_scans');
  end if;

  v_secret := upper(regexp_replace(btrim(coalesce(p_payload, '')), '^HZSTH:', '', 'i'));
  v_secret := regexp_replace(v_secret, '[^A-Z0-9]', '', 'g');
  select id, photo_task into v_checkpoint, v_photo_task from th_private.checkpoints where qr_secret = v_secret;

  if v_checkpoint is null then
    v_result := 'unknown_code';
  elsif v_checkpoint = v_route[v_progress + 1] then
    v_result := case when v_photo_task is not null then 'photo_pending' else 'ok' end;
  elsif v_checkpoint = any (v_route[1:v_progress]) then
    v_result := 'already_scanned';
  else
    v_result := 'wrong_checkpoint';
  end if;

  insert into th_private.scans (team_id, checkpoint_id, payload, result)
  values (v_team, v_checkpoint, left(p_payload, 200), v_result);

  if v_result = 'photo_pending' then
    update th_private.team_secrets set photo_pending = v_checkpoint where team_id = v_team;
    return jsonb_build_object(
      'ok', true,
      'photo_required', true,
      'step', v_progress + 1,
      'task', v_photo_task
    );
  end if;

  if v_result <> 'ok' then
    return jsonb_build_object('ok', false, 'error', v_result);
  end if;

  return th_private.advance_team(v_team, v_progress);
end;
$$;

-- Fotka sa foto-checkpointa (JPEG kao base64, sa HZS ramom koji docrta aplikacija).
-- Prihvata se samo ako je tim upravo skenirao QR tog checkpointa (photo_pending).
-- Rezultat isti kao uspesan th_scan, ili error: game_not_running / no_photo_pending /
-- invalid_photo / photo_too_large.
create or replace function "public-hzs-treasure-hunt".th_submit_photo(p_token text, p_image text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_team uuid := th_private.team_from_token(p_token);
  v_status text;
  v_route smallint[];
  v_progress smallint;
  v_pending smallint;
  v_image bytea;
begin
  select status into v_status from "public-hzs-treasure-hunt".th_game where id;
  if v_status <> 'running' then
    return jsonb_build_object('ok', false, 'error', 'game_not_running');
  end if;

  select t.progress, ts.route, ts.photo_pending into v_progress, v_route, v_pending
    from "public-hzs-treasure-hunt".th_teams t
    join th_private.team_secrets ts on ts.team_id = t.id
   where t.id = v_team
     for update of t;

  if v_route is null or v_progress >= 5 or v_pending is null or v_pending is distinct from v_route[v_progress + 1] then
    return jsonb_build_object('ok', false, 'error', 'no_photo_pending');
  end if;

  -- base64 (moze i kao data URL) -> bajtovi
  if char_length(coalesce(p_image, '')) > 6 * 1024 * 1024 then
    return jsonb_build_object('ok', false, 'error', 'photo_too_large');
  end if;
  begin
    v_image := decode(regexp_replace(regexp_replace(coalesce(p_image, ''), '^data:[^,]*,', ''), '\s', '', 'g'), 'base64');
  exception when others then
    return jsonb_build_object('ok', false, 'error', 'invalid_photo');
  end;
  -- JPEG pocinje bajtovima FF D8 FF.
  if octet_length(v_image) < 1024 or substring(v_image from 1 for 3) <> '\xffd8ff'::bytea then
    return jsonb_build_object('ok', false, 'error', 'invalid_photo');
  end if;

  insert into th_private.photos (team_id, checkpoint_id, image) values (v_team, v_pending, v_image);
  insert into th_private.scans (team_id, checkpoint_id, payload, result) values (v_team, v_pending, null, 'photo');

  return th_private.advance_team(v_team, v_progress);
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin
-- ---------------------------------------------------------------------------

create or replace function "public-hzs-treasure-hunt".th_admin_state(p_password text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform th_private.assert_admin(p_password);
  return jsonb_build_object(
    'game', (select to_jsonb(g) from "public-hzs-treasure-hunt".th_game g where id),
    'teams', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', t.id,
               'character_id', t.character_id,
               'progress', t.progress,
               'created_at', t.created_at,
               'finished_at', t.finished_at,
               'code', ts.access_code,
               'route', ts.route,
               'photo_pending', ts.photo_pending is not null and ts.photo_pending = ts.route[t.progress + 1],
               'last_seen_at', (select max(s.last_seen_at) from th_private.sessions s where s.team_id = t.id),
               'devices', (select count(*) from th_private.sessions s where s.team_id = t.id)
             ) order by t.progress desc, t.finished_at nulls last, t.created_at)
        from "public-hzs-treasure-hunt".th_teams t
        join th_private.team_secrets ts on ts.team_id = t.id), '[]'::jsonb),
    'checkpoints', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'hint', c.hint, 'qr_secret', c.qr_secret,
                                          'photo_task', c.photo_task) order by c.id)
        from th_private.checkpoints c), '[]'::jsonb),
    'scans', coalesce((
      select jsonb_agg(x order by x.created_at desc) from (
        select s.created_at, s.result, s.checkpoint_id, t.character_id
          from th_private.scans s join "public-hzs-treasure-hunt".th_teams t on t.id = s.team_id
         order by s.created_at desc
         limit 60) x), '[]'::jsonb),
    'photos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id,
               'character_id', t.character_id,
               'checkpoint_id', p.checkpoint_id,
               'created_at', p.created_at,
               'size', octet_length(p.image)
             ) order by p.created_at desc)
        from th_private.photos p join "public-hzs-treasure-hunt".th_teams t on t.id = p.team_id), '[]'::jsonb)
  );
end;
$$;

-- Jedna fotka (base64), za prikaz i preuzimanje u admin panelu.
create or replace function "public-hzs-treasure-hunt".th_admin_photo(p_password text, p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_photo jsonb;
begin
  perform th_private.assert_admin(p_password);
  select jsonb_build_object('id', p.id, 'mime', p.mime, 'data', translate(encode(p.image, 'base64'), E'\n', ''))
    into v_photo
    from th_private.photos p
   where p.id = p_id;
  if v_photo is null then
    raise exception 'photo_not_found' using errcode = 'P0001';
  end if;
  return v_photo;
end;
$$;

create or replace function "public-hzs-treasure-hunt".th_admin_delete_photo(p_password text, p_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform th_private.assert_admin(p_password);
  delete from th_private.photos where id = p_id;
end;
$$;

-- Checkpoint: ime, hint i (opciono) zadatak za fotku. Prazan zadatak = obican checkpoint.
drop function "public-hzs-treasure-hunt".th_admin_save_checkpoint(text, int, text, text);

create or replace function "public-hzs-treasure-hunt".th_admin_save_checkpoint(
  p_password text, p_id int, p_name text, p_hint text, p_photo_task text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform th_private.assert_admin(p_password);
  if char_length(btrim(coalesce(p_name, ''))) = 0 or char_length(btrim(coalesce(p_hint, ''))) = 0 then
    raise exception 'invalid_checkpoint' using errcode = 'P0001';
  end if;
  update th_private.checkpoints
     set name = btrim(p_name),
         hint = btrim(p_hint),
         photo_task = nullif(btrim(coalesce(p_photo_task, '')), '')
   where id = p_id;
  if not found then
    raise exception 'invalid_checkpoint' using errcode = 'P0001';
  end if;
end;
$$;

-- Nova runda brise i zadatke za fotku koji cekaju (same fotke ostaju; brisu se sa timom).
create or replace function "public-hzs-treasure-hunt".th_admin_reset(p_password text, p_delete_teams boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform th_private.assert_admin(p_password);
  if p_delete_teams then
    delete from "public-hzs-treasure-hunt".th_teams where true;
  else
    update th_private.team_secrets set route = null, route_assigned_at = null, photo_pending = null where true;
    update "public-hzs-treasure-hunt".th_teams set progress = 0, finished_at = null where true;
    delete from th_private.scans where true;
  end if;
  update "public-hzs-treasure-hunt".th_game set status = 'lobby', started_at = null, finished_at = null where id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Dozvole
-- ---------------------------------------------------------------------------

revoke all on all functions in schema th_private from public, anon, authenticated;

revoke execute on function
  "public-hzs-treasure-hunt".th_submit_photo(text, text),
  "public-hzs-treasure-hunt".th_admin_photo(text, bigint),
  "public-hzs-treasure-hunt".th_admin_delete_photo(text, bigint),
  "public-hzs-treasure-hunt".th_admin_save_checkpoint(text, int, text, text, text)
from public, anon, authenticated;

grant execute on function
  "public-hzs-treasure-hunt".th_submit_photo(text, text),
  "public-hzs-treasure-hunt".th_admin_photo(text, bigint),
  "public-hzs-treasure-hunt".th_admin_delete_photo(text, bigint),
  "public-hzs-treasure-hunt".th_admin_save_checkpoint(text, int, text, text, text)
to anon, authenticated, service_role;
