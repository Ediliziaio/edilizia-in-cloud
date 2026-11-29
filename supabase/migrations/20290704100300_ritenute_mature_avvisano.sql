-- Quando la ritenuta si può farsi restituire, qualcuno lo deve sapere
-- ──────────────────────────────────────────────────────────────────
-- 29/11/2026. Il registro delle ritenute sa già quali sono mature: il filtro «scadenza raggiunta»
-- c'è, e il riquadro «Da svincolare» le conta. Ma bisogna andare a guardarlo. Una ritenuta è una
-- data a due anni di distanza: nessuno apre quella pagina il giorno giusto, e i soldi restano dal
-- committente finché non li chiede qualcuno.
--
-- Da oggi, il giorno in cui una ritenuta arriva alla sua data di svincolo, gli amministratori
-- dell'azienda ricevono la notifica nella campanella, con l'importo, la controparte e il link al
-- registro. Una volta sola per ritenuta: la riga si segna `avvisata_il`, e l'idempotenza sta nel
-- database, non nel codice che chiama.
--
-- Il lavoro è una funzione SQL chiamata da pg_cron **direttamente**, senza pg_net: non c'è nessuna
-- edge function da svegliare, quindi non entra nella coda che tutti gli altri cron si dividono.
-- Idempotente.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

alter table public.ritenute_garanzia
  add column if not exists avvisata_il timestamptz;

comment on column public.ritenute_garanzia.avvisata_il is
  'Quando è partito l''avviso «si può chiedere indietro». Una volta sola per ritenuta. 29/11/2026.';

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
     where r.stato = 'trattenuta'
       and r.avvisata_il is null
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
    update public.ritenute_garanzia r
       set avvisata_il = now()
      from mature m where m.id = r.id
    returning 1
  )
  select (select count(*) from segnate), (select count(*) from inviate) into v_avvisate, v_notifiche;

  return jsonb_build_object('ritenute', v_avvisate, 'notifiche', v_notifiche);
end;
$$;

revoke all on function public.ritenute_mature_avvisa(integer) from public, anon, authenticated;
grant execute on function public.ritenute_mature_avvisa(integer) to service_role;

comment on function public.ritenute_mature_avvisa(integer) is
  'Avvisa gli amministratori delle ritenute arrivate alla data di svincolo. Una volta per ritenuta (avvisata_il). Chiamata da pg_cron, senza pg_net. 29/11/2026.';

-- Ogni mattina alle 7:10 (ora di Roma d'inverno): un lavoro breve, tutto dentro il database.
select cron.unschedule(jobid) from cron.job where jobname = 'ritenute-mature-avviso';
select cron.schedule('ritenute-mature-avviso', '10 6 * * *', $cron$select public.ritenute_mature_avvisa();$cron$);
