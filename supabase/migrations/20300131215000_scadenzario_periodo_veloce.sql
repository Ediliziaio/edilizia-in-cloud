-- Scadenzario per periodo: si accende la lettura veloce di 20300131214000 (2 di 2).
--
-- `scadenzario_periodo` la usa solo finché le fonti sono quelle che conosce. Qui si controlla che `scadenzario_fonti` sia
-- davvero la versione con cui la lettura veloce è stata confrontata (commenti e spazi non contano: in produzione e nella
-- ricostruzione dai file possono differire) e si scrive la sua impronta. Se le fonti cambiano ancora, si torna da soli
-- alla lettura completa: prima di aggiornare l'impronta va adeguata `private.scadenzario_intervallo`.
--
-- Si può rilanciare.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

do $accendi$
declare v_fonti text; v_def text; v_impronta text;
begin
  select prosrc into v_fonti from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure;
  v_impronta:=md5(regexp_replace(regexp_replace(v_fonti,'--[^\n]*','','g'),'\s+','','g'));
  if v_impronta<>'00f537c98b3e202ac5c9506e3ffec9a3' then
    raise exception 'scadenzario_fonti è cambiata (%): confrontarla con private.scadenzario_intervallo prima di accendere',v_impronta; end if;
  if to_regprocedure('private.scadenzario_incassi_collegati(uuid,uuid[],uuid[])') is null then
    raise exception 'Manca la lettura per intervallo di 20300131214000'; end if;
  v_def:=pg_get_functiondef('public.scadenzario_periodo(uuid,date,date)'::regprocedure);
  if v_def !~ $r$regprocedure\)='[0-9a-f]{32}'$r$ then raise exception 'scadenzario_periodo non ha più il confronto delle fonti'; end if;
  execute regexp_replace(v_def,$r$(regprocedure\)=')[0-9a-f]{32}'$r$,'\1'||md5(v_fonti)||$q$'$q$);
end $accendi$;
