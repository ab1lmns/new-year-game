begin;

-- Keep old membership rows so removing a player never cascades into past rounds.
alter table dinner_private.players
  add column removed_round_id uuid;

alter table dinner_private.players drop constraint players_room_code_user_id_key;
create unique index dinner_active_room_player
  on dinner_private.players (room_code, user_id) where removed_round_id is null;
create index dinner_removed_room_player
  on dinner_private.players (room_code, user_id, removed_round_id) where removed_round_id is not null;

create function dinner_private.active_player(p_code text)
returns dinner_private.players language plpgsql stable set search_path = '' as $$
declare
  v_player dinner_private.players;
begin
  select * into v_player from dinner_private.players
    where room_code = p_code and user_id = auth.uid() and removed_round_id is null;
  if found then return v_player; end if;
  if exists (select 1 from dinner_private.players where room_code = p_code and user_id = auth.uid()) then
    perform dinner_private.fail('410', 'Ведущий удалил вас из раунда');
  end if;
  perform dinner_private.fail('401', 'Войдите в комнату снова');
  return null;
end
$$;

create or replace function dinner_private.roster(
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
    where player.room_code = p_room.code
      and ((p_round.start_at is null and player.removed_round_id is null) or result.player_id is not null)
    order by result.place nulls last, coalesce(result.taps, 0) desc, player.id
    limit p_limit
  ) as standings;
$$;

create or replace function public.dinner_join(p_code text, p_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_room dinner_private.rooms;
  v_round dinner_private.rounds;
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
begin
  if auth.uid() is null then
    perform dinner_private.fail('401', 'Войдите в комнату снова');
  end if;
  select * into v_room from dinner_private.rooms where code = p_code for update;
  if not found then perform dinner_private.fail('404', 'Комната не найдена'); end if;
  if exists (select 1 from dinner_private.players where room_code = p_code and user_id = auth.uid() and removed_round_id is null) then
    return jsonb_build_object('code', p_code);
  end if;
  select * into v_round from dinner_private.rounds where room_code = p_code and is_current;
  if exists (
    select 1 from dinner_private.players where room_code = p_code and user_id = auth.uid() and removed_round_id = v_round.id
  ) then
    perform dinner_private.fail('410', 'Ведущий удалил вас из раунда. Дождитесь нового раунда');
  end if;
  if v_room.player_count >= 200 then perform dinner_private.fail('409', 'Все 200 мест заняты'); end if;
  if v_round.start_at is not null then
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

create or replace function public.dinner_read(p_code text, p_view text)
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
    v_player := dinner_private.active_player(p_code);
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

create or replace function public.dinner_round(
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
        select v_round.id, player.id from dinner_private.players as player where player.room_code = p_code and player.removed_round_id is null;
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

create or replace function public.dinner_score(p_code text, p_round_id uuid, p_taps integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_round dinner_private.rounds;
  v_player_id uuid;
  v_result dinner_private.results;
  v_finishing boolean;
begin
  v_player_id := (dinner_private.active_player(p_code)).id;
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
  if exists (select 1 from dinner_private.players where id = v_player_id and removed_round_id is not null) then
    perform dinner_private.fail('410', 'Ведущий удалил вас из раунда');
  end if;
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

create function public.dinner_kick(p_code text, p_round_id uuid, p_player_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_room dinner_private.rooms;
  v_round dinner_private.rounds;
begin
  -- Match dinner_round's lock order. A finish and removal cannot both win.
  select * into v_room from dinner_private.rooms where code = p_code for update;
  if not found then perform dinner_private.fail('404', 'Комната не найдена'); end if;
  if auth.uid() is distinct from v_room.host_id or not dinner_private.is_admin() then
    perform dinner_private.fail('403', 'Нужен доступ администратора');
  end if;
  select * into v_round from dinner_private.rounds where room_code = p_code and is_current for update;
  if v_round.id is distinct from p_round_id then perform dinner_private.fail('409', 'Раунд сменился'); end if;
  if v_round.ended then perform dinner_private.fail('409', 'Удалить игрока можно после начала нового раунда'); end if;

  update dinner_private.players set removed_round_id = v_round.id
    where id = p_player_id and room_code = p_code and removed_round_id is null;
  if found then
    update dinner_private.rooms set player_count = player_count - 1 where code = p_code;
    if v_round.start_at is not null then
      delete from dinner_private.results where round_id = v_round.id and player_id = p_player_id;
      update dinner_private.rounds set entrants = entrants - 1, ended = (entrants = 1) where id = v_round.id;
    end if;
    perform dinner_private.ping(p_code);
  end if;
  return public.dinner_read(p_code, 'host');
end
$$;

revoke execute on function public.dinner_kick(text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.dinner_kick(text, uuid, uuid) to authenticated;

commit;
