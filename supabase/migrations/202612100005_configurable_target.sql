begin;

-- dinner_round validates and stores the host's target. This trigger runs only
-- when a finish is recorded, so it never overwrites the configured target.
create or replace function dinner_private.finish_on_first()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.finished > old.finished then
    new.ended := true;
  end if;
  return new;
end
$$;

drop trigger if exists dinner_first_to_150 on dinner_private.rounds;

create trigger dinner_first_to_150
before update of finished on dinner_private.rounds
for each row execute function dinner_private.finish_on_first();

commit;
