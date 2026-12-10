begin;

create schema dinner_private;
revoke all on schema dinner_private from public, anon, authenticated;

create table dinner_private.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create table dinner_private.rooms (
  code text primary key check (code ~ '^[A-HJ-NP-Z2-9]{5}$'),
  host_id uuid not null references auth.users(id) on delete cascade,
  player_count integer not null default 0 check (player_count between 0 and 200)
);

create table dinner_private.players (
  id uuid primary key default gen_random_uuid(),
  room_code text not null references dinner_private.rooms(code) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  name text not null check (char_length(name) between 1 and 32),
  unique (room_code, user_id)
);

create table dinner_private.rounds (
  id uuid primary key default gen_random_uuid(),
  room_code text not null references dinner_private.rooms(code) on delete cascade,
  is_current boolean not null default true,
  target integer not null default 150 check (target between 1 and 1000),
  start_at timestamptz,
  ended boolean not null default false,
  entrants integer not null default 0 check (entrants between 0 and 200),
  finished integer not null default 0 check (finished between 0 and entrants)
);

create unique index dinner_current_round on dinner_private.rounds (room_code) where is_current;
create index dinner_round_room on dinner_private.rounds (room_code);

create table dinner_private.results (
  round_id uuid not null references dinner_private.rounds(id) on delete cascade,
  player_id uuid not null references dinner_private.players(id) on delete cascade,
  taps integer not null default 0 check (taps between 0 and 1000),
  place integer check (place between 1 and 200),
  primary key (round_id, player_id),
  unique (round_id, place)
);

create table dinner_private.viewers (
  room_code text not null references dinner_private.rooms(code) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (room_code, user_id)
);

create table public.dinner_room_events (
  code text primary key references dinner_private.rooms(code) on delete cascade,
  revision bigint not null default 0
);

alter table dinner_private.admins enable row level security;
alter table dinner_private.rooms enable row level security;
alter table dinner_private.players enable row level security;
alter table dinner_private.rounds enable row level security;
alter table dinner_private.results enable row level security;
alter table dinner_private.viewers enable row level security;
alter table public.dinner_room_events enable row level security;

revoke all on public.dinner_room_events from public, anon, authenticated;
grant select on public.dinner_room_events to authenticated;

create function dinner_private.fail(p_status text, p_message text)
returns void language plpgsql set search_path = '' as $$
begin
  raise using errcode = 'PT' || p_status, message = p_message;
end
$$;

create function dinner_private.is_admin()
returns boolean language sql stable set search_path = '' as $$
  select not coalesce((auth.jwt()->>'is_anonymous')::boolean, false)
    and exists (select 1 from dinner_private.admins where user_id = auth.uid());
$$;

create function dinner_private.can_watch(p_code text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from dinner_private.rooms as room
    where room.code = p_code and room.host_id = auth.uid() and dinner_private.is_admin()
  ) or exists (
    select 1 from dinner_private.viewers where room_code = p_code and user_id = auth.uid()
  );
$$;

revoke execute on function dinner_private.can_watch(text) from public, anon, authenticated;
grant execute on function dinner_private.can_watch(text) to authenticated;

create policy dinner_events_read on public.dinner_room_events for select to authenticated
  using (dinner_private.can_watch(code));

alter publication supabase_realtime add table public.dinner_room_events;

create function dinner_private.ping(p_code text)
returns void language sql set search_path = '' as $$
  update public.dinner_room_events set revision = revision + 1 where code = p_code;
$$;

create function dinner_private.snapshot(
  p_room dinner_private.rooms,
  p_round dinner_private.rounds
)
returns jsonb language sql set search_path = '' as $$
  select jsonb_build_object(
    'code', p_room.code,
    'roundId', p_round.id,
    'phase', case
      when p_round.ended then 'finished'
      when p_round.start_at is null then 'lobby'
      when clock_timestamp() < p_round.start_at then 'countdown'
      else 'playing'
    end,
    'startAt', (extract(epoch from p_round.start_at) * 1000)::bigint,
    'serverNow', (extract(epoch from clock_timestamp()) * 1000)::bigint,
    'target', p_round.target,
    'count', case when p_round.start_at is null then p_room.player_count else p_round.entrants end,
    'finished', p_round.finished
  );
$$;

create function dinner_private.roster(
  p_room dinner_private.rooms,
  p_round dinner_private.rounds,
  p_limit integer
)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(
    jsonb_build_object('id', id, 'name', name, 'taps', taps, 'place', place)
    order by place nulls last, taps desc, id
  ), '[]'::jsonb)
  from (
    select player.id, player.name, coalesce(result.taps, 0) as taps, result.place
    from dinner_private.players as player
    left join dinner_private.results as result on result.player_id = player.id and result.round_id = p_round.id
    where player.room_code = p_room.code and (p_round.start_at is null or result.player_id is not null)
    order by result.place nulls last, coalesce(result.taps, 0) desc, player.id
    limit p_limit
  ) as standings;
