begin;
set local lock_timeout='3s';
-- I carichi nuovi e le matricole usano lo stesso costo netto della riga.
-- Nessun movimento precedente viene ricalcolato.
do $costo$
declare p record;d record;target text; attuale text;
 vecchio text := 'item.unit_price*(1-item.discount_percent/100)';
 nuovo text := '(item.line_total/nullif(item.quantity,0))';
begin
 foreach target in array array['private.commercial_raw_rpc_86453(uuid,uuid,jsonb,text,uuid)','private.commercial_rls_rpc_86453(uuid,uuid,jsonb,text,uuid)']loop
  select * into p from pg_proc where oid=to_regprocedure(target);
  if p.oid is null then raise exception 'Writer ricezione assente: %',target;end if;
  attuale:=replace(p.prosrc,nuovo,vecchio);
  if md5(attuale)<>'cbef363e1fdb4a76c13dbc146dc27b8b' then raise exception 'Writer ricezione diverso dalla versione verificata: %',target using errcode='55000';end if;
  if p.prosrc=attuale then execute replace(pg_get_functiondef(p.oid),vecchio,nuovo);end if;
  select * into d from pg_proc where oid=p.oid;
  if d.prosrc<>replace(attuale,vecchio,nuovo) or row(p.proowner,p.proacl,p.proconfig,p.prosecdef,p.proargtypes,p.prorettype)
   is distinct from row(d.proowner,d.proacl,d.proconfig,d.prosecdef,d.proargtypes,d.prorettype)then raise exception 'Contratto writer ricezione alterato';end if;
 end loop;
end $costo$;

commit;
