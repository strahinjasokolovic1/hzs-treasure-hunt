-- HZS Treasure Hunt: sema baze.
--
-- Sve je u posebnim semama, pa baza moze da deli Supabase projekat sa drugim aplikacijama.
-- Ime seme ima crtice, pa se u SQL-u uvek pise pod navodnicima: "public-hzs-treasure-hunt".
--
-- Javno (schema "public-hzs-treasure-hunt", citanje za sve, realtime; izlozena preko API-ja):
--   th_game   - stanje igre (jedan red): lobby -> running -> finished
--   th_teams  - izabrani lik i napredak (0..5). Ovo vide svi timovi na mapi.
--               Tim nema svoje ime: zove se kao lik koji je izabrao (imena likova su u aplikaciji).
-- Privatno (schema th_private, nije izlozena preko API-ja):
--   team_secrets   - pristupni kod (4 cifre) i redosled checkpointa (route) svakog tima
--   sessions       - tokeni uredjaja (vise telefona moze da bude ulogovano u isti tim)
--   checkpoints    - 5 checkpointa: interno ime, hint koji vodi DO checkpointa, tajna iz QR koda
--   scans          - log svih skeniranja
--   login_attempts - neuspesni pokusaji unosa koda (zastita od pogadjanja)
--   settings       - hash admin lozinke
--
-- Klijent nikad ne pise direktno u tabele: sve ide kroz funkcije (security definer) ispod.
-- Redosled checkpointa dodeljuje edge funkcija th-routes (biblioteke random-js + js-combinatorics).

create extension if not exists pgcrypto with schema extensions;

create schema if not exists "public-hzs-treasure-hunt";
grant usage on schema "public-hzs-treasure-hunt" to anon, authenticated, service_role;
-- Funkcije u novoj semi se ne izvrsavaju automatski za sve (dozvole se daju pojedinacno, dole).
alter default privileges in schema "public-hzs-treasure-hunt" revoke execute on functions from public;

create schema if not exists th_private;
revoke all on schema th_private from public;

-- ---------------------------------------------------------------------------
-- Tabele
-- ---------------------------------------------------------------------------

create table "public-hzs-treasure-hunt".th_game (
  id boolean primary key default true check (id),
  status text not null default 'lobby' check (status in ('lobby', 'running', 'finished')),
  started_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz not null default now()
);

insert into "public-hzs-treasure-hunt".th_game default values;

create table "public-hzs-treasure-hunt".th_teams (
  id uuid primary key default gen_random_uuid(),
  character_id smallint not null check (character_id between 1 and 10),
  progress smallint not null default 0 check (progress between 0 and 5),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  updated_at timestamptz not null default now()
);

-- Jedan lik = jedan tim (i ime tima).
create unique index th_teams_character_key on "public-hzs-treasure-hunt".th_teams (character_id);

create table th_private.team_secrets (
  team_id uuid primary key references "public-hzs-treasure-hunt".th_teams (id) on delete cascade,
  access_code text not null unique check (access_code ~ '^[0-9]{4}$'),
  route smallint[] check (route is null or cardinality(route) = 5),
  route_assigned_at timestamptz
);

-- Nijedan tim nema isti redosled.
create unique index team_secrets_route_key on th_private.team_secrets (route) where route is not null;

