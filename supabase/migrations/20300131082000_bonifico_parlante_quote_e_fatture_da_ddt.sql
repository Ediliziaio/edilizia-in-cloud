-- Due buchi del «Registro incassi».
-- 1. Bonifico parlante su una fattura di commessa: la funzione chiamata dal registro non riceveva le quote e si fermava
--    con «Seleziona le quote di incasso per commessa». Il ramo con le quote c'era già (fiscale_parlante_quote_interno,
--    usato dalla banca): qui ha una porta sua, con gli stessi controlli.
-- 2. La fattura riepilogativa da DDT (TD24) è una fattura: il bonifico parlante la rifiutava («Fattura non incassabile»).
-- Nessun dato già registrato viene toccato.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- Le copie protette della stessa funzione hanno nel nome un numero interno (commercial_raw_rpc_<oid>) che cambia da un
-- database all'altro: si cercano per contenuto, non per nome.
DO $tipi$
declare r record; n_trovate integer:=0;
 vecchio constant text:='d.tipo not in(''fattura'',''fattura_pa'')';
 nuovo constant text:='d.tipo not in(''fattura'',''fattura_pa'',''fattura_riepilogativa'')';
begin
 for r in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname in ('public','private') and p.prokind='f' and strpos(p.prosrc,vecchio)>0
     and 'p_lordo'=any(p.proargnames) and 'p_ritenuta'=any(p.proargnames) loop
  execute replace(pg_get_functiondef(r.oid),vecchio,nuovo);
 end loop;
 select count(*) into n_trovate from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='private' and p.proname='fiscale_parlante_quote_interno' and strpos(p.prosrc,nuovo)>0;
 if n_trovate=0 then raise exception 'Elenco dei tipi incassabili non trovato: rivedere la migrazione.'; end if;
end $tipi$;

CREATE OR REPLACE FUNCTION public.registra_bonifico_parlante_quote(p_company uuid, p_documento uuid, p_lordo numeric, p_ritenuta numeric, p_commissioni numeric, p_netto numeric, p_data date, p_banca text, p_riferimento text, p_richiesta uuid, p_confermato boolean, p_quote jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id uuid; v_prima jsonb; v_ora jsonb;
begin
 perform public.fiscalita_verifica_scrittura(p_company);
 if auth.uid() is null or public.user_can_access_company(p_company) is not true or public.puo_incassare_fatture(p_company) is not true then
  raise exception 'Accesso negato' using errcode='42501';
 end if;
 if jsonb_typeof(p_quote) is distinct from 'array' or jsonb_array_length(p_quote)=0 then
  raise exception 'Seleziona le quote di incasso per commessa' using errcode='23514';
 end if;
 v_id:=private.fiscale_parlante_quote_interno(p_company,p_documento,p_lordo,p_ritenuta,p_commissioni,p_netto,p_data,p_banca,p_riferimento,p_richiesta,p_confermato,p_quote);
 -- Una richiesta ripetuta vale solo se ripete anche la stessa ripartizione.
 select c.payload->'quote' into v_prima from private.fattura_incasso_comandi c where c.company_id=p_company and c.chiave=p_richiesta;
 select jsonb_agg(v order by v->>'ordine_id' nulls last,v->>'rata_id' nulls last) into v_ora from jsonb_array_elements(p_quote) v;
 if v_prima is distinct from v_ora then raise exception 'Richiesta già usata con dati diversi' using errcode='23505'; end if;
 return v_id;
end $function$;
REVOKE ALL ON FUNCTION public.registra_bonifico_parlante_quote(uuid,uuid,numeric,numeric,numeric,numeric,date,text,text,uuid,boolean,jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.registra_bonifico_parlante_quote(uuid,uuid,numeric,numeric,numeric,numeric,date,text,text,uuid,boolean,jsonb) TO authenticated;
