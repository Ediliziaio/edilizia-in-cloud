-- Come quotaAllocata nel dettaglio commessa. Le quote in euro hanno precedenza.
-- Per le vecchie percentuali assegna i centesimi residui per resto e poi UUID.
create or replace function private.ce_quote_attive(valore numeric, riparto jsonb)
returns table(order_id uuid, importo numeric)
language sql immutable strict security invoker set search_path='' rows 4 as $$
  with quote as (
    select (a->>'order_id')::uuid id, n,
      round((a->>'pct')::numeric * 10000) peso,
      case when a->>'importo' ~ '^-?[0-9]+([.][0-9]+)?$'
           then round(abs((a->>'importo')::numeric)*100) end cent
    from jsonb_array_elements(case when jsonb_typeof(riparto)='array' then riparto else '[]' end)
         with ordinality t(a,n)
    where a->>'order_id' ~* '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
      and a->>'pct' ~ '^[0-9]+([.][0-9]+)?$'
  ), pesi as (
    select *, round(abs(valore)*100)*peso as prodotto,
      bool_and(cent is not null) over () and sum(cent) over () <= round(abs(valore)*100) as esatte
    from quote
  ), parti as (
    select *, div(prodotto,1000000) base,
      row_number() over(order by mod(prodotto,1000000) desc,id,n) posizione,
      round(sum(prodotto) over () / 1000000) - sum(div(prodotto,1000000)) over () resti
    from pesi
  )
  select id, sign(valore) * (case when esatte then cent
         else base + (posizione<=resti)::int end) / 100 from parti
$$;
revoke all on function private.ce_quote_attive(numeric,jsonb) from public,anon;
grant execute on function private.ce_quote_attive(numeric,jsonb) to authenticated, service_role;

-- Tre lettori dello stesso consuntivo. Mantieni filtri, maschere, proprietari e ACL.
do $fix$
declare
  percorso text := current_setting('search_path');
  api regprocedure;
  prima text;
  dopo text;
  inizio int;
  fine int;
  target regclass := 'private.office_order_economics_base'::regclass;
begin
  perform set_config('search_path','',true);
  foreach api in array array[null::regprocedure,
    'private.office_order_economics_projection()'::regprocedure,
    'public.ordine_margine_valuta(uuid,text)'::regprocedure]
  loop
    prima := case when api is null then pg_get_viewdef(target,true) else pg_get_functiondef(api) end;
    if strpos(prima,'private.ce_quote_attive(')>0 then continue; end if;
    inizio := strpos(prima,'SELECT ripartite.order_id,');
    fine := strpos(prima,'GROUP BY ripartite.order_id)');
    if inizio=0 or fine<=inizio or strpos(prima,'cc_1.order_id = o.id AND cc_1.purchase_order_id IS NULL')=0
       or strpos(substr(prima,inizio,fine-inizio),'cc_1.order_external_team_id IS NULL')=0 then
      raise exception 'Definizione consuntivo inattesa %',coalesce(api::text,target::text);
    end if;
    dopo := overlay(prima placing $quote$SELECT ripartite.order_id, sum(ripartite.importo) AS costo_ripartito
        FROM public.company_costs cc_1
        CROSS JOIN LATERAL private.ce_quote_attive(cc_1.amount,cc_1.allocations) ripartite
        JOIN public.orders destinazione ON destinazione.id=ripartite.order_id
          AND destinazione.company_id=cc_1.company_id
        WHERE cc_1.annullato_il IS NULL AND cc_1.purchase_order_id IS NULL
          AND cc_1.order_external_team_id IS NULL AND jsonb_typeof(cc_1.allocations)='array'
          AND cc_1.allocations <> '[]'::jsonb
        $quote$ from inizio for fine-inizio);
    dopo := replace(dopo,'cc_1.order_id = o.id AND cc_1.purchase_order_id IS NULL',
      'cc_1.order_id = o.id AND cc_1.company_id = o.company_id AND cc_1.annullato_il IS NULL AND cc_1.purchase_order_id IS NULL');
    execute case when api is null then 'create or replace view private.office_order_economics_base as '||dopo else dopo end;
  end loop;
  perform set_config('search_path',percorso,true);
end
$fix$;

