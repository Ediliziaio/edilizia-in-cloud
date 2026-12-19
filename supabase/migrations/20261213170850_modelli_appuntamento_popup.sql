-- Preferenze condivise del popup. Nessun dato del contatto.
create table public.opportunity_appointment_templates (
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null check(length(btrim(name)) between 1 and 70),
  duration_minutes integer not null check(duration_minutes in (15,30,45,60,90,120,180,240)),
  reminder_minutes integer check(reminder_minutes in (10,30,60,120,1440)),
  primary key(company_id, name)
);
alter table public.opportunity_appointment_templates enable row level security;
revoke all on public.opportunity_appointment_templates from anon, public;
grant select,insert,update on public.opportunity_appointment_templates to authenticated;
create policy lettura_modelli on public.opportunity_appointment_templates for select to authenticated
using (public.has_permission_for_company(auth.uid(),'can_view_marketing_opportunities',company_id)
 or public.has_permission_for_company(auth.uid(),'can_edit_settings_customization',company_id));
create policy modifica_modelli on public.opportunity_appointment_templates for all to authenticated
using (public.has_permission_for_company(auth.uid(),'can_edit_settings_customization',company_id))
with check (public.has_permission_for_company(auth.uid(),'can_edit_settings_customization',company_id));
