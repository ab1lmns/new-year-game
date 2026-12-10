-- Запустите после основной миграции и создания пользователя в Authentication.
-- Подставьте email этого пользователя. Пароль сюда вводить не нужно.
do $grant_admin$
declare
  v_email constant text := 'admin@example.invalid';
  v_user_id uuid;
begin
  if v_email = 'admin@example.invalid' then
    raise exception 'Подставьте email администратора в v_email';
  end if;

  select u.id into strict v_user_id
  from auth.users as u
  where lower(u.email) = lower(btrim(v_email))
    and u.email_confirmed_at is not null
    and not coalesce(u.is_anonymous, false);

  insert into dinner_private.admins (user_id)
  values (v_user_id)
  on conflict (user_id) do nothing;
exception
  when no_data_found then
    raise exception 'Подтверждённый аккаунт с этим email не найден в Authentication → Users';
  when too_many_rows then
    raise exception 'Найдено несколько аккаунтов с этим email. Проверьте Authentication → Users';
end
$grant_admin$;
