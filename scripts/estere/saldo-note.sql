-- Pilota locale. Mantiene firma, permessi e controlli della funzione installata.
do $$
declare fn regprocedure; ddl text;
 marker text := '  where f.company_cost_id=c.id and f.company_id=c.company_id';
begin
 if not exists(select from public.companies where id='d3000000-0000-4000-a000-000000000001' and name='Demo Azienda 2 · Locale') then raise exception 'Demo assente'; end if;
 select p.oid::regprocedure into strict fn from pg_proc p
 where p.pronamespace in ('public'::regnamespace,'private'::regnamespace)
 and (p.proname='dettaglio_pagamento_costo' or p.proname ~ '^commercial_raw_rpc_[0-9]+$')
 and p.prosrc like '%rate_segnate_non_registrate%' and p.prosrc like '%n_incerte%';
 ddl:=pg_get_functiondef(fn);
 if position('nota_interamente_attribuita' in ddl)>0 then return; end if;
 if array_length(string_to_array(ddl,marker),1)<>2 then raise exception 'Definizione inattesa'; end if;
 execute replace(ddl,marker,marker||$expr$
    and not (public.e_nota_credito_ricevuta(f.tipo_documento) is true and exists (
      select 1 from public.note_credito_storni s
      join public.fatture_ricevute originale on originale.id=s.fattura_id and originale.company_id=s.company_id
      where s.nota_id=f.id and s.company_id=c.company_id
      group by s.nota_id
      having bool_and(s.company_cost_id is not distinct from c.id and originale.company_cost_id is not distinct from c.id)
         and sum(s.importo)=abs(f.totale_documento) and sum(s.importo)>0
    )) /* nota_interamente_attribuita */
$expr$);
end $$;
