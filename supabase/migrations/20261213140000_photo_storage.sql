-- Fotke u Supabase Storage + na SVAKOM checkpointu prvo fotka, pa QR kod.
--
-- Tok checkpointa: zagonetka vodi do lokacije -> tim uradi zadatak i posalje fotku iz aplikacije
-- -> tek tada se u aplikaciji pojavi skeniranje QR koda -> skeniranje otkljucava sledecu zagonetku.
-- Vise nema checkpointa bez QR koda (jelka sada ima QR kao i ostali).
--
-- Fotke su u privatnom bucketu "treasure-hunt", u folderu svog checkpointa: cp1/ ... cp5/.
-- Upload ide preko edge funkcije th-routes (service_role), jer timovi nemaju Supabase nalog;
-- u bazi (th_private.photos) ostaje putanja fajla. Fotke vidi samo admin (potpisan link).

-- ---------------------------------------------------------------------------
-- Bucket i folderi
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('treasure-hunt', 'treasure-hunt', false, 8 * 1024 * 1024, array['image/jpeg'])
on conflict (id) do nothing;

-- Storage nema prave foldere: prazan fajl .emptyFolderPlaceholder ih prikazuje u dashboardu
-- (isto radi i dugme "Create folder"). Ako to ne prodje, folder nastaje sa prvom fotkom.
do $$
begin
  insert into storage.objects (bucket_id, name, metadata)
  select 'treasure-hunt', 'cp' || i || '/.emptyFolderPlaceholder', '{"size": 0, "mimetype": "application/octet-stream"}'::jsonb
    from generate_series(1, 5) as i
  on conflict do nothing;
exception when others then
  raise notice 'treasure-hunt folderi nisu napravljeni: %', sqlerrm;
end $$;

-- ---------------------------------------------------------------------------
-- Tabele
-- ---------------------------------------------------------------------------

-- Fotka je sada fajl u Storage-u (storage_path); kolona image ostaje samo za stare fotke.
alter table th_private.photos
  alter column image drop not null,
  add column storage_path text,
  add column size int;

-- Svi checkpointi traze fotku (pa QR); kolona photo se vise ne koristi za razliku izmedju njih.
update th_private.checkpoints set photo = true;

-- ---------------------------------------------------------------------------
-- Pomocne funkcije
-- ---------------------------------------------------------------------------

-- Da li je tim vec poslao fotku za checkpoint na koji sada ide (u ovoj rundi).
create or replace function th_private.photo_done(p_team_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
      from "public-hzs-treasure-hunt".th_teams t
      join th_private.team_secrets ts on ts.team_id = t.id
      join th_private.photos p on p.team_id = t.id
     where t.id = p_team_id
       and ts.route is not null
       and t.progress < 5
       and p.checkpoint_id = ts.route[t.progress + 1]
       and p.created_at >= ts.route_assigned_at
  );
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
    'photo_done', th_private.photo_done(v_team)
  );
end;
$$;

-- Skeniran QR kod: vazi samo ako je tim vec poslao fotku sa tog checkpointa (inace photo_required).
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
       where team_id = v_team and created_at > now() - interval '5 minutes'
         and result not in ('ok', 'photo', 'photo_required')) >= 20 then
    return jsonb_build_object('ok', false, 'error', 'too_many_scans');
  end if;

  v_secret := upper(regexp_replace(btrim(coalesce(p_payload, '')), '^HZSTH:', '', 'i'));
  v_secret := regexp_replace(v_secret, '[^A-Z0-9]', '', 'g');
  select id into v_checkpoint from th_private.checkpoints where qr_secret = v_secret;

  if v_checkpoint is null then
    v_result := 'unknown_code';
  elsif v_checkpoint = v_route[v_progress + 1] then
    v_result := case when th_private.photo_done(v_team) then 'ok' else 'photo_required' end;
  elsif v_checkpoint = any (v_route[1:v_progress]) then
    v_result := 'already_scanned';
  else
    v_result := 'wrong_checkpoint';
  end if;

  insert into th_private.scans (team_id, checkpoint_id, payload, result)
  values (v_team, v_checkpoint, left(p_payload, 200), v_result);

  if v_result <> 'ok' then
    return jsonb_build_object('ok', false, 'error', v_result);
  end if;

  return th_private.advance_team(v_team, v_progress);
end;
$$;

-- Fotka se vise ne salje kroz bazu (ide u Storage preko edge funkcije).
drop function if exists "public-hzs-treasure-hunt".th_submit_photo(text, text);
drop function if exists "public-hzs-treasure-hunt".th_admin_photo(text, bigint);
drop function if exists "public-hzs-treasure-hunt".th_admin_delete_photo(text, bigint);

