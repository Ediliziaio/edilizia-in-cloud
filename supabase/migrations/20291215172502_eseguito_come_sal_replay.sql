-- Stessa granularità del SAL a misura: quantità cumulata per lavoro e voce,
-- prezzo esatto dopo il ribasso, arrotondamento prima del totale.
do $fix$
declare
  entry_oid oid := 'public.commessa_generale_riepilogo(uuid)'::regprocedure;
  fn record;
  n integer := 0;
  old_sql constant text := 'sum(q.valore) from (
              select sum(gm.quantita) * ep.prezzo';
  new_sql constant text := 'sum(round(q.valore, 2)) from (
              select sum(gm.quantita) * ep.prezzo';
begin
  for fn in select oid, proname, prosrc, prosecdef from pg_proc
    where pronamespace='private'::regnamespace
      and proname in ('commercial_raw_rpc_'||entry_oid, 'commercial_rls_rpc_'||entry_oid)
      and proargtypes='2950'::oidvector
  loop
    if strpos(fn.prosrc,new_sql)>0 and strpos(fn.prosrc,old_sql)=0 then
      n:=n+1;
      continue;
    end if;
    if array_length(string_to_array(fn.prosrc,old_sql),1) <> 2
      or fn.prosecdef <> (fn.proname='commercial_raw_rpc_'||entry_oid)
    then raise exception 'Definizione riepilogo inattesa %', fn.proname; end if;
    execute replace(pg_get_functiondef(fn.oid),old_sql,new_sql);
    if not exists(select from pg_proc where oid=fn.oid and prosrc=replace(fn.prosrc,old_sql,new_sql))
    then raise exception 'Correzione non applicata'; end if;
    if not fn.prosecdef then
      update private.commessa_importi_lettori_verificati
      set body_md5=md5(replace(fn.prosrc,old_sql,new_sql)), verificato_il=current_date
      where funzione='private.'||fn.proname and body_md5=md5(fn.prosrc);
      if not found then raise exception 'Lettore non verificato'; end if;
    end if;
    n:=n+1;
  end loop;
  if n<>2 then raise exception 'Mancano implementazioni riepilogo'; end if;
end $fix$;
