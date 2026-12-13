-- L'elenco usa i crediti solo per le commesse a misura. Calcolarli anche per
-- ogni commessa a corpo/cliente attivava la proiezione fiscale senza usarla.
-- Si preservano dispatcher, RLS e autorizzazioni delle implementazioni registrate.
set local lock_timeout='5s';
set local statement_timeout='60s';
do $patch$
declare definizione text; ramo record;
 sorgente text := $s$private.fattura_crediti_per_commessa_scope(p_company_id,coalesce(p_ids,'{}'::uuid[]),null)$s$;
 gia_filtrata text := $s$private.fattura_crediti_per_commessa_scope(p_company_id,array(select necessario.id from public.orders necessario where necessario.company_id=p_company_id and necessario.id=any(p_ids) and necessario.deleted_at is null and necessario.order_type='appaltatore_lavoro' and necessario.valorizzazione='a_misura' and importi),null)$s$;
 destinazione text := $s$private.fattura_crediti_per_commessa_scope(p_company_id,coalesce((
   select array_agg(o.id) from public.orders o where o.company_id=p_company_id
    and o.deleted_at is null and o.id=any(p_ids) and importi
    and o.order_type='appaltatore_lavoro' and o.valorizzazione='a_misura'
  ),'{}'::uuid[]),null)$s$;
begin
 definizione:=pg_get_functiondef('private.fattura_crediti_per_commessa_scope(uuid,uuid[],uuid)'::regprocedure);
 if position(E'begin\n' in definizione)=0 then raise exception 'Proiezione crediti diversa dal previsto';end if;
 -- Una selezione vuota non deve attivare neppure la verifica delle quote.
 if position('cardinality(p_ordini)=0' in replace(definizione,' ',''))=0 then
  execute replace(definizione,E'begin\n',E'begin\n  if p_ordini is not null and cardinality(p_ordini)=0 then return;end if;\n');
 end if;
 for ramo in select * from private.fattura_rpc_implementazioni('public.commesse_importi_finanziari(uuid,uuid[])'::regprocedure) loop
  definizione:=pg_get_functiondef(ramo.funzione);
  if position(sorgente in definizione)>0 then execute replace(definizione,sorgente,destinazione);
  elsif position(gia_filtrata in definizione)=0 and position(destinazione in definizione)=0 then
   raise exception 'Lettura importi diversa dal previsto: %',ramo.funzione;
  end if;
 end loop;
end $patch$;
notify pgrst,'reload schema';
