-- Manifest only. Private objects remain scoped by existing company storage policies.
alter table public.email_campaigns
  add column if not exists attachment_manifest jsonb not null default '[]'::jsonb
  check (jsonb_typeof(attachment_manifest)='array' and jsonb_array_length(attachment_manifest)<=10);

create or replace function public.email_copy_resend_files()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.reinvio_di is not null then
    select c.attachment_manifest into strict new.attachment_manifest
      from public.email_campaigns c
      where c.id=new.reinvio_di and c.company_id=new.company_id;
  end if;
  return new;
end;
$$;
drop trigger if exists email_copy_resend_files on public.email_campaigns;
create trigger email_copy_resend_files before insert on public.email_campaigns
for each row when (new.reinvio_di is not null) execute function public.email_copy_resend_files();
