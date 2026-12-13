begin;
set local lock_timeout='3s';
set local statement_timeout='60s';
-- invia-sdi autentica l'utente e verifica tenant e permesso Fatturazione prima
-- di chiamare il claim con il client di servizio. Questo solo writer deve poter
-- raggiungere il claim nativo; i percorsi authenticated/anon non cambiano.
do $claim$
declare
  firma regprocedure:='public.claim_documento_per_invio(uuid)'::regprocedure;
  ingresso record;guardia record;nativo record;dopo record;
  suffissi text[];suffisso text;prima text;patch text;anteprima text;
  guard_originale text;guard_patch text;d text;
begin
  select*into strict ingresso from pg_proc where oid=firma;
  if ingresso.prosecdef then
    if md5(ingresso.prosrc)<>'55a623fb8a44edffbe8f6a313230f8cb' then
      raise exception 'Claim SDI diretto non riconosciuto'using errcode='55000';end if;
    return;
  end if;
  select array_agg(distinct m[1])into suffissi
    from regexp_matches(ingresso.prosrc,'public[.]commercial_guard_rpc_([0-9]+)[(]','g')m;
  if cardinality(suffissi)is distinct from 1 then raise exception 'Delega claim SDI ambigua'using errcode='55000';end if;
  suffisso:=suffissi[1];
  select*into strict guardia from pg_proc where oid=to_regprocedure(format('public.commercial_guard_rpc_%s(uuid)',suffisso));
  select*into strict nativo from pg_proc where oid=to_regprocedure(format('private.commercial_raw_rpc_%s(uuid)',suffisso));
  if not guardia.prosecdef or not nativo.prosecdef or md5(nativo.prosrc)<>'55a623fb8a44edffbe8f6a313230f8cb'
    or ingresso.proowner<>guardia.proowner or guardia.proowner<>nativo.proowner
    or exists(select 1 from aclexplode(coalesce(nativo.proacl,acldefault('f',nativo.proowner)))a
      where a.privilege_type='EXECUTE'and a.grantee<>nativo.proowner)then
    raise exception 'Confine claim SDI inatteso'using errcode='55000';end if;
  patch:=format('IF current_user=''service_role'' AND current_setting(''role'',true)=''service_role'' THEN RETURN QUERY SELECT * FROM public.commercial_guard_rpc_%s($1);RETURN; END IF; ',suffisso);
  prima:=replace(ingresso.prosrc,patch,'');
  if md5(replace(prima,suffisso,'N'))<>'2bfab2de499a14e8a33ad1e5617c2136'then
    raise exception 'Ingresso claim SDI diverso dalla versione verificata'using errcode='55000';end if;
  guard_originale:='PERFORM private.commercial_rpc_assert_legacy(NULL::uuid,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]);';
  guard_patch:='IF coalesce(current_setting(''role'',true),'''')<>''service_role'' THEN '||guard_originale||'END IF;';
  anteprima:=replace(guardia.prosrc,guard_patch,guard_originale);
  if md5(replace(anteprima,suffisso,'N'))<>'470df697a5fa7e39bccb02bd9ba27e9f'then
    raise exception 'Guardia claim SDI diversa dalla versione verificata'using errcode='55000';end if;
  if prima=ingresso.prosrc then
    d:=pg_get_functiondef(firma);
    execute replace(d,'BEGIN  IF','BEGIN  '||patch||'IF');
  end if;
  if anteprima=guardia.prosrc then
    execute replace(pg_get_functiondef(guardia.oid),guard_originale,guard_patch);
  end if;
  for d in select oid::text from pg_proc where oid in(ingresso.oid,guardia.oid)loop
    select*into strict dopo from pg_proc where oid=d::oid;
    if dopo.oid=ingresso.oid then
      if dopo.prosrc<>replace(prima,'BEGIN  IF','BEGIN  '||patch||'IF')then raise exception 'Patch ingresso SDI non applicata';end if;
      select*into strict nativo from pg_proc where oid=ingresso.oid;
      if row(ingresso.proowner,ingresso.proacl,ingresso.proconfig,ingresso.prosecdef,ingresso.proargtypes,ingresso.prorettype)
        is distinct from row(nativo.proowner,nativo.proacl,nativo.proconfig,nativo.prosecdef,nativo.proargtypes,nativo.prorettype)then
        raise exception 'Contratto ingresso SDI alterato';end if;
    else
      if dopo.prosrc<>replace(anteprima,guard_originale,guard_patch)then raise exception 'Patch guardia SDI non applicata';end if;
      if row(guardia.proowner,guardia.proacl,guardia.proconfig,guardia.prosecdef,guardia.proargtypes,guardia.prorettype)
        is distinct from row(dopo.proowner,dopo.proacl,dopo.proconfig,dopo.prosecdef,dopo.proargtypes,dopo.prorettype)then
        raise exception 'Contratto guardia SDI alterato';end if;
    end if;
  end loop;
end $claim$;
commit;
