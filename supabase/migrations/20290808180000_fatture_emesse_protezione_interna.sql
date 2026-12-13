begin;
set local lock_timeout='3s';
set local statement_timeout='60s';
-- Il trigger usa OLD reale, già protetto dalle policy dell'UPDATE/DELETE.
-- La verifica fiscale deve leggere tutte le prove di invio/incasso, comprese
-- quelle non visibili al chiamante: il risultato serve soltanto alla guardia.
-- Evita il rientro nel dispatcher INVOKER dal trigger DEFINER; non apre RPC,
-- non cambia la regola «mai uscita», i campi modificabili o le autorizzazioni.
do $emesse$
declare ingresso regprocedure;entrata record;guardia record;inv record;oggetto record;
 registro_count integer:=0;registro_impl text;registro_originale text;suffissi text[];suffisso text;
 firma regprocedure:=to_regprocedure('public.documenti_fiscali_proteggi_emessi()');
 prima record;dopo record;nativo record;nome_raw text;d text;argomenti text;
 originale text:='public.documento_fattura_mai_uscita(OLD)';corretto text;
 diretta boolean;hash_originale text:='f70cb84313c6f9804b752a69884f55e9';hash_atteso text;
begin
 ingresso:=to_regprocedure('public.documento_fattura_mai_uscita(public.documenti_fiscali)');
 if firma is null or ingresso is null then raise exception 'Guardia fatture emesse mancante'using errcode='55000';end if;
 select*into strict entrata from pg_proc where oid=ingresso;
 -- Il registro live serializza il tipo composito senza schema. Non risolvere
 -- quelle stringhe con search_path vuoto: riconosci solo le quattro grafie
 -- equivalenti di QUESTA firma, poi verifica l'intero confine del factory.
 if to_regclass('private.commercial_rpc_versions')is not null then
  select count(*),min(implementation),min(original_definition)
  into registro_count,registro_impl,registro_originale from private.commercial_rpc_versions
  where signature=any(array[
   'documento_fattura_mai_uscita(documenti_fiscali)',
   'public.documento_fattura_mai_uscita(documenti_fiscali)',
   'documento_fattura_mai_uscita(public.documenti_fiscali)',
   'public.documento_fattura_mai_uscita(public.documenti_fiscali)']);
 end if;
 diretta:=registro_count=0 and entrata.prosecdef;
 if diretta then
  select p.*,format('%I.%I',n.nspname,p.proname)nome into strict nativo
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.oid=ingresso;
 else
  if registro_count<>1 or registro_impl is distinct from 'conditional_invoker' or entrata.prosecdef
   or coalesce(position('FUNCTION public.documento_fattura_mai_uscita(' in registro_originale),0)=0
   or position('private.commercial_rpc_restricted(' in entrata.prosrc)=0
   or position('current_user<>''authenticated''' in entrata.prosrc)=0 then
   raise exception 'Registro verifica fiscale inatteso'using errcode='55000';end if;
  select array_agg(distinct m[1])into suffissi
  from regexp_matches(entrata.prosrc,'public[.]commercial_guard_rpc_([0-9]+)[(]','g')m;
  if cardinality(suffissi)is distinct from 1 then raise exception 'Delega fiscale ambigua'using errcode='55000';end if;
  suffisso:=suffissi[1];
  select array_agg(distinct m[1])into suffissi
  from regexp_matches(entrata.prosrc,'private[.]commercial_rls_rpc_([0-9]+)[(]','g')m;
  if cardinality(suffissi)is distinct from 1 or suffissi[1]<>suffisso then
   raise exception 'Ramo fiscale incompatibile'using errcode='55000';end if;
  select*into strict guardia from pg_proc where oid=to_regprocedure(format('public.commercial_guard_rpc_%s(public.documenti_fiscali)',suffisso));
  select*into strict inv from pg_proc where oid=to_regprocedure(format('private.commercial_rls_rpc_%s(public.documenti_fiscali)',suffisso));
  select p.*,format('%I.%I',n.nspname,p.proname)nome into strict nativo
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where p.oid=to_regprocedure(format('private.commercial_raw_rpc_%s(public.documenti_fiscali)',suffisso));
  if not guardia.prosecdef or inv.prosecdef or inv.prosrc<>nativo.prosrc
   or position('private.commercial_rpc_assert_legacy(' in guardia.prosrc)=0 then
   raise exception 'Confine fiscale non riconosciuto'using errcode='55000';end if;
  select array_agg(distinct m[1])into suffissi
  from regexp_matches(guardia.prosrc,'private[.]commercial_raw_rpc_([0-9]+)[(]','g')m;
  if cardinality(suffissi)is distinct from 1 or suffissi[1]<>suffisso then
   raise exception 'Guardia fiscale incompatibile'using errcode='55000';end if;
  for oggetto in select*from pg_proc where oid in(guardia.oid,inv.oid,nativo.oid)loop
   if row(oggetto.proowner,oggetto.proargtypes,oggetto.proallargtypes,oggetto.proargmodes,oggetto.proargnames,oggetto.prorettype,oggetto.proretset)
    is distinct from row(entrata.proowner,entrata.proargtypes,entrata.proallargtypes,entrata.proargmodes,entrata.proargnames,entrata.prorettype,entrata.proretset)then
    raise exception 'Firma fiscale incompatibile'using errcode='55000';end if;
  end loop;
  if exists(select 1 from aclexplode(coalesce(nativo.proacl,acldefault('f',nativo.proowner)))a
    where a.privilege_type='EXECUTE'and a.grantee<>nativo.proowner)then
   raise exception 'Predicato fiscale privato esposto'using errcode='55000';end if;
 end if;
 if not nativo.prosecdef or md5(nativo.prosrc)<>'e7d5793224f32c4f1ca6a923f89a531a'then
  raise exception 'Regola fiscale nativa non riconosciuta'using errcode='55000';end if;
 select*into strict prima from pg_proc where oid=firma;argomenti:=pg_get_function_arguments(firma);
 if not prima.prosecdef or prima.proowner<>nativo.proowner then
  raise exception 'Confine della guardia fiscale inatteso'using errcode='55000';end if;
 if exists(select 1 from pg_trigger where tgfoid=firma and not tgisinternal and tgrelid<>'public.documenti_fiscali'::regclass)then
  raise exception 'Guardia fiscale collegata a tabella inattesa'using errcode='55000';end if;
 -- Nel replay storico il predicato può essere rimasto direttamente DEFINER:
 -- il corpo canonico certifica quel caso; non serve cambiare la delega.
 if diretta then
  if md5(prima.prosrc)<>hash_originale then raise exception 'Guardia fiscale diretta non riconosciuta'using errcode='55000';end if;
  return;
 end if;
 nome_raw:=nativo.nome;corretto:=nome_raw||'(OLD)';
 if md5(prima.prosrc)<>hash_originale then
  -- Una riesecuzione è valida solo se l'unica differenza è la stessa delega.
  if cardinality(string_to_array(prima.prosrc,corretto))<>2 or position(originale in prima.prosrc)>0
     or md5(replace(prima.prosrc,corretto,originale))<>hash_originale then
   raise exception 'Protezione fatture emesse non riconosciuta'using errcode='55000';end if;
  return;
 end if;
 d:=pg_get_functiondef(firma);
 if cardinality(string_to_array(d,originale))<>2 then raise exception 'Chiamata fiscale non univoca'using errcode='55000';end if;
 hash_atteso:=md5(replace(prima.prosrc,originale,corretto));
 execute replace(d,originale,corretto);
 select*into strict dopo from pg_proc where oid=firma;
 if md5(dopo.prosrc)<>hash_atteso then raise exception 'Delega fiscale non applicata'using errcode='55000';end if;
 if row(prima.proowner,prima.proacl,prima.proconfig,prima.prosecdef,prima.proargtypes,prima.proallargtypes,prima.proargmodes,prima.proargnames,prima.prorettype,prima.proretset,prima.prolang,prima.provolatile,prima.proisstrict,prima.proleakproof,prima.proparallel,prima.procost,prima.prorows)
 is distinct from row(dopo.proowner,dopo.proacl,dopo.proconfig,dopo.prosecdef,dopo.proargtypes,dopo.proallargtypes,dopo.proargmodes,dopo.proargnames,dopo.prorettype,dopo.proretset,dopo.prolang,dopo.provolatile,dopo.proisstrict,dopo.proleakproof,dopo.proparallel,dopo.procost,dopo.prorows)
 or pg_get_function_arguments(firma)is distinct from argomenti then raise exception 'Contratto guardia fiscale alterato'using errcode='55000';end if;
end $emesse$;
commit;
