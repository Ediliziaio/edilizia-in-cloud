do $controllo$
declare api regprocedure:='public.bank_proposte_movimento(uuid,uuid,text)'::regprocedure;
begin
 if (select count(*) from pg_proc where oid in (
    ('private.commercial_raw_rpc_'||api::oid||'(uuid,uuid,text)')::regprocedure,
    ('private.commercial_rls_rpc_'||api::oid||'(uuid,uuid,text)')::regprocedure)
    and encode(sha256(convert_to(regexp_replace(prosrc,'[ \t]+$','','gn'),'UTF8')),'hex')
    ='75f0e099fabeab53aa1e5e5cc8cd3943f0f1eb83cbf74d0108496ee84d89877c')<>2 then
  raise exception 'Variante storica differente';
 end if;
end $controllo$;
