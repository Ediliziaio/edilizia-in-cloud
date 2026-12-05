begin;
set local lock_timeout='3s';
set local statement_timeout='60s';

-- La prima UUID delle RPC fattura identifica il documento, non un ordine.
-- Risolvi la sua azienda prima del fallback per le vere ricerche senza target.
-- Nessun privilegio, contenuto contabile o criterio finanziario viene modificato.
do $fatture$
declare
 firma regprocedure:=to_regprocedure('private.commercial_rpc_restricted(uuid,uuid[])');
 prima record;dopo record;definizione text;argomenti text;
 originale text:=$old$UNION SELECT company_id FROM public.orders WHERE id=ANY(p_entities)) targets$old$;
 corretto text:=$new$UNION SELECT company_id FROM public.orders WHERE id=ANY(p_entities) UNION SELECT company_id FROM public.fatture_ricevute WHERE id=ANY(p_entities)) targets$new$;
 hash_prima text:='66f0f5f055c28de9df1e355b54532203';
 hash_dopo text:='26f6f70d32b5a80c7b2599278a21722d';
begin
 if firma is null then raise exception 'Risolutore commerciale mancante'using errcode='55000';end if;
 select*into strict prima from pg_proc where oid=firma;argomenti:=pg_get_function_arguments(firma);
 if md5(prima.prosrc)=hash_dopo then return;end if;
 if md5(prima.prosrc)<>hash_prima then raise exception 'Risolutore commerciale non riconosciuto'using errcode='55000';end if;
 definizione:=pg_get_functiondef(firma);
 if cardinality(string_to_array(definizione,originale))<>2 then raise exception 'Target fattura non univoco'using errcode='55000';end if;
 execute replace(definizione,originale,corretto);
 select*into strict dopo from pg_proc where oid=firma;
 if md5(dopo.prosrc)<>hash_dopo then raise exception 'Risoluzione fatture non applicata'using errcode='55000';end if;
 -- Metadata e defaults restano esattamente quelli del contratto preesistente.
 if row(prima.proowner,prima.proacl,prima.proconfig,prima.prosecdef,prima.proargtypes,prima.proallargtypes,prima.proargmodes,prima.proargnames,prima.prorettype,prima.proretset,prima.prolang,prima.provolatile,prima.proisstrict,prima.proleakproof,prima.proparallel,prima.procost,prima.prorows)
 is distinct from row(dopo.proowner,dopo.proacl,dopo.proconfig,dopo.prosecdef,dopo.proargtypes,dopo.proallargtypes,dopo.proargmodes,dopo.proargnames,dopo.prorettype,dopo.proretset,dopo.prolang,dopo.provolatile,dopo.proisstrict,dopo.proleakproof,dopo.proparallel,dopo.procost,dopo.prorows)
 or pg_get_function_arguments(firma)is distinct from argomenti then raise exception 'Contratto risolutore alterato'using errcode='55000';end if;
end $fatture$;
commit;
