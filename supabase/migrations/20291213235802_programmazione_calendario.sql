-- Riepilogo del Calendario lavori. La firma storica resta disponibile, con
-- lo stesso controllo lato server del nuovo selettore personale / squadra.
set local lock_timeout='3s';
set local statement_timeout='60s';

-- La verifica non restituisce righe e non concede accesso diretto alle tabelle.
create or replace function private.programmazione_calendario_autorizza(azienda uuid)
returns void language plpgsql stable security definer set search_path='' as $$
begin
  perform private.programmazione_incarichi_autorizza(azienda,false);
  if public.has_permission_for_company(auth.uid(),'can_view_calendar',azienda) is not true then
    raise insufficient_privilege;
  end if;
end $$;

-- Un'unica lettura. Nel ramo ristretto conserva ruolo e policy RLS del chiamante.
create or replace function private.programmazione_calendario(p_company_id uuid,p_dal date,p_al date,p_personale boolean)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  attore uuid := auth.uid();
  squadra boolean;
begin
  perform private.programmazione_calendario_autorizza(p_company_id);
  if p_dal is null or p_al is null or p_al<p_dal or p_al-p_dal>62 then
    raise exception 'Periodo non valido' using errcode='22023';
  end if;
  squadra := p_personale is false and public.has_permission_for_company(attore,'can_view_all_team_calendar',p_company_id) is true;
  return coalesce((
    with visibili as materialized (
      select i.*,g.giorno,g.stato,g.completa,g.modificata_dopo
      from public.programmazione_giornate g
      join public.programmazione_interventi i on i.giornata_id=g.id and i.company_id=g.company_id
      where g.company_id=p_company_id and g.giorno between p_dal and p_al
        and (
          (i.order_id is null and i.tipo<>'commessa' and squadra)
          or exists (
            select from public.orders o where o.id=i.order_id and o.company_id=p_company_id
              and o.deleted_at is null and public.can_see_order(o.id,o.assigned_to,o.destination_warehouse_id)
              and public.commercial_ancestor_access(p_company_id,to_jsonb(o),'view')
              and (squadra or attore in (o.assigned_to,o.capomastro_user_id)
                or exists(select from public.order_campo_assignments a where a.company_id=p_company_id and a.order_id=o.id and a.user_id=attore))
          )
        )
        and (i.fonte_id is null or
          (i.tipo='sopralluogo' and public.has_permission_for_company(attore,'can_view_sopralluoghi',p_company_id)
           and exists(select from public.surveys s where s.id=i.fonte_id and s.company_id=p_company_id
             and s.deleted_at is null and s.order_id is not distinct from i.order_id
             and public.commercial_ancestor_access(p_company_id,to_jsonb(s),'view')
             and public.check_staff_visibility(attore,s.technician_id)))
          or (i.tipo='manutenzione' and public.has_permission_for_company(attore,'can_view_tickets',p_company_id)
           and exists(select from public.tickets t where t.id=i.fonte_id and t.company_id=p_company_id
             and t.order_id is not distinct from i.order_id and public.commercial_ancestor_access(p_company_id,to_jsonb(t),'view')
             and public.check_staff_visibility(attore,t.assigned_to)))
        )
    ), addetti as materialized (
      select p.intervento_id,h.id,concat_ws(' ',h.nome,h.cognome) nome,p.posizione
      from visibili i join public.programmazione_persone p on p.intervento_id=i.id and p.company_id=p_company_id
      join public.hr_profili h on h.id=p.hr_profilo_id and h.company_id=p_company_id
      where public.commercial_ancestor_access(p_company_id,to_jsonb(h),'view')
    ), giorni as (
      select i.giorno,i.stato,i.modificata_dopo,i.completa,
        (select count(distinct a.id) from addetti a join visibili v on v.id=a.intervento_id where v.giorno=i.giorno) as "numeroPersone",
        jsonb_agg(jsonb_build_object(
          'id',i.id,'tipo',i.tipo,'orderId',i.order_id,'titolo',i.titolo,'indirizzo',i.indirizzo,
          'inizio',to_char(i.inizio,'HH24:MI'),'fine',to_char(i.fine,'HH24:MI'),'momento',i.momento,
          'capo',(select concat_ws(' ',h.nome,h.cognome) from public.hr_profili h
            where h.id=i.capo_hr_profilo_id and h.company_id=p_company_id and public.commercial_ancestor_access(p_company_id,to_jsonb(h),'view')),
          'persone',coalesce((select jsonb_agg(a.nome order by a.posizione,a.id) from addetti a where a.intervento_id=i.id),'[]'::jsonb),
          'esterni',coalesce((select jsonb_agg(t.name order by t.name) from public.programmazione_esterni x
            join public.external_teams t on t.id=x.external_team_id and t.company_id=p_company_id
            where x.intervento_id=i.id and x.company_id=p_company_id and public.commercial_ancestor_access(p_company_id,to_jsonb(t),'view')),'[]'::jsonb),
          'mezzi',coalesce((select jsonb_agg(m.nome order by m.nome) from public.programmazione_mezzi pm
            join public.mezzi m on m.id=pm.mezzo_id and m.company_id=p_company_id
            where pm.intervento_id=i.id and pm.company_id=p_company_id and public.commercial_ancestor_access(p_company_id,to_jsonb(m),'view')),'[]'::jsonb)
        ) order by case i.momento when 'prima' then 0 when 'dopo' then 3 else case when i.inizio is null then 2 else 1 end end,i.inizio,i.posizione,i.id) interventi
      from visibili i group by i.giorno,i.stato,i.modificata_dopo,i.completa
    )
    select jsonb_agg(to_jsonb(g) order by g.giorno) from giorni g
  ),'[]'::jsonb);
