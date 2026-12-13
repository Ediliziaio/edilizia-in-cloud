begin;
set local lock_timeout='3s';
set local statement_timeout='60s';

-- La conferma della consegna era rotta per tutti dal 30/11/2026 (07/12/2026,
-- docs/piano-magazzino-bolla-fattura.md, L1).
--
-- ddt_conferma_consegna(p_id, p_ddt, p_righe) chiede a commercial_rpc_restricted se chi chiama è
-- «ristretto», passando gli id ma nessuna azienda. L'id della bolla non era fra le entità che il
-- risolutore sa ricondurre a un'azienda, quindi il controllo ricadeva sul ramo «senza azienda»: basta
-- che UNA azienda della piattaforma abbia regole commerciali di cui chi chiama non è amministratore e
-- la risposta è «ristretto». La chiamata prendeva allora la versione con i permessi dell'utente, che si
-- ferma sull'INSERT in ddt_operazioni_consegna (nessuna regola di scrittura, giustamente: si scrive
-- solo dalla funzione). 42501 per titolari e magazzinieri; ultima conferma riuscita il 30/11.
--
-- Come per le fatture ricevute (20290808110000): bolla e riga di bolla diventano entità risolvibili,
-- con la loro azienda. Un'azienda senza regole commerciali torna al ramo storico, che controlla da sé
-- accesso e permessi (can_edit_orders, can_manage_purchasing, can_edit_warehouse). Nessun privilegio,
-- regola o dato viene toccato.
do $bolle$
declare
 firma regprocedure:=to_regprocedure('private.commercial_rpc_restricted(uuid,uuid[])');
 prima record;dopo record;definizione text;argomenti text;aggiunte text:='';t text;
 -- La fine dell'elenco, non una tabella precisa: altre migrazioni lo allungano
 -- (20290819100000 ha aggiunto bank_transactions in coda).
 ancora text:=$old$WHERE id=ANY(p_entities)) targets$old$;
begin
 if firma is null then raise exception 'Risolutore commerciale mancante'using errcode='55000';end if;
 select*into strict prima from pg_proc where oid=firma;argomenti:=pg_get_function_arguments(firma);
 foreach t in array array['ddt_ricezione','ddt_righe'] loop
  if position(format('public.%s WHERE id=ANY(p_entities)',t) in prima.prosrc)=0 then
   aggiunte:=aggiunte||format(' UNION SELECT company_id FROM public.%s WHERE id=ANY(p_entities)',t);
  end if;
 end loop;
 if aggiunte='' then return;end if;
 definizione:=pg_get_functiondef(firma);
 if cardinality(string_to_array(definizione,ancora))<>2 then raise exception 'Elenco delle entità non riconosciuto'using errcode='55000';end if;
 execute replace(definizione,ancora,'WHERE id=ANY(p_entities)'||aggiunte||') targets');
 select*into strict dopo from pg_proc where oid=firma;
 foreach t in array array['ddt_ricezione','ddt_righe'] loop
  if position(format('public.%s WHERE id=ANY(p_entities)',t) in dopo.prosrc)=0 then raise exception 'Risoluzione di % non applicata',t using errcode='55000';end if;
 end loop;
 -- Metadata e defaults restano esattamente quelli del contratto preesistente.
 if row(prima.proowner,prima.proacl,prima.proconfig,prima.prosecdef,prima.proargtypes,prima.proallargtypes,prima.proargmodes,prima.proargnames,prima.prorettype,prima.proretset,prima.prolang,prima.provolatile,prima.proisstrict,prima.proleakproof,prima.proparallel,prima.procost,prima.prorows)
 is distinct from row(dopo.proowner,dopo.proacl,dopo.proconfig,dopo.prosecdef,dopo.proargtypes,dopo.proallargtypes,dopo.proargmodes,dopo.proargnames,dopo.prorettype,dopo.proretset,dopo.prolang,dopo.provolatile,dopo.proisstrict,dopo.proleakproof,dopo.proparallel,dopo.procost,dopo.prorows)
 or pg_get_function_arguments(firma)is distinct from argomenti then raise exception 'Contratto risolutore alterato'using errcode='55000';end if;
end $bolle$;
commit;
