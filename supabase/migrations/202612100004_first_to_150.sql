begin;

create function dinner_private.finish_on_first()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.target := 150;
  else
    if old.start_at is null then
      new.target := 150;
    end if;
    if new.finished > old.finished then
      new.ended := true;
    end if;
  end if;
  return new;
end
$$;

create trigger dinner_first_to_150
before insert or update of target, start_at, finished on dinner_private.rounds
for each row execute function dinner_private.finish_on_first();

update dinner_private.rounds set target = 150 where start_at is null and target <> 150;

commit;
