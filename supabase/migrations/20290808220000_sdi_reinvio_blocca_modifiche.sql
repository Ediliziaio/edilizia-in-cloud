begin;
set local lock_timeout='3s';
do $reinvio$
declare p record;d record;s text;normalizzato text;
 vecchio text:='AND OLD.stato NOT IN (''annullata'', ''stornata'');';
 nuovo text:='AND OLD.stato NOT IN (''annullata'', ''stornata'', ''in_invio'');';
begin
 select*into strict p from pg_proc where oid='public.documenti_fiscali_proteggi_emessi()'::regprocedure;
 s:=replace(p.prosrc,nuovo,vecchio);
 normalizzato:=regexp_replace(s,'private[.]commercial_raw_rpc_[0-9]+[(]OLD[)]','public.documento_fattura_mai_uscita(OLD)','g');
 if not p.prosecdef or md5(normalizzato)<>'9f3ae7edfdefdcad77bfefdf791f3fa7'
    or cardinality(string_to_array(s,vecchio))<>2 then
  raise exception 'Guardia reinvio SDI diversa dalla versione verificata'using errcode='55000';end if;
 if s=p.prosrc then execute replace(pg_get_functiondef(p.oid),vecchio,nuovo);end if;
 select*into strict d from pg_proc where oid=p.oid;
 if d.prosrc<>replace(s,vecchio,nuovo)
  or row(p.proowner,p.proacl,p.proconfig,p.prosecdef,p.proargtypes,p.prorettype)
  is distinct from row(d.proowner,d.proacl,d.proconfig,d.prosecdef,d.proargtypes,d.prorettype)then
  raise exception 'Contratto guardia reinvio SDI alterato'using errcode='55000';end if;
end $reinvio$;
commit;
