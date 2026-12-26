-- PROPOSTA, NON APPLICATA. Una dashboard creata si può dare a singole persone.
--
-- Oggi `dashboard_user_access` e `set_dashboard_user_access` esistono, ma nessuna lettura guarda quella tabella:
-- la persona aggiunta non vede la dashboard. Qui la vedono la regola di lettura, l'elenco e l'apertura.
-- Solo lettura: `can_edit` resta a chi l'ha creata e agli amministratori. Ogni dato segue il permesso di chi guarda, come adesso.
-- Dopo: nell'app `ChiLaVede` (components/dashboard/Modifica.tsx) prende la voce «Persone scelte».
-- Da rivedere nello stesso momento: chi può dare l'accesso (`dua_write_owner` non controlla che la persona sia dell'azienda).

create or replace function private.dashboard_condivisa_con_me(p_dashboard_id uuid, p_company_id uuid)
returns boolean language sql stable security definer set search_path to '' as $$
  select exists (
    select 1 from public.dashboard_user_access a
     where a.dashboard_id = p_dashboard_id and a.company_id = p_company_id and a.user_id = (select auth.uid()));
$$;
revoke all on function private.dashboard_condivisa_con_me(uuid, uuid) from public, anon;
grant execute on function private.dashboard_condivisa_con_me(uuid, uuid) to authenticated, service_role;

-- La funzione legge solo gli accessi, non la dashboard: una riga appena creata non viene rifiutata.
alter policy dashboards_read on public.dashboards using (
  company_id = (select public.get_my_company_id())
  and (
    scope = 'company'
    or (scope = 'personal' and owner_id = (select auth.uid()))
    or (scope like 'role:%' and public.has_role((select auth.uid()), substring(scope from 6)::public.app_role))
    or private.dashboard_condivisa_con_me(id, company_id)
  )
);

-- Le due funzioni cambiano in un punto solo: si parte dal testo che c'è, e se non è quello atteso ci si ferma.
do $m$
declare v_prima text; v_dopo text;
begin
  v_prima := pg_get_functiondef('public.list_dashboards()'::regprocedure);
  v_dopo := replace(v_prima, 'd.scope = ''company''' || E'\n', 'd.scope = ''company''' || E'\n        OR private.dashboard_condivisa_con_me(d.id, d.company_id)\n');
  if v_dopo = v_prima then raise exception 'list_dashboards è cambiata: rivedere la proposta'; end if;
  execute v_dopo;

  v_prima := pg_get_functiondef('public.get_dashboard(uuid)'::regprocedure);
  v_dopo := replace(v_prima, 'v_dashboard.scope = ''company''' || E'\n', 'v_dashboard.scope = ''company''' || E'\n    OR private.dashboard_condivisa_con_me(v_dashboard.id, v_dashboard.company_id)\n');
  if v_dopo = v_prima then raise exception 'get_dashboard è cambiata: rivedere la proposta'; end if;
  execute v_dopo;
end $m$;
