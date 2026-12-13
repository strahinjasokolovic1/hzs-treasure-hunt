-- Checkpointi i zagonetke iz dokumenta igre (igra.docx) + slika uz hint.
--
-- Tok igre: zagonetka (hint) vodi do lokacije, tamo osoba zaduzena za checkpoint da zadatak,
-- tim ga izvrsi i skenira QR kod koji mu ta osoba pokaze -> zagonetka za sledeci checkpoint.
-- Izuzetak je checkpoint 1 (jelka): foto-checkpoint bez QR koda, fotka se cuva u bazi.
--
-- Slika uz hint (npr. rebus za checkpoint 3): cuva se u th_private.checkpoints.hint_image.
-- Tim je dobija posebnim pozivom (th_hint_image) tek kad je hint otkljucan, pa ne putuje
-- uz svako osvezavanje stanja tima.

alter table th_private.checkpoints
  add column hint_image bytea,
  add column hint_image_mime text;

-- ---------------------------------------------------------------------------
-- Sadrzaj checkpointa (ime vide samo organizatori, hint je zagonetka koju vidi tim)
-- ---------------------------------------------------------------------------

update th_private.checkpoints c
   set name = v.name, hint = v.hint, photo = v.photo
  from (values
    (1, 'Jelka (fotka sa rajfovima i kapama)',
        'Kad padne prvi sneg, kad zabeli se breg, pevajte dalje i naći ćete lokaciju!',
        true),
    (2, 'Pasarela (zagonetka sa periodnim sistemom)',
        'Društvo naše staro, uz iskustvo ovo, sada traži prolaz iz starog u novo.',
        false),
    (3, 'Serveri (nova zgrada, 4. sprat)',
        'Na vrh brda vrba mrda, mnogo jako vrba vuče, sve će kablove da izvuče.',
        false),
    (4, 'Kineski simboli (crveni znakovi)',
        'Praćenjem crvenih znakova na putu, još malo vas čeka bina, a do tad nek se traži Republika – __________!',
        false),
    (5, 'Amfiteatar 1 (alternativni ulaz)',
        E'Duboko pod zemljom, u zgradi staroj, pa tuljak spava u tišini pravoj. Slikaj se s njim, ispuni zadatak, ali da li tamo neće biti put kratak?\nPa tuljak je opasan, zato dobro pazi, na glavni ulaz tamo ne ulazi.',
        false)
  ) as v(id, name, hint, photo)
 where c.id = v.id;

-- Rebus "NOVA ZGRADA" (novac' + Z + grad + A) uz zagonetku za servere.
update th_private.checkpoints
   set hint_image_mime = 'image/jpeg',
       hint_image = decode('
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
7tOyHWHcO1fH3/dqcoadki43sh1j3DtXx5/3adkOse4dq+PP+7TlDVdmi4zsh1j3EtXx5/3adkOsO4lq+PP+7TlDVdmoXG9kOse4
lq+PP+7UOvutJRycdrtEDnbuUdVSSBvh2QwZ9KcoaZbk9snVIo2Mdl0NskMgHvdqRuznx7J9C6ZvtQudsFifQyz1dVUPrK+rcH1N
S8YLyNwAHvWgbgF0YGBhcsrutxKIiyooUogIiICIiBhERAREQFClEEIpUKAoypXzwQEKcUQYnQMfzb18daN6FmByvoKRawCkZhOt
GcFscUWka/WjE60YtlMINbrRinrRi2EQa/WjE60YtlEGt1oxOtGLZRBrdaMTrRi2FKDW60YnWjFsog1utGJ1oxbCIMApmDmWZrQ3
cFKYQSiIgIiIChSiCFKKEEoiICIiAiIgIiIHBMoiACiIgIilBCIiIIiIosb4Wv4hZEQaxpGJ1oxbCINfrRidaMWwiDX60YnWjFsI
g1+s2J1oxbCINfrRidaMWyoQa/WjOhOtGLYRBr9aMTrRi2EQa/WjE60YtjCnCDW60YpbSsB4LOiCGtDeAX0oRBKIiAiIgIihBKKE
CCUREBERAUImFARCiAoKlfJ8CCQoypUZ8CivkL686+BvX0oqcr6KgBStMgUqFKohSERAREQEREBERAREQEREBEUIJUKVCApUIglQ
ilA5kUZRQSihFQ51KhSgIiICIiAiIgIiICIiIIiIoiIgIiIChSoQFKhSgIiIIUooQSoUqMoCJlEBSoypQEREBQpRBClEQERQglEU
ICIpQQiIEEoiICKEQERFA50REBfJX0oKCOZPOpUb+ZFj45gvocCiLKpUoi0ylERESnMiKqIiIhzIiICIiKcyIiIjnREQEREURERB
OZEQSFCIiihEUBSiIHOpRFUQiIiilEQEREQRERRERAREQFBRFECp5kRVUKURBAUoiCApREEIiIgEREURERBERFEREEoERBHOpREE
IiICIiAp5giIiEREBERFE5iiICIigFERBDuZAiIQ5lCIiv/Z
', 'base64')
 where id = 3;

-- ---------------------------------------------------------------------------
-- Hintovi tima: + oznaka da hint ima sliku
-- ---------------------------------------------------------------------------

create or replace function th_private.team_hints(p_team_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'step', s.step,
           'text', c.hint,
           'photo', c.photo,
           'image', c.hint_image is not null
         ) order by s.step), '[]'::jsonb)
    from "public-hzs-treasure-hunt".th_teams t
    join th_private.team_secrets ts on ts.team_id = t.id
    cross join lateral unnest(ts.route) with ordinality as s(checkpoint_id, step)
    join th_private.checkpoints c on c.id = s.checkpoint_id
   where t.id = p_team_id
     and ts.route is not null
     and s.step <= least(t.progress + 1, 5)
     and exists (select 1 from "public-hzs-treasure-hunt".th_game g where g.status in ('running', 'finished'));