-- ---------------------------------------------------------------------------
-- Samo za edge funkciju th-routes (service_role)
-- ---------------------------------------------------------------------------

-- Gde ide fotka tima: checkpoint na koji tim sada ide. Greske kao kod skeniranja, plus too_many_photos.
create or replace function "public-hzs-treasure-hunt".th_svc_photo_target(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_team uuid := th_private.team_from_token(p_token);
  v_status text;
  v_route smallint[];
  v_assigned timestamptz;
  v_progress smallint;
  v_character smallint;
begin
  select status into v_status from "public-hzs-treasure-hunt".th_game where id;
  if v_status <> 'running' then
    return jsonb_build_object('ok', false, 'error', 'game_not_running');
  end if;

  select t.progress, t.character_id, ts.route, ts.route_assigned_at
    into v_progress, v_character, v_route, v_assigned
    from "public-hzs-treasure-hunt".th_teams t
    join th_private.team_secrets ts on ts.team_id = t.id
   where t.id = v_team;

  if v_route is null then
    return jsonb_build_object('ok', false, 'error', 'no_route');
  end if;
  if v_progress >= 5 then
    return jsonb_build_object('ok', false, 'error', 'already_finished');
  end if;
  if (select count(*) from th_private.photos
       where team_id = v_team and checkpoint_id = v_route[v_progress + 1] and created_at >= v_assigned) >= 10 then
    return jsonb_build_object('ok', false, 'error', 'too_many_photos');
  end if;

  return jsonb_build_object(
    'ok', true,
    'team_id', v_team,
    'character_id', v_character,
    'step', v_progress + 1,
    'checkpoint_id', v_route[v_progress + 1]
  );
end;
$$;

create or replace function "public-hzs-treasure-hunt".th_svc_record_photo(
  p_team_id uuid, p_checkpoint_id int, p_path text, p_size int)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into th_private.photos (team_id, checkpoint_id, storage_path, size, mime)
  values (p_team_id, p_checkpoint_id, p_path, p_size, 'image/jpeg');
  insert into th_private.scans (team_id, checkpoint_id, payload, result)
  values (p_team_id, p_checkpoint_id, null, 'photo');
$$;

create or replace function "public-hzs-treasure-hunt".th_svc_photo_path(p_id bigint)
returns text
language sql
security definer
set search_path = ''
as $$
  select storage_path from th_private.photos where id = p_id;
$$;

create or replace function "public-hzs-treasure-hunt".th_svc_delete_photo(p_id bigint)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from th_private.photos where id = p_id;
$$;

-- ---------------------------------------------------------------------------
-- Admin
-- ---------------------------------------------------------------------------

-- Stanje za admin panel (kao ranije) + putanja fotke u Storage-u.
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
               'last_seen_at', (select max(s.last_seen_at) from th_private.sessions s where s.team_id = t.id),
               'devices', (select count(*) from th_private.sessions s where s.team_id = t.id)
             ) order by t.progress desc, t.finished_at nulls last, t.created_at)
        from "public-hzs-treasure-hunt".th_teams t
        join th_private.team_secrets ts on ts.team_id = t.id), '[]'::jsonb),
    'checkpoints', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'hint', c.hint, 'qr_secret', c.qr_secret,
                                          'photo', c.photo, 'has_image', c.hint_image is not null) order by c.id)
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
               'size', coalesce(p.size, octet_length(p.image), 0),
               'path', p.storage_path
             ) order by p.created_at desc)
        from th_private.photos p join "public-hzs-treasure-hunt".th_teams t on t.id = p.team_id), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Dozvole
-- ---------------------------------------------------------------------------

revoke all on all functions in schema th_private from public, anon, authenticated;

revoke execute on function
  "public-hzs-treasure-hunt".th_svc_photo_target(text),
  "public-hzs-treasure-hunt".th_svc_record_photo(uuid, int, text, int),
  "public-hzs-treasure-hunt".th_svc_photo_path(bigint),
  "public-hzs-treasure-hunt".th_svc_delete_photo(bigint)
from public, anon, authenticated;

grant execute on function
  "public-hzs-treasure-hunt".th_svc_photo_target(text),
  "public-hzs-treasure-hunt".th_svc_record_photo(uuid, int, text, int),
  "public-hzs-treasure-hunt".th_svc_photo_path(bigint),
  "public-hzs-treasure-hunt".th_svc_delete_photo(bigint)
to service_role;
