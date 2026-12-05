begin;
set local lock_timeout='3s';
set local statement_timeout='60s';
-- Solo il trigger AFTER INSERT email_inbox del writer interno verificato chiama
-- l'implementazione nativa privata. La RPC pubblica e il resolver commerciale
-- restano immutati; nessun ruolo ottiene nuovi privilegi. Il chiamante ordinario
-- conserva i controlli pubblici, anche quando il trigger gira come proprietario.
-- I collegamenti interni al riconoscitore restano nella stessa azienda.
do $rdo$
declare ingresso regprocedure;implementazioni regprocedure[];nomi_ristretti boolean[];firma regprocedure;nome_raw text;corpo_trigger text;prima record;dopo record;argomenti text;
 definizione text;originale text;corretto text;hash_prima text;hash_dopo text;
begin
ingresso:=to_regprocedure('public.aggancia_email_a_rdo(uuid)');
if ingresso is null then raise exception 'Ingresso aggancio email mancante'using errcode='55000';end if;
-- Usa il registro verificato: i suffissi commerciali dipendono dal database.
select array_agg(funzione order by ristretta),array_agg(ristretta order by ristretta)
 into implementazioni,nomi_ristretti from private.fattura_rpc_implementazioni(ingresso);
if cardinality(implementazioni) is distinct from 2 or nomi_ristretti is distinct from array[false,true] then
 raise exception 'Implementazioni aggancio email inattese'using errcode='55000';end if;
select format('%I.%I',n.nspname,p.proname)into strict nome_raw
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.oid=implementazioni[1];
foreach firma in array implementazioni loop
hash_prima:='2c01c81a19483a4928428a046e83ab7f';hash_dopo:='db319e18ad0d0ac8a9f668ff9771dad8';
if firma is null then raise exception 'Funzione aggancio email mancante'using errcode='55000';end if;
select*into strict prima from pg_proc where oid=firma;argomenti:=pg_get_function_arguments(firma);
if md5(prima.prosrc)<>hash_dopo then
 if md5(prima.prosrc)<>hash_prima then raise exception 'Sorgente aggancio email inattesa: %',firma using errcode='55000';end if;
 definizione:=pg_get_functiondef(firma);
 originale:=$old$join suppliers s on s.id = rs.supplier_id$old$;corretto:=$new$join suppliers s on s.id = rs.supplier_id and s.company_id = rs.company_id$new$;
 if cardinality(string_to_array(definizione,originale))<>4 then raise exception 'Patch aggancio email non univoca'using errcode='55000';end if;
 definizione:=replace(definizione,originale,corretto);
 originale:=$old$join supplier_rfqs r on r.id = rs.rfq_id$old$;corretto:=$new$join supplier_rfqs r on r.id = rs.rfq_id and r.company_id = rs.company_id$new$;
 if cardinality(string_to_array(definizione,originale))<>3 then raise exception 'Patch aggancio email non univoca'using errcode='55000';end if;
 definizione:=replace(definizione,originale,corretto);
 originale:=$old$where rs.rfq_id = v_rfq_id$old$;corretto:=$new$where rs.rfq_id = v_rfq_id and rs.company_id = v_email.company_id
        and exists(select 1 from suppliers scoped_supplier where scoped_supplier.id = rs.supplier_id and scoped_supplier.company_id = v_email.company_id)$new$;
 if cardinality(string_to_array(definizione,originale))<>3 then raise exception 'Patch aggancio email non univoca'using errcode='55000';end if;
 definizione:=replace(definizione,originale,corretto);
 originale:=$old$where id = v_rs_id;$old$;corretto:=$new$where id = v_rs_id and company_id = v_email.company_id;$new$;
 if cardinality(string_to_array(definizione,originale))<>2 then raise exception 'Patch aggancio email non univoca'using errcode='55000';end if;
 definizione:=replace(definizione,originale,corretto);
 originale:=$old$update email_inbox set rfq_supplier_id = v_rs_id where id = p_email_id;$old$;corretto:=$new$update email_inbox set rfq_supplier_id = v_rs_id where id = p_email_id and company_id = v_email.company_id;$new$;
 if cardinality(string_to_array(definizione,originale))<>2 then raise exception 'Patch aggancio email non univoca'using errcode='55000';end if;
 definizione:=replace(definizione,originale,corretto);
 originale:=$old$where rs.id = v_rs_id and r.id = rs.rfq_id and r.status$old$;corretto:=$new$where rs.id = v_rs_id and rs.company_id = v_email.company_id and r.company_id = v_email.company_id and r.id = rs.rfq_id and r.status$new$;
 if cardinality(string_to_array(definizione,originale))<>2 then raise exception 'Patch aggancio email non univoca'using errcode='55000';end if;
 definizione:=replace(definizione,originale,corretto);
 execute definizione;
 select*into strict dopo from pg_proc where oid=firma;
 if md5(dopo.prosrc)<>hash_dopo then raise exception 'Patch aggancio email non applicata'using errcode='55000';end if;
 if row(prima.proowner,prima.proacl,prima.proconfig,prima.prosecdef,prima.proargtypes,prima.proallargtypes,prima.proargmodes,prima.proargnames,prima.prorettype,prima.proretset,prima.prolang,prima.provolatile,prima.proisstrict,prima.proleakproof,prima.proparallel,prima.procost,prima.prorows)
 is distinct from row(dopo.proowner,dopo.proacl,dopo.proconfig,dopo.prosecdef,dopo.proargtypes,dopo.proallargtypes,dopo.proargmodes,dopo.proargnames,dopo.prorettype,dopo.proretset,dopo.prolang,dopo.provolatile,dopo.proisstrict,dopo.proleakproof,dopo.proparallel,dopo.procost,dopo.prorows)
 or pg_get_function_arguments(firma)is distinct from argomenti then raise exception 'Contratto aggancio email alterato'using errcode='55000';end if;