create table th_private.sessions (
  token_hash bytea primary key,
  team_id uuid not null references "public-hzs-treasure-hunt".th_teams (id) on delete cascade,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index sessions_team_idx on th_private.sessions (team_id);

create table th_private.checkpoints (
  id smallint primary key check (id between 1 and 5),
  name text not null,
  hint text not null,
  qr_secret text not null unique check (qr_secret ~ '^[A-Z0-9]{6,16}$')
);

create table th_private.scans (
  id bigint generated always as identity primary key,
  team_id uuid not null references "public-hzs-treasure-hunt".th_teams (id) on delete cascade,
  checkpoint_id smallint,
  payload text,
  result text not null,
  created_at timestamptz not null default now()
);

create index scans_team_idx on th_private.scans (team_id, created_at desc);

create table th_private.login_attempts (
  id bigint generated always as identity primary key,
  ip text not null,
  created_at timestamptz not null default now()
);

create index login_attempts_ip_idx on th_private.login_attempts (ip, created_at desc);

create table th_private.settings (
  id boolean primary key default true check (id),
  admin_password_hash text not null
);

-- ---------------------------------------------------------------------------
-- Pristup: tabele javne seme samo za citanje, privatna sema zatvorena
-- ---------------------------------------------------------------------------

alter table "public-hzs-treasure-hunt".th_game enable row level security;
alter table "public-hzs-treasure-hunt".th_teams enable row level security;

create policy "th_game: svi citaju" on "public-hzs-treasure-hunt".th_game for select to anon, authenticated using (true);
create policy "th_teams: svi citaju" on "public-hzs-treasure-hunt".th_teams for select to anon, authenticated using (true);

revoke insert, update, delete, truncate on "public-hzs-treasure-hunt".th_game, "public-hzs-treasure-hunt".th_teams from anon, authenticated;
grant select on "public-hzs-treasure-hunt".th_game, "public-hzs-treasure-hunt".th_teams to anon, authenticated, service_role;

alter table th_private.team_secrets enable row level security;
alter table th_private.sessions enable row level security;
alter table th_private.checkpoints enable row level security;
alter table th_private.scans enable row level security;
alter table th_private.login_attempts enable row level security;
alter table th_private.settings enable row level security;

-- Mapa se osvezava uzivo (Supabase Realtime).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table "public-hzs-treasure-hunt".th_game, "public-hzs-treasure-hunt".th_teams;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Pomocne funkcije (privatne)
-- ---------------------------------------------------------------------------

create or replace function th_private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger th_teams_touch before update on "public-hzs-treasure-hunt".th_teams
  for each row execute function th_private.touch_updated_at();
create trigger th_game_touch before update on "public-hzs-treasure-hunt".th_game
  for each row execute function th_private.touch_updated_at();

create or replace function th_private.hash_token(p_token text)
returns bytea
language sql
immutable
set search_path = ''
as $$
  select extensions.digest(convert_to(coalesce(p_token, ''), 'UTF8'), 'sha256');
$$;

create or replace function th_private.new_session(p_team_id uuid)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  insert into th_private.sessions (token_hash, team_id) values (th_private.hash_token(v_token), p_team_id);
  return v_token;
end;
$$;

-- Tim iz tokena uredjaja; greska "invalid_session" ako token ne postoji (tim obrisan ili reset).
create or replace function th_private.team_from_token(p_token text)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_team uuid;
begin
  update th_private.sessions
     set last_seen_at = now()
   where token_hash = th_private.hash_token(p_token)
  returning team_id into v_team;

  if v_team is null then
    raise exception 'invalid_session' using errcode = 'P0001';
  end if;
  return v_team;
end;
$$;

-- Nasumicna 4-cifrena sifra (kriptografski izvor), jedinstvena medju timovima.
create or replace function th_private.random_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select lpad(((get_byte(b, 0) * 65536 + get_byte(b, 1) * 256 + get_byte(b, 2)) % 10000)::text, 4, '0')
    from (select extensions.gen_random_bytes(3) as b) r;
$$;

-- Tajna za QR kod: 8 znakova bez slicnih slova (0/O, 1/I).
create or replace function th_private.random_secret()
returns text
language sql
volatile
set search_path = ''
as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', (get_byte(b, i) % 32) + 1, 1), '' order by i)
    from (select extensions.gen_random_bytes(8) as b) r, generate_series(0, 7) as i;
$$;

create or replace function th_private.request_ip()
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_headers json;
  v_ip text;
begin
  begin
    v_headers := nullif(current_setting('request.headers', true), '')::json;
  exception when others then
    v_headers := null;
  end;
  v_ip := coalesce(v_headers ->> 'cf-connecting-ip', split_part(v_headers ->> 'x-forwarded-for', ',', 1));
  return coalesce(nullif(btrim(v_ip), ''), 'unknown');
end;
$$;

create or replace function th_private.assert_admin(p_password text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_hash text;
begin
  select admin_password_hash into v_hash from th_private.settings where id;
  if v_hash is null or p_password is null or extensions.crypt(p_password, v_hash) <> v_hash then
    perform pg_sleep(0.5);
    raise exception 'admin_unauthorized' using errcode = 'P0001';
  end if;
end;
$$;

create or replace function th_private.team_json(p_team_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', t.id,
    'character_id', t.character_id,
    'progress', t.progress,
    'finished_at', t.finished_at
  )
  from "public-hzs-treasure-hunt".th_teams t
  where t.id = p_team_id;
$$;

-- Hintovi koje tim vidi: hint za route[1] (pocetni), pa za svaki sledeci posle skeniranja.
create or replace function th_private.team_hints(p_team_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('step', s.step, 'text', c.hint) order by s.step), '[]'::jsonb)
    from "public-hzs-treasure-hunt".th_teams t
    join th_private.team_secrets ts on ts.team_id = t.id
    cross join lateral unnest(ts.route) with ordinality as s(checkpoint_id, step)
    join th_private.checkpoints c on c.id = s.checkpoint_id
   where t.id = p_team_id
     and ts.route is not null
     and s.step <= least(t.progress + 1, 5)
     and exists (select 1 from "public-hzs-treasure-hunt".th_game g where g.status in ('running', 'finished'));
$$;

-- ---------------------------------------------------------------------------
-- API za timove (anon)
-- ---------------------------------------------------------------------------

-- Prijava tima = izbor lika. Tim se zove kao lik.
create or replace function "public-hzs-treasure-hunt".th_signup(p_character_id int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_team uuid;
  v_code text;
  v_status text;
begin
  if p_character_id is null or p_character_id < 1 or p_character_id > 10 then
    raise exception 'invalid_character' using errcode = 'P0001';
  end if;

  select status into v_status from "public-hzs-treasure-hunt".th_game where id;
  if v_status = 'finished' then
    raise exception 'game_finished' using errcode = 'P0001';
  end if;

  begin
    insert into "public-hzs-treasure-hunt".th_teams (character_id) values (p_character_id) returning id into v_team;
  exception when unique_violation then
    raise exception 'character_taken' using errcode = 'P0001';
  end;

  for i in 1..200 loop
    v_code := th_private.random_code();
    begin
      insert into th_private.team_secrets (team_id, access_code) values (v_team, v_code);
      exit;
    exception when unique_violation then
      v_code := null;
    end;
  end loop;
  if v_code is null then
    raise exception 'no_free_code' using errcode = 'P0001';
  end if;

  return jsonb_build_object(
    'token', th_private.new_session(v_team),
    'code', v_code,
    'team', th_private.team_json(v_team)
  );
end;
$$;

create or replace function "public-hzs-treasure-hunt".th_login(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ip text := th_private.request_ip();
  v_code text := btrim(coalesce(p_code, ''));
  v_team uuid;
begin
  -- Najvise 25 pogresnih kodova u 10 minuta sa iste adrese (timovi na fakultetu dele WiFi).
  if (select count(*) from th_private.login_attempts
       where ip = v_ip and created_at > now() - interval '10 minutes') >= 25 then
    raise exception 'too_many_attempts' using errcode = 'P0001';
  end if;

  if v_code ~ '^[0-9]{4}$' then
    select team_id into v_team from th_private.team_secrets where access_code = v_code;
  end if;

  if v_team is null then
    insert into th_private.login_attempts (ip) values (v_ip);
    delete from th_private.login_attempts where created_at < now() - interval '1 day';
    return jsonb_build_object('error', 'invalid_code');
  end if;

  return jsonb_build_object(
    'token', th_private.new_session(v_team),
    'code', v_code,
    'team', th_private.team_json(v_team)
  );
end;
$$;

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
    'hints', th_private.team_hints(v_team)
  );
end;
$$;

create or replace function "public-hzs-treasure-hunt".th_logout(p_token text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from th_private.sessions where token_hash = th_private.hash_token(p_token);
$$;

-- Skeniran QR kod. Sadrzaj koda je "HZSTH:<tajna>"; rucno se moze uneti i samo tajna.
-- Rezultat: ok=true (napredak, sledeci hint) ili error: unknown_code / wrong_checkpoint /
-- already_scanned / already_finished / game_not_running / no_route / too_many_scans.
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
       where team_id = v_team and created_at > now() - interval '5 minutes' and result <> 'ok') >= 20 then
    return jsonb_build_object('ok', false, 'error', 'too_many_scans');
  end if;

  v_secret := upper(regexp_replace(btrim(coalesce(p_payload, '')), '^HZSTH:', '', 'i'));
  v_secret := regexp_replace(v_secret, '[^A-Z0-9]', '', 'g');
  select id into v_checkpoint from th_private.checkpoints where qr_secret = v_secret;

  if v_checkpoint is null then
    v_result := 'unknown_code';
  elsif v_checkpoint = v_route[v_progress + 1] then
    v_result := 'ok';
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

  update "public-hzs-treasure-hunt".th_teams
     set progress = v_progress + 1,
         finished_at = case when v_progress + 1 = 5 then now() else null end
   where id = v_team;

  return jsonb_build_object(
    'ok', true,
    'step', v_progress + 1,
    'finished', v_progress + 1 = 5,
    'rank', case when v_progress + 1 = 5
                 then (select count(*) from "public-hzs-treasure-hunt".th_teams where finished_at is not null)
            end,
    'team', th_private.team_json(v_team),
    'hints', th_private.team_hints(v_team)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- API za admin panel (lozinka se proverava u svakoj funkciji)
-- ---------------------------------------------------------------------------

create or replace function "public-hzs-treasure-hunt".th_admin_check(p_password text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform th_private.assert_admin(p_password);
  return true;
end;
$$;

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
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'hint', c.hint, 'qr_secret', c.qr_secret) order by c.id)
        from th_private.checkpoints c), '[]'::jsonb),
    'scans', coalesce((
      select jsonb_agg(x order by x.created_at desc) from (
        select s.created_at, s.result, s.checkpoint_id, t.character_id
          from th_private.scans s join "public-hzs-treasure-hunt".th_teams t on t.id = s.team_id
         order by s.created_at desc
         limit 60) x), '[]'::jsonb)
  );
