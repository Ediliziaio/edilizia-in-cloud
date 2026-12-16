create table public.mail_silvio_settings (
 company_id uuid primary key references public.companies(id) on delete cascade,
 enabled boolean not null default false,
 background boolean not null default false,
 check (enabled or not background)
);
alter table public.mail_silvio_settings enable row level security;
revoke all on public.mail_silvio_settings from public, anon, authenticated;
grant select,insert,update on public.mail_silvio_settings to authenticated;
grant select on public.mail_silvio_settings to service_role;
create policy read_mail_settings on public.mail_silvio_settings for select to authenticated
 using (company_id=public.get_user_company_id(auth.uid()) or public.has_role(auth.uid(),'super_admin'));
create policy manage_mail_settings on public.mail_silvio_settings for all to authenticated
 using (public.has_role(auth.uid(),'super_admin') or
 (company_id=public.get_user_company_id(auth.uid()) and public.has_role(auth.uid(),'company_admin')));
