begin;
set local lock_timeout='3s';
set local statement_timeout='60s';
-- Ripristina la guardia tenant del catalogo storico live anche nel replay
-- ordinato: la funzione20280116000001 fu creata senza le sei righe dell'audit.
-- Si accetta soltanto quel corpo esatto e si verifica l'equivalenza byte per
-- byte con la versione protetta. I cataloghi già protetti, incluso il fix17,
-- restano immutati. Nessun dato, ACL o dispatcher viene modificato.
do $rdo_guardia$
declare ingresso regprocedure;implementazioni regprocedure[];nomi_ristretti boolean[];
 firma regprocedure;prima record;dopo record;argomenti text;
 definizione text;originale text;corretto text;
 hash_dopo text:='2c01c81a19483a4928428a046e83ab7f';
begin
ingresso:=to_regprocedure('public.aggancia_email_a_rdo(uuid)');
if ingresso is null then raise exception 'Ingresso aggancio email mancante'using errcode='55000';end if;
-- Usa il registro verificato: i suffissi commerciali dipendono dal database.
select array_agg(funzione order by ristretta),array_agg(ristretta order by ristretta)
 into implementazioni,nomi_ristretti from private.fattura_rpc_implementazioni(ingresso);
if cardinality(implementazioni) is distinct from 2 or nomi_ristretti is distinct from array[false,true] then
 raise exception 'Implementazioni aggancio email inattese'using errcode='55000';end if;
foreach firma in array implementazioni loop
 select*into strict prima from pg_proc where oid=firma;argomenti:=pg_get_function_arguments(firma);
 if md5(prima.prosrc)in(hash_dopo,'db319e18ad0d0ac8a9f668ff9771dad8')then continue;end if;
 if md5(prima.prosrc)<>'651f3273bac09c70e13a2f4bdfd10a0d'then
  raise exception 'Sorgente storica aggancio email inattesa: %',firma using errcode='55000';end if;
 definizione:=pg_get_functiondef(firma);
  originale:=$old$begin
  select id, company_id, from_email, subject, raw_text, mailbox_folder, rfq_supplier_id$old$;
  corretto:=$new$begin
  -- [audit sicurezza 2026-08-27] guardia anti cross-tenant
  IF current_setting('request.jwt.claims', true) IS NOT NULL
     AND (SELECT x.company_id FROM public.email_inbox x WHERE x.id = p_email_id) IS NOT NULL
     AND NOT public.user_can_access_company((SELECT x.company_id FROM public.email_inbox x WHERE x.id = p_email_id)) THEN
    RAISE EXCEPTION 'accesso negato: azienda non consentita' USING ERRCODE = '42501';
  END IF;
  select id, company_id, from_email, subject, raw_text, mailbox_folder, rfq_supplier_id$new$;
  if cardinality(string_to_array(definizione,originale))<>2
     or md5(replace(prima.prosrc,originale,corretto))<>hash_dopo then
   raise exception 'Corpo storico aggancio email non equivalente'using errcode='55000';end if;
  definizione:=replace(definizione,originale,corretto);
 execute definizione;
 select*into strict dopo from pg_proc where oid=firma;
 if md5(dopo.prosrc)<>hash_dopo then raise exception 'Guardia storica aggancio email non applicata'using errcode='55000';end if;
 if row(prima.proowner,prima.proacl,prima.proconfig,prima.prosecdef,prima.proargtypes,prima.proallargtypes,prima.proargmodes,prima.proargnames,prima.prorettype,prima.proretset,prima.prolang,prima.provolatile,prima.proisstrict,prima.proleakproof,prima.proparallel,prima.procost,prima.prorows)
 is distinct from row(dopo.proowner,dopo.proacl,dopo.proconfig,dopo.prosecdef,dopo.proargtypes,dopo.proallargtypes,dopo.proargmodes,dopo.proargnames,dopo.prorettype,dopo.proretset,dopo.prolang,dopo.provolatile,dopo.proisstrict,dopo.proleakproof,dopo.proparallel,dopo.procost,dopo.prorows)
 or pg_get_function_arguments(firma)is distinct from argomenti then raise exception 'Contratto aggancio email alterato'using errcode='55000';end if;

end loop;
end $rdo_guardia$;
commit;