end;
$$;

create or replace function "public-hzs-treasure-hunt".th_admin_save_checkpoint(p_password text, p_id int, p_name text, p_hint text)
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
  update th_private.checkpoints set name = btrim(p_name), hint = btrim(p_hint) where id = p_id;
  if not found then
    raise exception 'invalid_checkpoint' using errcode = 'P0001';
  end if;
end;
$$;

create or replace function "public-hzs-treasure-hunt".th_admin_regenerate_secret(p_password text, p_id int)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret text := th_private.random_secret();
begin
  perform th_private.assert_admin(p_password);
  update th_private.checkpoints set qr_secret = v_secret where id = p_id;
  return v_secret;
end;
$$;

-- Kraj igre (skeniranje se zakljucava) ili nastavak zavrsene igre.
create or replace function "public-hzs-treasure-hunt".th_admin_set_status(p_password text, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform th_private.assert_admin(p_password);
  if p_status = 'finished' then
    update "public-hzs-treasure-hunt".th_game set status = 'finished', finished_at = now() where id;
  elsif p_status = 'running' then
    if exists (select 1 from th_private.team_secrets where route is null) then
      raise exception 'teams_without_route' using errcode = 'P0001';
    end if;
    update "public-hzs-treasure-hunt".th_game set status = 'running', finished_at = null where id and started_at is not null;
    if not found then
      raise exception 'game_not_started' using errcode = 'P0001';
    end if;
  else
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
end;
$$;

-- Nova igra: napredak i rute se brisu (timovi ostaju), ili se brisu i svi timovi.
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
    update th_private.team_secrets set route = null, route_assigned_at = null where true;
    update "public-hzs-treasure-hunt".th_teams set progress = 0, finished_at = null where true;
    delete from th_private.scans where true;
  end if;
  update "public-hzs-treasure-hunt".th_game set status = 'lobby', started_at = null, finished_at = null where id;
end;
$$;

create or replace function "public-hzs-treasure-hunt".th_admin_delete_team(p_password text, p_team_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform th_private.assert_admin(p_password);
  delete from "public-hzs-treasure-hunt".th_teams where id = p_team_id;
end;
$$;

create or replace function "public-hzs-treasure-hunt".th_admin_change_password(p_password text, p_new_password text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform th_private.assert_admin(p_password);
  if char_length(coalesce(p_new_password, '')) < 8 then
    raise exception 'password_too_short' using errcode = 'P0001';
  end if;
  update th_private.settings set admin_password_hash = extensions.crypt(p_new_password, extensions.gen_salt('bf')) where id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Samo za edge funkciju th-routes (service_role)
-- ---------------------------------------------------------------------------

create or replace function "public-hzs-treasure-hunt".th_svc_team_from_token(p_token text)
returns uuid
language sql
security definer
set search_path = ''
as $$
  select th_private.team_from_token(p_token);
$$;

create or replace function "public-hzs-treasure-hunt".th_svc_route_state()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'status', (select status from "public-hzs-treasure-hunt".th_game where id),
    'teams', coalesce((select jsonb_agg(jsonb_build_object('team_id', team_id, 'route', route))
                         from th_private.team_secrets), '[]'::jsonb)
  );
$$;

-- p_routes: [{ "team_id": "...", "route": [3,1,5,2,4] }, ...]. Dodeljuje se samo timovima bez rute.
-- Svaka ruta mora biti permutacija 1..5; jedinstvenost cuva indeks team_secrets_route_key.
-- p_start = true: igra prelazi u "running" (pokretanje iz admin panela).
create or replace function "public-hzs-treasure-hunt".th_svc_apply_routes(p_routes jsonb, p_start boolean)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_route smallint[];
  v_count int := 0;
begin
  for v_item in select * from jsonb_array_elements(coalesce(p_routes, '[]'::jsonb)) loop
    v_route := array(select (jsonb_array_elements_text(v_item -> 'route'))::smallint);
    if (select array_agg(x order by x) from unnest(v_route) x) is distinct from array[1,2,3,4,5]::smallint[] then
      raise exception 'invalid_route' using errcode = 'P0001';
    end if;
    update th_private.team_secrets
       set route = v_route, route_assigned_at = now()
     where team_id = (v_item ->> 'team_id')::uuid and route is null;
    if found then
      v_count := v_count + 1;
    end if;
  end loop;

  if p_start then
    if exists (select 1 from th_private.team_secrets where route is null) then
      raise exception 'teams_without_route' using errcode = 'P0001';
    end if;
    update "public-hzs-treasure-hunt".th_game
       set status = 'running', started_at = coalesce(started_at, now()), finished_at = null
     where id;
  end if;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- Dozvole za funkcije
-- ---------------------------------------------------------------------------

revoke all on all functions in schema th_private from public, anon, authenticated;

revoke execute on function
  "public-hzs-treasure-hunt".th_signup(int),
  "public-hzs-treasure-hunt".th_login(text),
  "public-hzs-treasure-hunt".th_me(text),
  "public-hzs-treasure-hunt".th_logout(text),
  "public-hzs-treasure-hunt".th_scan(text, text),
  "public-hzs-treasure-hunt".th_admin_check(text),
  "public-hzs-treasure-hunt".th_admin_state(text),
  "public-hzs-treasure-hunt".th_admin_save_checkpoint(text, int, text, text),
  "public-hzs-treasure-hunt".th_admin_regenerate_secret(text, int),
  "public-hzs-treasure-hunt".th_admin_set_status(text, text),
  "public-hzs-treasure-hunt".th_admin_reset(text, boolean),
  "public-hzs-treasure-hunt".th_admin_delete_team(text, uuid),
  "public-hzs-treasure-hunt".th_admin_change_password(text, text),
  "public-hzs-treasure-hunt".th_svc_team_from_token(text),
  "public-hzs-treasure-hunt".th_svc_route_state(),
  "public-hzs-treasure-hunt".th_svc_apply_routes(jsonb, boolean)
from public, anon, authenticated;

grant execute on function
  "public-hzs-treasure-hunt".th_signup(int),
  "public-hzs-treasure-hunt".th_login(text),
  "public-hzs-treasure-hunt".th_me(text),
  "public-hzs-treasure-hunt".th_logout(text),
  "public-hzs-treasure-hunt".th_scan(text, text),
  "public-hzs-treasure-hunt".th_admin_check(text),
  "public-hzs-treasure-hunt".th_admin_state(text),
  "public-hzs-treasure-hunt".th_admin_save_checkpoint(text, int, text, text),
  "public-hzs-treasure-hunt".th_admin_regenerate_secret(text, int),
  "public-hzs-treasure-hunt".th_admin_set_status(text, text),
  "public-hzs-treasure-hunt".th_admin_reset(text, boolean),
  "public-hzs-treasure-hunt".th_admin_delete_team(text, uuid),
  "public-hzs-treasure-hunt".th_admin_change_password(text, text)
to anon, authenticated, service_role;

grant execute on function
  "public-hzs-treasure-hunt".th_svc_team_from_token(text),
  "public-hzs-treasure-hunt".th_svc_route_state(),
  "public-hzs-treasure-hunt".th_svc_apply_routes(jsonb, boolean)
to service_role;

-- ---------------------------------------------------------------------------
-- Pocetni podaci: 5 checkpointa (tekst se menja u admin panelu) i admin lozinka
-- ---------------------------------------------------------------------------

insert into th_private.checkpoints (id, name, hint, qr_secret)
select i, 'Checkpoint ' || i, 'Hint za checkpoint ' || i || ' (izmeni u admin panelu).', th_private.random_secret()
  from generate_series(1, 5) as i;

-- Admin lozinka se ne cuva u repou: ovde se upisuje nasumicna koju niko ne zna.
-- Posle prve migracije postavi svoju (Supabase SQL Editor):
--   update th_private.settings set admin_password_hash = extensions.crypt('<nova lozinka>', extensions.gen_salt('bf')) where id;
insert into th_private.settings (admin_password_hash)
values (extensions.crypt(encode(extensions.gen_random_bytes(32), 'hex'), extensions.gen_salt('bf')));
