-- Contratti del catalogo. Non accede alle righe applicative.
begin;
set local search_path = pg_catalog;
do $controllo$
declare oggetto regclass; api regprocedure; archivio text; ruolo text; nome text;
begin
 foreach archivio in array array['tes_bozze','tes_riscontri','tes_verifiche','tes_ultima_analisi',
   'tes_controlli','saldi_documentati','f24_eventi','prove_mese','incarichi_mese'] loop
  oggetto := ('private.' || archivio)::regclass;
  if not (select relrowsecurity from pg_class where oid=oggetto) then
    raise exception 'RLS assente su %',archivio;
  end if;
  foreach ruolo in array array['anon','authenticated','service_role'] loop
    if has_table_privilege(ruolo,oggetto,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_any_column_privilege(ruolo,oggetto,'SELECT,INSERT,UPDATE,REFERENCES') then
      raise exception 'Accesso diretto inatteso a % per %',archivio,ruolo;
    end if;
  end loop;
 end loop;
 foreach nome in array array[
 'public.tes_registra_riscontro(uuid,uuid,text,text,date,text,boolean)',
 'public.tes_conferma_verificata(uuid,uuid,jsonb,text,text,text,text,numeric)',
 'public.tes_bozza(uuid,uuid,text,integer,jsonb)','public.tes_quadro(uuid,boolean)',
 'public.tes_ricerca_commessa(uuid,text)','public.tes_precedenti(uuid,uuid,uuid)',
 'public.eic_controllo_mese(uuid,date,jsonb,integer,text)',
 'public.eic_delega_mese(uuid,date,uuid,text,uuid)','public.eic_sintesi_mese(uuid,date)'] loop
  api := nome::regprocedure;
  if has_function_privilege('anon',api,'execute') or has_function_privilege('service_role',api,'execute')
     or not has_function_privilege('authenticated',api,'execute')
     or not exists(select from pg_proc where oid=api and prosecdef and 'search_path=""'=any(proconfig)) then
   raise exception 'Contratto accessi inatteso per %',api;
  end if;
 end loop;
 if (select count(*) from pg_trigger where not tgisinternal and tgenabled='O'
     and tgname in ('zz_tes_guardia_v3','tes_rivedi_v3','f24_proteggi_origine'))<>5 then
  raise exception 'Trigger assenti o non attivi';
 end if;
 if exists(select from cron.job where jobname='tesoreria-controlli-quotidiani') then
  raise exception 'Attivazione automatica inattesa';
 end if;
end $controllo$;
rollback;
select 'OK privilegi, RLS, trigger e pianificazione';

-- L'analizzatore deve compilare il trigger per ciascuna forma di NEW.
do $analisi$
declare
 analizzatore name;
 tabella regclass;
 funzione regprocedure:='private.tes_rivedi_v3()'::regprocedure;
 errori integer;
begin
 select n.nspname into strict analizzatore from pg_extension e
 join pg_namespace n on n.oid=e.extnamespace where e.extname='plpgsql_check';
 foreach tabella in array array['public.fatture_ricevute'::regclass,
   'public.invoices'::regclass,'public.documenti_fiscali'::regclass] loop
   if not exists(select from pg_trigger where tgfoid=funzione and tgrelid=tabella and tgenabled='O') then
     raise exception 'Trigger assente su %',tabella;
   end if;
   execute format('select count(*) from %I.plpgsql_check_function($1,relid=>$2,fatal_errors=>false) x
                   where x like ''error:%%''',analizzatore)
     into errori using funzione,tabella::oid;
   if errori<>0 then raise exception 'Analisi trigger su % con % errori',tabella,errori; end if;
 end loop;
end $analisi$;
select 'OK analisi statica sui tre tipi del trigger';
