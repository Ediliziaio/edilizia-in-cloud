begin;
drop policy if exists task_view_recipient on public.task_saved_views;
alter table public.task_saved_views drop column if exists shared_profile, drop column if exists shared_office;
commit;
