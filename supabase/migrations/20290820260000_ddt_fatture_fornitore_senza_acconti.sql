-- Collega una fattura alla bolla: gli acconti non si propongono (07/12/2026, piano S19).
--
-- La fattura d'acconto (TD02, e TD03 per la parcella) paga una parte prima della merce: non
-- descrive cosa è arrivato, e agganciarla a una bolla porterebbe sulla bolla un prezzo che non è
-- suo. Il 07/12/2026 erano 62 in archivio, mai agganciate; l'elenco della scheda bolla però le
-- proponeva insieme alle altre. Le note di credito (TD04) restano: si legano ai resi.
-- Si aggiunge una condizione al corpo di ddt_fatture_fornitore, conservando contratto e permessi.
do $acconti$
declare
 f regprocedure := to_regprocedure('public.ddt_fatture_fornitore(uuid,text,integer)');
 prima record; dopo record; definizione text;
 ancora text := $a$ from fatture_ricevute f where f.company_id=d.company_id$a$;
 nuova text := $b$ from fatture_ricevute f where f.company_id=d.company_id
 and coalesce(f.tipo_documento,'') not in ('TD02','TD03')$b$;
begin
 if f is null then raise exception 'ddt_fatture_fornitore mancante' using errcode = '55000'; end if;
 select * into strict prima from pg_proc where oid = f;
 definizione := pg_get_functiondef(f);
 if position($c$not in ('TD02','TD03')$c$ in definizione) > 0 then return; end if;  -- già fatta
 if cardinality(string_to_array(definizione, ancora)) <> 2 then
   raise exception 'Elenco delle fatture non riconosciuto' using errcode = '55000';
 end if;
 execute replace(definizione, ancora, nuova);
 select * into strict dopo from pg_proc where oid = f;
 if row(prima.proowner, prima.proacl, prima.proconfig, prima.prosecdef, prima.proargtypes, prima.prorettype, prima.prolang, prima.provolatile)
    is distinct from row(dopo.proowner, dopo.proacl, dopo.proconfig, dopo.prosecdef, dopo.proargtypes, dopo.prorettype, dopo.prolang, dopo.provolatile)
 then raise exception 'Contratto di ddt_fatture_fornitore alterato' using errcode = '55000'; end if;
end $acconti$;
