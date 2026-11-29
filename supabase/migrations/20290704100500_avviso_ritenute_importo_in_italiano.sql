-- L'importo dell'avviso si scrive come lo scriviamo noi: 166,10 €
-- ───────────────────────────────────────────────────────────────
-- 29/11/2026. Il collaudo dell'avviso ha stampato «Ritenuta da farsi restituire: 166.10 €»:
-- `to_char` usa i separatori della lingua del database, che è inglese. In italiano le migliaia si
-- separano col punto e i decimali con la virgola, e un importo scritto all'inglese in una notifica
-- si legge male proprio quando conta.
--
-- Qui l'importo passa da `private.euro_italiano`, che fa lo scambio una volta per tutte, così le
-- altre notifiche che verranno non dovranno ricordarselo.
-- Idempotente.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

create or replace function private.euro_italiano(p_importo numeric)
returns text
language sql
immutable
as $$
  -- 1234.5 → «1.234,50»: si scambiano i separatori di to_char (inglese) con quelli italiani.
  select translate(to_char(coalesce(p_importo, 0), 'FM999G999G999G990D00'), ',.', '.,');
$$;
revoke all on function private.euro_italiano(numeric) from public, anon;
grant execute on function private.euro_italiano(numeric) to authenticated, service_role;

comment on function private.euro_italiano(numeric) is
  'Un importo come lo scrive un italiano: 1.234,50. Per i testi che il database compone (notifiche, note). 29/11/2026.';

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
                then 'Ritenuta da farsi restituire: ' || private.euro_italiano(d.importo) || ' €'
                else 'Ritenuta da restituire: ' || private.euro_italiano(d.importo) || ' €' end,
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

-- Collaudo: i separatori sono quelli italiani.
do $collaudo$
begin
  if private.euro_italiano(1234.5) <> '1.234,50' then
    raise exception 'euro_italiano sbaglia i separatori: %', private.euro_italiano(1234.5);
  end if;
  if private.euro_italiano(166.1) <> '166,10' then
    raise exception 'euro_italiano sbaglia i decimali: %', private.euro_italiano(166.1);
  end if;
end
$collaudo$;