end if;

end loop;

corpo_trigger:=format($atteso$
begin
  if TG_OP <> 'INSERT' or TG_RELID <> 'public.email_inbox'::regclass then
    raise exception 'Contesto trigger email non consentito' using errcode='42501';
  end if;
  if coalesce(new.mailbox_folder, '') <> 'sent' then
    if private.commercial_system_writer() then
      perform %s(new.id);
    else
      perform public.aggancia_email_a_rdo(new.id);
    end if;
  end if;
  return null;
end $atteso$,nome_raw);
firma:=to_regprocedure('public.trg_aggancia_email_a_rdo()');
hash_prima:='1a6d38e1f0a6e46c94b3e948812de757';hash_dopo:=md5(corpo_trigger);
if firma is null then raise exception 'Funzione aggancio email mancante'using errcode='55000';end if;
select*into strict prima from pg_proc where oid=firma;argomenti:=pg_get_function_arguments(firma);
if md5(prima.prosrc)<>hash_dopo then
 if md5(prima.prosrc)<>hash_prima then raise exception 'Sorgente aggancio email inattesa: %',firma using errcode='55000';end if;
 definizione:=pg_get_functiondef(firma);
 originale:=$old$begin
  if coalesce(new.mailbox_folder$old$;corretto:=$new$begin
  if TG_OP <> 'INSERT' or TG_RELID <> 'public.email_inbox'::regclass then
    raise exception 'Contesto trigger email non consentito' using errcode='42501';
  end if;
  if coalesce(new.mailbox_folder$new$;
 if cardinality(string_to_array(definizione,originale))<>2 then raise exception 'Patch aggancio email non univoca'using errcode='55000';end if;
 definizione:=replace(definizione,originale,corretto);
 originale:=$old$perform public.aggancia_email_a_rdo(new.id);$old$;corretto:=format($new$if private.commercial_system_writer() then
      perform %s(new.id);
    else
      perform public.aggancia_email_a_rdo(new.id);
    end if;$new$,nome_raw);
 if cardinality(string_to_array(definizione,originale))<>2 then raise exception 'Patch aggancio email non univoca'using errcode='55000';end if;
 definizione:=replace(definizione,originale,corretto);
 execute definizione;
 select*into strict dopo from pg_proc where oid=firma;
 if md5(dopo.prosrc)<>hash_dopo then raise exception 'Patch aggancio email non applicata'using errcode='55000';end if;
 if row(prima.proowner,prima.proacl,prima.proconfig,prima.prosecdef,prima.proargtypes,prima.proallargtypes,prima.proargmodes,prima.proargnames,prima.prorettype,prima.proretset,prima.prolang,prima.provolatile,prima.proisstrict,prima.proleakproof,prima.proparallel,prima.procost,prima.prorows)
 is distinct from row(dopo.proowner,dopo.proacl,dopo.proconfig,dopo.prosecdef,dopo.proargtypes,dopo.proallargtypes,dopo.proargmodes,dopo.proargnames,dopo.prorettype,dopo.proretset,dopo.prolang,dopo.provolatile,dopo.proisstrict,dopo.proleakproof,dopo.proparallel,dopo.procost,dopo.prorows)
 or pg_get_function_arguments(firma)is distinct from argomenti then raise exception 'Contratto aggancio email alterato'using errcode='55000';end if;
end if;
end $rdo$;
commit;
