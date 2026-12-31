-- Solo test transazionale. Riproduce la variante senza cinque commenti
-- a partire dal sorgente appena ricostruito dalle migrazioni locali.
do $variante$
declare
 api regprocedure:='public.bank_proposte_movimento(uuid,uuid,text)'::regprocedure;
 target regprocedure;
 tipo text;
 ddl text;
begin
 foreach tipo in array array['raw','rls'] loop
  target:=('private.commercial_'||tipo||'_rpc_'||api::oid||'(uuid,uuid,text)')::regprocedure;
  select string_agg(riga,E'\n' order by posizione) into ddl
  from unnest(string_to_array(pg_get_functiondef(target),E'\n')) with ordinality as righe(riga,posizione)
  where ltrim(riga) !~ '^-- (Lotto D:|Full document identifiers|Rate uguali|in blocco le scarterebbe|hanno una data)';
  execute ddl;
 end loop;
end $variante$;