end $$;


-- Il ramo con accesso alle tabelle RPC-only verifica sempre il perimetro,
-- anche se chiamato senza passare dal selettore pubblico.
create or replace function private.programmazione_calendario_ufficio(p_company_id uuid,p_dal date,p_al date,p_personale boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform private.commercial_rpc_assert_legacy(p_company_id,array[p_company_id]);
  return private.programmazione_calendario(p_company_id,p_dal,p_al,p_personale);
end $$;

create or replace function public.programmazione_calendario(p_company_id uuid,p_dal date,p_al date,p_personale boolean)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
  if private.commercial_rpc_restricted(p_company_id,array[p_company_id]) then
    if current_user <> 'authenticated' or current_setting('role',true) is distinct from 'authenticated' or auth.uid() is null then
      raise insufficient_privilege;
    end if;
    return private.programmazione_calendario(p_company_id,p_dal,p_al,p_personale);
  end if;
  return private.programmazione_calendario_ufficio(p_company_id,p_dal,p_al,p_personale);
end $$;

-- Non sostituire il dispatcher commerciale installato. Aggiornare le due
-- implementazioni dietro di esso, lasciando invariati i privilegi dei corpi.
do $integra$
declare
  firma text := 'public.programmazione_riepilogo(uuid,date,date)';
  originale regprocedure := to_regprocedure(firma);
  nativa regprocedure;
  nome text;
  ristretto text;
begin
  if originale is null then raise exception 'Riepilogo di base mancante'; end if;
  if position('private.commercial_rpc_restricted' in pg_get_functiondef(originale))>0 then
    nativa := private.programmazione_sorgente_nativa(firma);
    select proname into nome from pg_proc where oid=nativa;
    ristretto := replace(nome,'commercial_raw_rpc_','commercial_rls_rpc_');
    if nome !~ '^commercial_raw_rpc_[0-9]+$' or to_regprocedure(format('private.%I(uuid,date,date)',ristretto)) is null then
      raise exception 'Ramo commerciale del calendario non riconosciuto';
    end if;
    execute format($ddl$
      create or replace function private.%I(p_company_id uuid,p_dal date,p_al date)
      returns jsonb language sql stable security definer set search_path='' as $body$
        select private.programmazione_calendario_ufficio($1,$2,$3,false)
      $body$
    $ddl$,nome);
    execute format($ddl$
      create or replace function private.%I(p_company_id uuid,p_dal date,p_al date)
      returns jsonb language sql stable security invoker set search_path='' as $body$
        select private.programmazione_calendario($1,$2,$3,false)
      $body$
    $ddl$,ristretto);
  else
    if position('commercial_' in pg_get_functiondef(originale))>0 then raise exception 'Riepilogo commerciale non riconosciuto'; end if;
    create or replace function public.programmazione_riepilogo(p_company_id uuid,p_dal date,p_al date)
    returns jsonb language sql stable security invoker set search_path='' as $body$
      select public.programmazione_calendario(p_company_id,p_dal,p_al,false)
    $body$;
  end if;
end $integra$;
revoke all on function private.programmazione_calendario_autorizza(uuid),private.programmazione_calendario(uuid,date,date,boolean),
  private.programmazione_calendario_ufficio(uuid,date,date,boolean),public.programmazione_calendario(uuid,date,date,boolean),
  public.programmazione_riepilogo(uuid,date,date) from public,anon;
grant execute on function private.programmazione_calendario_autorizza(uuid),private.programmazione_calendario(uuid,date,date,boolean),
  private.programmazione_calendario_ufficio(uuid,date,date,boolean),public.programmazione_calendario(uuid,date,date,boolean),
  public.programmazione_riepilogo(uuid,date,date) to authenticated;