$$;

create function public.dinner_create()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_code text;
  v_seed bytea;
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  if not dinner_private.is_admin() then
    perform dinner_private.fail('403', 'Создавать комнаты может только администратор');
  end if;
  loop
    v_seed := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    select string_agg(substr(v_alphabet, get_byte(v_seed, i) % 32 + 1, 1), '' order by i)
      into v_code from generate_series(0, 4) as bucket(i);
    insert into dinner_private.rooms(code, host_id) values (v_code, auth.uid())
      on conflict (code) do nothing;
    exit when found;
  end loop;
  insert into dinner_private.rounds(room_code) values (v_code);
  insert into public.dinner_room_events(code) values (v_code);
  return jsonb_build_object('code', v_code);
end
$$;

create function public.dinner_join(p_code text, p_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_room dinner_private.rooms;
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
begin
  if auth.uid() is null then
    perform dinner_private.fail('401', 'Войдите в комнату снова');
  end if;
  select * into v_room from dinner_private.rooms where code = p_code for update;
  if not found then perform dinner_private.fail('404', 'Комната не найдена'); end if;
  if exists (select 1 from dinner_private.players where room_code = p_code and user_id = auth.uid()) then
    return jsonb_build_object('code', p_code);
  end if;
  if v_room.player_count >= 200 then perform dinner_private.fail('409', 'Все 200 мест заняты'); end if;
  if exists (select 1 from dinner_private.rounds where room_code = p_code and is_current and start_at is not null) then
    perform dinner_private.fail('409', 'Раунд уже начался. Дождитесь нового раунда');
  end if;
  if char_length(v_name) not between 1 and 32 then
    perform dinner_private.fail('400', 'Введите имя длиной до 32 символов');
  end if;
  insert into dinner_private.players(room_code, user_id, name) values (p_code, auth.uid(), v_name);
  update dinner_private.rooms set player_count = player_count + 1 where code = p_code;
  perform dinner_private.ping(p_code);
  return jsonb_build_object('code', p_code);
end
$$;

create function public.dinner_watch(p_code text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    perform dinner_private.fail('401', 'Сессия проектора недоступна');
  end if;
  if not exists (select 1 from dinner_private.rooms where code = p_code) then
    perform dinner_private.fail('404', 'Комната не найдена');
  end if;
  insert into dinner_private.viewers(room_code, user_id) values (p_code, auth.uid()) on conflict do nothing;
end
$$;

create function public.dinner_read(p_code text, p_view text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_room dinner_private.rooms;
  v_round dinner_private.rounds;
  v_player dinner_private.players;
  v_result dinner_private.results;
  v_snapshot jsonb;
begin
  select * into v_room from dinner_private.rooms where code = p_code;
  if not found then perform dinner_private.fail('404', 'Комната не найдена'); end if;
  select * into v_round from dinner_private.rounds where room_code = p_code and is_current;
  v_snapshot := dinner_private.snapshot(v_room, v_round);

  if p_view = 'host' then
    if auth.uid() is distinct from v_room.host_id or not dinner_private.is_admin() then
      perform dinner_private.fail('403', 'Нужен доступ администратора');
    end if;
    return v_snapshot || jsonb_build_object('players', dinner_private.roster(v_room, v_round, 200));
  elsif p_view = 'guest' then
    select * into v_player from dinner_private.players where room_code = p_code and user_id = auth.uid();
    if not found then perform dinner_private.fail('401', 'Войдите в комнату снова'); end if;
    select * into v_result from dinner_private.results where round_id = v_round.id and player_id = v_player.id;
    return v_snapshot || jsonb_build_object('player', jsonb_build_object(
      'id', v_player.id, 'name', v_player.name, 'taps', coalesce(v_result.taps, 0), 'place', v_result.place
    ));
  elsif p_view = 'screen' then
    v_snapshot := v_snapshot || jsonb_build_object(
      'leaders', case when v_round.start_at is null then '[]'::jsonb else dinner_private.roster(v_room, v_round, 10) end
    );
    if v_round.ended then
      v_snapshot := v_snapshot || jsonb_build_object('results', dinner_private.roster(v_room, v_round, 200));
    end if;
    return v_snapshot;
  end if;
  perform dinner_private.fail('400', 'Неизвестный экран');
  return null;
end
$$;

create function public.dinner_round(
  p_code text, p_round_id uuid, p_action text, p_target integer default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_room dinner_private.rooms;
  v_round dinner_private.rounds;
begin
  select * into v_room from dinner_private.rooms where code = p_code for update;
  if not found then perform dinner_private.fail('404', 'Комната не найдена'); end if;
  if auth.uid() is distinct from v_room.host_id or not dinner_private.is_admin() then
    perform dinner_private.fail('403', 'Нужен доступ администратора');
  end if;
  select * into v_round from dinner_private.rounds where room_code = p_code and is_current for update;
  if v_round.id is distinct from p_round_id then perform dinner_private.fail('409', 'Раунд сменился'); end if;
  case p_action
    when 'start' then
      if v_round.start_at is not null or v_room.player_count = 0 then
        perform dinner_private.fail('409', 'Для старта нужен хотя бы один гость в лобби');
      end if;
      if p_target is null or p_target not between 1 and 1000 then
        perform dinner_private.fail('400', 'Укажите цель от 1 до 1000');
      end if;
      insert into dinner_private.results(round_id, player_id)
        select v_round.id, player.id from dinner_private.players as player where player.room_code = p_code;
      update dinner_private.rounds set
        target = p_target, entrants = v_room.player_count, start_at = clock_timestamp() + interval '3 seconds'
        where id = v_round.id;
    when 'end' then
      if v_round.start_at is null then perform dinner_private.fail('409', 'Раунд ещё не начался'); end if;
      update dinner_private.rounds set ended = true where id = v_round.id;
    when 'reset' then
      if not v_round.ended then perform dinner_private.fail('409', 'Сначала завершите раунд'); end if;
      update dinner_private.rounds set is_current = false where id = v_round.id;
      insert into dinner_private.rounds(room_code, target) values (p_code, v_round.target);
    else perform dinner_private.fail('400', 'Неизвестное действие');
  end case;
  perform dinner_private.ping(p_code);
  return public.dinner_read(p_code, 'host');
end
$$;

create function public.dinner_score(p_code text, p_round_id uuid, p_taps integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_round dinner_private.rounds;
  v_player_id uuid;
  v_result dinner_private.results;
  v_finishing boolean;
begin
  select id into v_player_id from dinner_private.players where room_code = p_code and user_id = auth.uid();
  if not found then perform dinner_private.fail('401', 'Войдите в комнату снова'); end if;
  select * into v_round from dinner_private.rounds where id = p_round_id and room_code = p_code and is_current;
  if not found then perform dinner_private.fail('409', 'Раунд сменился'); end if;

  -- Partial writes share the round lock. Finishes take it exclusively to allocate places.
  v_finishing := p_taps = v_round.target;
  if v_finishing then
    select * into v_round from dinner_private.rounds where id = p_round_id and is_current for update;
  else
    select * into v_round from dinner_private.rounds where id = p_round_id and is_current for share;
  end if;
  if not found then perform dinner_private.fail('409', 'Раунд сменился'); end if;
  select * into v_result from dinner_private.results where round_id = p_round_id and player_id = v_player_id for update;
  if v_result.place is not null then return public.dinner_read(p_code, 'guest'); end if;
  if v_round.ended or v_round.start_at is null or clock_timestamp() < v_round.start_at then
    perform dinner_private.fail('409', 'Раунд сейчас не идёт');
  end if;
  if v_result.player_id is null or p_taps is null or p_taps not between 0 and v_round.target then
    perform dinner_private.fail('400', 'Недопустимый счёт');
  end if;
  if (p_taps = v_round.target) is distinct from v_finishing then
    perform dinner_private.fail('409', 'Цель изменилась');
  end if;

  if v_finishing then
    update dinner_private.results set taps = p_taps, place = v_round.finished + 1
      where round_id = p_round_id and player_id = v_player_id;
    update dinner_private.rounds set finished = finished + 1, ended = finished + 1 = entrants where id = p_round_id;
    perform dinner_private.ping(p_code);
  elsif p_taps > v_result.taps then
    update dinner_private.results set taps = p_taps where round_id = p_round_id and player_id = v_player_id;
  end if;
  return public.dinner_read(p_code, 'guest');
end
$$;

revoke execute on function public.dinner_create(), public.dinner_join(text, text), public.dinner_watch(text),
  public.dinner_read(text, text), public.dinner_round(text, uuid, text, integer),
  public.dinner_score(text, uuid, integer) from public, anon, authenticated;
grant execute on function public.dinner_read(text, text) to anon, authenticated;
grant execute on function public.dinner_create(), public.dinner_join(text, text), public.dinner_watch(text),
  public.dinner_round(text, uuid, text, integer), public.dinner_score(text, uuid, integer) to authenticated;

commit;