-- Riconcilia il SAL con gli stessi centesimi conteggiati nel consuntivo.
do $sal$
declare
  api regprocedure := 'private.sal_sub_da_fatturare(uuid)'::regprocedure;
  testo text := pg_get_functiondef(api);
  inizio int := strpos(testo,'SELECT coalesce(sum(CASE WHEN a->>''pct''');
  fine int := strpos(testo,') q'||chr(10)||'    WHERE d.order_external_team_id IS NULL');
begin
  if strpos(testo,'private.ce_quote_attive(')>0 then return; end if;
  if inizio=0 or fine<=inizio or strpos(testo,'d.amount * least(100, q.pct) / 100')=0 then
    raise exception 'Definizione di copertura SAL inattesa';
  end if;
  testo := overlay(testo placing 'SELECT sum(x.importo) quota FROM private.ce_quote_attive(d.amount,r.riparto) x WHERE x.order_id=p_order
    ' from inizio for fine-inizio);
  execute replace(replace(testo,'d.amount * least(100, q.pct) / 100','q.quota'),'q.pct > 0','q.quota IS NOT NULL');
end
$sal$;

-- Espone solo la componente già inclusa nel costo diretto della commessa.
create or replace function public.commessa_sal_sub_incluso(p_ordine uuid)
returns numeric language sql stable security definer set search_path='' as $$
  select private.sal_sub_da_fatturare(o.id)
  from public.orders o
  where o.id=p_ordine and auth.uid() is not null and private.office_visible_order(o.id)
    and public.commercial_document_access(o.company_id,'orders',o.id,'view') is true
    and (private.office_order_rights(o.id)->>'costs')::boolean
    and public.puo_vedere_costi(auth.uid(),o.company_id)
    and public.has_permission_for_company(auth.uid(),'can_view_subappaltatori',o.company_id)
    and public.has_permission_for_company(auth.uid(),'can_view_subappaltatori_amministrazione',o.company_id)
    and not public.e_solo_campo()
$$;
revoke all on function public.commessa_sal_sub_incluso(uuid) from public,anon;
grant execute on function public.commessa_sal_sub_incluso(uuid) to authenticated;

-- L'annullamento del costo riapre la quota impegnata, senza cancellare l'ordine.
-- Aggiorna sia il lettore aggregato sia quello per commessa e le quote fra più ordini.
do $oda$
declare
  api regprocedure := 'public.marginalita_costo_oda(uuid)'::regprocedure;
  firme regprocedure[] := array['public.marginalita_costo_oda()'::regprocedure, 'public.oda_quote_fatturate()'::regprocedure];
  firma regprocedure;
  prima text;
  dopo text;
  suffisso text;
begin
  select prosrc into strict prima from pg_proc where oid = api;
  suffisso := substring(prima from 'private[.]commercial_raw_rpc_([0-9]+)');
  if suffisso is not null then
    if strpos(prima, 'commercial_guard_rpc_' || suffisso) = 0 then raise exception 'Instradamento ODA inatteso'; end if;
    firme := firme || array[('private.commercial_raw_rpc_' || suffisso || '(uuid)')::regprocedure,
                           ('private.commercial_rls_rpc_' || suffisso || '(uuid)')::regprocedure];
  else
    firme := array_append(firme, api);
  end if;
  foreach firma in array firme loop
    select prosrc into strict prima from pg_proc where oid = firma;
    if strpos(prima, '/* CE_oda_attive */') > 0 then continue; end if;
    dopo := prima;
    if firma <> 'public.oda_quote_fatturate()'::regprocedure then
      if strpos(prima,'where c.purchase_order_id is not null')=0 then
        raise exception 'Definizione costo ODA inattesa %', firma;
      end if;
      dopo := replace(dopo,'where c.purchase_order_id is not null',
        'where c.purchase_order_id is not null and c.annullato_il is null');
    end if;
    if firma <> 'public.marginalita_costo_oda()'::regprocedure then
      if strpos(prima,'fr.company_cost_id is not null')=0 then
        raise exception 'Definizione quote ODA inattesa %', firma;
      end if;
      dopo := replace(dopo,'fr.company_cost_id is not null',
        'exists (select 1 from public.company_costs attivo where attivo.id=fr.company_cost_id and attivo.company_id=fr.company_id and attivo.annullato_il is null)');
    end if;
    dopo := '/* CE_oda_attive */ ' || dopo;
    execute replace(pg_get_functiondef(firma), prima, dopo);
    if (select prosrc from pg_proc where oid = firma) is distinct from dopo then
      raise exception 'Funzione ODA non aggiornata %', firma;
    end if;
  end loop;
end
$oda$;