$$;

-- Slika uz hint za korak p_step, samo ako je tom timu taj hint vec otkljucan.
create or replace function "public-hzs-treasure-hunt".th_hint_image(p_token text, p_step int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_team uuid := th_private.team_from_token(p_token);
  v_image jsonb;
begin
  select jsonb_build_object('mime', c.hint_image_mime, 'data', translate(encode(c.hint_image, 'base64'), E'\n', ''))
    into v_image
    from "public-hzs-treasure-hunt".th_teams t
    join th_private.team_secrets ts on ts.team_id = t.id
    join th_private.checkpoints c on c.id = ts.route[p_step]
   where t.id = v_team
     and ts.route is not null
     and p_step between 1 and least(t.progress + 1, 5)
     and c.hint_image is not null
     and exists (select 1 from "public-hzs-treasure-hunt".th_game g where g.status in ('running', 'finished'));
  if v_image is null then
    raise exception 'hint_image_not_found' using errcode = 'P0001';
  end if;
  return v_image;
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin: slika uz hint
-- ---------------------------------------------------------------------------

-- p_image: JPEG ili PNG kao base64 (moze i data URL); null brise sliku.
create or replace function "public-hzs-treasure-hunt".th_admin_set_hint_image(p_password text, p_id int, p_image text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_image bytea;
  v_mime text;
begin
  perform th_private.assert_admin(p_password);

  if p_image is null then
    update th_private.checkpoints set hint_image = null, hint_image_mime = null where id = p_id;
  else
    if char_length(p_image) > 4 * 1024 * 1024 then
      raise exception 'photo_too_large' using errcode = 'P0001';
    end if;
    begin
      v_image := decode(regexp_replace(regexp_replace(p_image, '^data:[^,]*,', ''), '\s', '', 'g'), 'base64');
    exception when others then
      raise exception 'invalid_photo' using errcode = 'P0001';
    end;
    if substring(v_image from 1 for 3) = '\xffd8ff'::bytea then
      v_mime := 'image/jpeg';
    elsif substring(v_image from 1 for 8) = '\x89504e470d0a1a0a'::bytea then
      v_mime := 'image/png';
    else
      raise exception 'invalid_photo' using errcode = 'P0001';
    end if;
    update th_private.checkpoints set hint_image = v_image, hint_image_mime = v_mime where id = p_id;
  end if;

  if not found then
    raise exception 'invalid_checkpoint' using errcode = 'P0001';
  end if;
end;
$$;

create or replace function "public-hzs-treasure-hunt".th_admin_hint_image(p_password text, p_id int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_image jsonb;
begin
  perform th_private.assert_admin(p_password);
  select jsonb_build_object('mime', c.hint_image_mime, 'data', translate(encode(c.hint_image, 'base64'), E'\n', ''))
    into v_image
    from th_private.checkpoints c
   where c.id = p_id and c.hint_image is not null;
  if v_image is null then
    raise exception 'hint_image_not_found' using errcode = 'P0001';
  end if;
  return v_image;
end;
$$;

-- Stanje za admin panel (kao ranije) + has_image po checkpointu.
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
               'size', octet_length(p.image)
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
  "public-hzs-treasure-hunt".th_hint_image(text, int),
  "public-hzs-treasure-hunt".th_admin_set_hint_image(text, int, text),
  "public-hzs-treasure-hunt".th_admin_hint_image(text, int)
from public, anon, authenticated;

grant execute on function
  "public-hzs-treasure-hunt".th_hint_image(text, int),
  "public-hzs-treasure-hunt".th_admin_set_hint_image(text, int, text),
  "public-hzs-treasure-hunt".th_admin_hint_image(text, int)
to anon, authenticated, service_role;
