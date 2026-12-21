begin;
alter table public.task_saved_views
 add column shared_profile uuid,
 add column shared_office uuid,
 add constraint task_view_one_audience check (num_nonnulls(shared_profile,shared_office,case when is_shared then true end)<=1);

-- Personal and company-wide policies remain unchanged. A targeted view stays private
-- for old clients until this migration is present.
create policy task_view_recipient on public.task_saved_views for select to authenticated using (
 not is_shared and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.company_id=task_saved_views.company_id)
 and (shared_profile=(select auth.uid()) or exists(
 select 1 from public.ufficio_membri m join public.company_uffici u on u.id=m.ufficio_id and u.company_id=m.company_id
 where m.company_id=task_saved_views.company_id and m.ufficio_id=task_saved_views.shared_office and m.profile_id=(select auth.uid()) and u.attivo
 )));
commit;
