-- Proposta locale: memorizza una preferenza, NON attiva automatismi o movimenti.
-- L'eventuale automazione richiede un motore server con prova di arrivo autorizzata.
create table if not exists public.materiali_preferenze_azienda (
  company_id uuid primary key references public.companies(id) on delete cascade,
  modalita text not null default 'manuale' check (modalita in ('manuale', 'automatica')),
  updated_by uuid not null,
  updated_at timestamptz not null default now()
);
alter table public.materiali_preferenze_azienda enable row level security;
revoke all on public.materiali_preferenze_azienda from public, anon, authenticated;

create or replace function public.materiali_preferenze_leggi(p_company_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_modalita text;
begin
  if auth.uid() is null or coalesce(public.utente_bloccato(), true) or not (
    coalesce(public.has_permission_for_company(auth.uid(), 'can_view_settings_orders', p_company_id), false)
    or coalesce(public.has_permission_for_company(auth.uid(), 'can_edit_settings_orders', p_company_id), false)
  ) then raise exception 'Non hai il permesso di leggere le impostazioni materiali.' using errcode = '42501'; end if;
  select p.modalita into v_modalita from public.materiali_preferenze_azienda p where p.company_id = p_company_id;
  return coalesce(v_modalita, 'manuale');
end $$;

create or replace function public.materiali_preferenze_salva(p_company_id uuid, p_modalita text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or coalesce(public.utente_bloccato(), true) or not coalesce(public.has_permission_for_company(auth.uid(), 'can_edit_settings_orders', p_company_id), false)
  then raise exception 'Non hai il permesso di modificare le impostazioni materiali.' using errcode = '42501'; end if;
  if p_modalita is null or p_modalita not in ('manuale', 'automatica') then
    raise exception 'Modalità non valida.' using errcode = '22023';
  end if;
  insert into public.materiali_preferenze_azienda (company_id, modalita, updated_by, updated_at)
  values (p_company_id, p_modalita, auth.uid(), now())
  on conflict (company_id) do update set modalita = excluded.modalita, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
end $$;
revoke all on function public.materiali_preferenze_leggi(uuid), public.materiali_preferenze_salva(uuid,text) from public, anon;
grant execute on function public.materiali_preferenze_leggi(uuid), public.materiali_preferenze_salva(uuid,text) to authenticated;
