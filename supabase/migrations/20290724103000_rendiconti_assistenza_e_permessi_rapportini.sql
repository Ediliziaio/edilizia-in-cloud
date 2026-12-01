-- Rendiconto autonomo: una bozza per assistenza. Non crea movimenti contabili.
create table if not exists public.rendiconti_assistenza (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  ticket_id uuid not null unique references public.tickets(id) on delete cascade,
  data date not null default current_date,
  note text not null default '',
  righe jsonb not null default '[]'::jsonb check (jsonb_typeof(righe) = 'array' and jsonb_array_length(righe) <= 200),
  versione integer not null default 1 check (versione > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.rendiconti_assistenza enable row level security;
revoke all on public.rendiconti_assistenza from anon;
grant select, insert, update on public.rendiconti_assistenza to authenticated;

drop policy if exists rendiconti_assistenza_lettura on public.rendiconti_assistenza;
create policy rendiconti_assistenza_lettura on public.rendiconti_assistenza for select to authenticated
using (
  company_id = (select public.get_my_company_id())
  and (select public.has_permission(auth.uid(), 'can_view_tickets'))
  and (select public.has_permission(auth.uid(), 'can_view_costs'))
  and exists (select 1 from public.tickets t where t.id = rendiconti_assistenza.ticket_id and t.company_id = rendiconti_assistenza.company_id)
);
drop policy if exists rendiconti_assistenza_creazione on public.rendiconti_assistenza;
create policy rendiconti_assistenza_creazione on public.rendiconti_assistenza for insert to authenticated
with check (
  company_id = (select public.get_my_company_id())
  and (select public.has_permission(auth.uid(), 'can_edit_tickets'))
  and (select public.has_permission(auth.uid(), 'can_view_costs'))
  and not public.utente_sola_lettura(company_id)
  and exists (select 1 from public.tickets t where t.id = rendiconti_assistenza.ticket_id and t.company_id = rendiconti_assistenza.company_id and t.order_id is null)
);
drop policy if exists rendiconti_assistenza_modifica on public.rendiconti_assistenza;
create policy rendiconti_assistenza_modifica on public.rendiconti_assistenza for update to authenticated
using (
  company_id = (select public.get_my_company_id())
  and (select public.has_permission(auth.uid(), 'can_edit_tickets'))
  and (select public.has_permission(auth.uid(), 'can_view_costs'))
  and not public.utente_sola_lettura(company_id)
  and exists (select 1 from public.tickets t where t.id = rendiconti_assistenza.ticket_id and t.company_id = rendiconti_assistenza.company_id)
)
with check (
  company_id = (select public.get_my_company_id())
  and (select public.has_permission(auth.uid(), 'can_edit_tickets'))
  and (select public.has_permission(auth.uid(), 'can_view_costs'))
  and not public.utente_sola_lettura(company_id)
  and exists (select 1 from public.tickets t where t.id = rendiconti_assistenza.ticket_id and t.company_id = rendiconti_assistenza.company_id)
);

drop policy if exists rendiconti_assistenza_blocco on public.rendiconti_assistenza;
create policy rendiconti_assistenza_blocco on public.rendiconti_assistenza as restrictive for all to authenticated
using (not (select public.utente_bloccato()))
with check (not (select public.utente_bloccato()));
