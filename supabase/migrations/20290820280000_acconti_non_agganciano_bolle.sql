-- S19: la fattura d'acconto non aggancia bolle da sola (07/12/2026).
--
-- acquisti_collega_ddt collegava in automatico ogni riga di fattura_ddt col numero e la data di una
-- bolla, anche se la fattura era un acconto (TD02) o un acconto su parcella (TD03). Quando poi arriva il
-- saldo, la stessa merce avrebbe avuto due fatture e due costi. Le bolle si agganciano al saldo: per gli
-- acconti l'esito resta «nessuno», col motivo scritto. L'elenco manuale li escludeva già (20290820260000).
-- Si sostituisce solo l'inizio del ramo, conservando contratto e permessi.
do $acconti$
declare
 f regprocedure := to_regprocedure('public.acquisti_collega_ddt(uuid,uuid,uuid,boolean,integer)');
 prima record; dopo record; definizione text;
 vecchio text := 'if r.fornitore_id is null then';
 nuovo text := 'if coalesce(r.tipo_documento, '''') in (''TD02'', ''TD03'') then
      v_motivo := ''fattura d''''acconto: le bolle si agganciano al saldo'';
    elsif r.fornitore_id is null then';
begin
 if f is null then raise exception 'acquisti_collega_ddt mancante' using errcode = '55000'; end if;
 select * into strict prima from pg_proc where oid = f;
 definizione := pg_get_functiondef(f);
 if position('fattura d''''acconto' in definizione) > 0 then return; end if;  -- già fatta
 if cardinality(string_to_array(definizione, vecchio)) <> 2 then
   raise exception 'Ramo del fornitore non riconosciuto in %', f using errcode = '55000';
 end if;
 execute replace(definizione, vecchio, nuovo);
 select * into strict dopo from pg_proc where oid = f;
 if row(prima.proowner, prima.proacl, prima.proconfig, prima.prosecdef, prima.proargtypes, prima.prorettype, prima.prolang, prima.provolatile)
    is distinct from row(dopo.proowner, dopo.proacl, dopo.proconfig, dopo.prosecdef, dopo.proargtypes, dopo.prorettype, dopo.prolang, dopo.provolatile)
 then raise exception 'Contratto di % alterato', f using errcode = '55000'; end if;
end $acconti$;
