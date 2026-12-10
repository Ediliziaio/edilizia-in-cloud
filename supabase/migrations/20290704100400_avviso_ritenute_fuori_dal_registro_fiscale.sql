-- L'avviso delle ritenute non è un fatto fiscale: si segna fuori dal registro
-- ──────────────────────────────────────────────────────────────────────────
-- 29/11/2026, subito dopo `20290704100300`. Lì avevo segnato l'avviso con una colonna
-- `avvisata_il` sul registro stesso, e il collaudo l'ha bocciata: ogni scrittura su
-- `ritenute_garanzia` passa dal guardiano fiscale (`private.fiscalita_guard` →
-- `fiscalita_verifica_scrittura`), che pretende un amministratore in carne e ossa. Un lavoro
-- notturno non ha nessun utente: l'avviso sarebbe partito e il segno non si sarebbe potuto
-- scrivere, quindi il giorno dopo sarebbe ripartito uguale.
--
-- Ed è giusto così: che un promemoria sia partito non è un fatto fiscale e non deve stare in un
-- registro fiscale. Va in una tabella di servizio, `ritenute_garanzia_avvisi`, una riga per
-- ritenuta avvisata. La colonna di prima sparisce: nessuno l'ha mai scritta.
-- Idempotente.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

alter table public.ritenute_garanzia drop column if exists avvisata_il;

create table if not exists public.ritenute_garanzia_avvisi (
  ritenuta_id uuid primary key references public.ritenute_garanzia(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  avvisata_il timestamptz not null default now()
);

comment on table public.ritenute_garanzia_avvisi is
  'Quali ritenute hanno già avvisato che sono mature. Tabella di servizio: un promemoria non è una scrittura fiscale. 29/11/2026.';

alter table public.ritenute_garanzia_avvisi enable row level security;

-- Si legge solo dalla propria azienda; a scrivere è il lavoro notturno (service_role).
drop policy if exists ritenute_avvisi_lettura on public.ritenute_garanzia_avvisi;
create policy ritenute_avvisi_lettura on public.ritenute_garanzia_avvisi
  for select to authenticated
  using (company_id = public.get_effective_company_id());

revoke all on table public.ritenute_garanzia_avvisi from public, anon;
grant select on table public.ritenute_garanzia_avvisi to authenticated;

create or replace function public.ritenute_mature_avvisa(p_limite integer default 200)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_avvisate integer := 0;
  v_notifiche integer := 0;
begin
  with mature as (
    select r.id, r.company_id, r.direzione, r.controparte, r.importo, r.data_svincolo_prevista
      from public.ritenute_garanzia r
      left join public.ritenute_garanzia_avvisi a on a.ritenuta_id = r.id
     where r.stato = 'trattenuta'
       and a.ritenuta_id is null
       and r.data_svincolo_prevista is not null
       and r.data_svincolo_prevista <= current_date
       and coalesce(r.fideiussione, false) = false
     order by r.data_svincolo_prevista
     limit greatest(1, least(coalesce(p_limite, 200), 500))
  ),
  -- Gli amministratori dell'azienda: quelli di casa e quelli che ci accedono da fuori.
  destinatari as (
    select m.id as ritenuta_id, m.company_id, m.direzione, m.controparte, m.importo,
           m.data_svincolo_prevista, u.user_id
      from mature m
      join lateral (
        select p.id as user_id
          from public.profiles p
          join public.user_roles r on r.user_id = p.id and r.role = 'company_admin'::public.app_role
         where p.company_id = m.company_id and not coalesce(p.is_blocked, false)
        union
        select a.user_id
          from public.multi_company_access a
          join public.profiles p2 on p2.id = a.user_id and not coalesce(p2.is_blocked, false)
         where a.company_id = m.company_id and a.access_role = 'company_admin'
           and a.status = 'active' and (a.expires_at is null or a.expires_at > now())
      ) u on true
  ),
  inviate as (
    insert into public.notifications (company_id, user_id, type, title, body, entity_type, entity_id, action_url)
    select d.company_id, d.user_id, 'ritenuta_garanzia_matura',
           case when d.direzione = 'attiva'
                then 'Ritenuta da farsi restituire: ' || to_char(d.importo, 'FM999G999G990D00') || ' €'
                else 'Ritenuta da restituire: ' || to_char(d.importo, 'FM999G999G990D00') || ' €' end,
           case when d.direzione = 'attiva'
                then d.controparte || ' trattiene questa somma dal ' || to_char(d.data_svincolo_prevista, 'DD/MM/YYYY') || ': si può chiedere indietro.'
                else 'Da svincolare a ' || d.controparte || ', previsto il ' || to_char(d.data_svincolo_prevista, 'DD/MM/YYYY') || '.' end,
           'ritenuta_garanzia', d.ritenuta_id,
           '/azienda/documenti?tab=fiscalita&sezione=ritenute'
      from destinatari d
    returning 1
  ),
  segnate as (
    insert into public.ritenute_garanzia_avvisi (ritenuta_id, company_id)
    select m.id, m.company_id from mature m
    on conflict (ritenuta_id) do nothing
    returning 1
  )
  select (select count(*) from segnate), (select count(*) from inviate) into v_avvisate, v_notifiche;

  return jsonb_build_object('ritenute', v_avvisate, 'notifiche', v_notifiche);
end;
$$;

revoke all on function public.ritenute_mature_avvisa(integer) from public, anon, authenticated;
grant execute on function public.ritenute_mature_avvisa(integer) to service_role;
