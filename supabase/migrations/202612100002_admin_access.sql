begin;

create function public.dinner_admin_access()
returns boolean language sql stable security definer set search_path = '' as $$
  select dinner_private.is_admin();
$$;

revoke execute on function public.dinner_admin_access() from public, anon, authenticated;
grant execute on function public.dinner_admin_access() to authenticated;

commit;
