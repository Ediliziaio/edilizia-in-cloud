-- PostgreSQL esplicita colonne e cast quando salva la vista. Allineare il solo
-- frammento di riparto, conservando i lettori privati, i controlli e gli ACL.
do $allinea$
declare
  percorso text := current_setting('search_path');
  base text;
  iniziale constant text := 'SELECT ripartite.order_id,';
  finale constant text := 'GROUP BY ripartite.order_id)';
  originale constant text := $prima$SELECT ripartite.order_id, sum(ripartite.importo) AS costo_ripartito
        FROM public.company_costs cc_1
        CROSS JOIN LATERAL private.ce_quote_attive(cc_1.amount,cc_1.allocations) ripartite
        JOIN public.orders destinazione ON destinazione.id=ripartite.order_id
          AND destinazione.company_id=cc_1.company_id
        WHERE cc_1.annullato_il IS NULL AND cc_1.purchase_order_id IS NULL
          AND cc_1.order_external_team_id IS NULL AND jsonb_typeof(cc_1.allocations)='array'
          AND cc_1.allocations <> '[]'::jsonb
        $prima$;
  canonico text;
  api regprocedure;
  sorgente text;
  aggiornato text;
begin
  perform set_config('search_path','',true);
  base := pg_get_viewdef('private.office_order_economics_base'::regclass, true);
  if strpos(base,iniziale) = 0 or strpos(base,finale) <= strpos(base,iniziale) then
    raise exception 'Sezione riparti della vista non riconosciuta';
  end if;
  canonico := substr(base, strpos(base,iniziale), strpos(base,finale) - strpos(base,iniziale));
  if strpos(canonico,'private.ce_quote_attive(') = 0
     or strpos(canonico,'destinazione.company_id = cc_1.company_id') = 0
     or strpos(canonico,'cc_1.annullato_il IS NULL') = 0 then
    raise exception 'Vista non allineata ai costi attivi';
  end if;
  foreach api in array array['private.office_order_economics_projection()'::regprocedure,
                              'public.ordine_margine_valuta(uuid,text)'::regprocedure]
  loop
    select prosrc into strict sorgente from pg_proc where oid = api;
    if strpos(sorgente,canonico) > 0 then continue; end if;
    if strpos(sorgente,originale) = 0 then
      raise exception 'Riparto inatteso in %', api;
    end if;
    aggiornato := replace(sorgente,originale,canonico);
    execute replace(pg_get_functiondef(api),sorgente,aggiornato);
    if (select prosrc from pg_proc where oid = api) is distinct from aggiornato then
      raise exception 'Allineamento non riuscito per %',api;
    end if;
  end loop;
  perform set_config('search_path',percorso,true);
end
$allinea$;
