begin;

create or replace function dinner_private.is_admin()
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1
    from auth.users as account
    where account.id = auth.uid()
      and not coalesce(account.is_anonymous, false)
      and account.email_confirmed_at is not null
      and nullif(btrim(account.email), '') is not null
  );
$$;

commit;
