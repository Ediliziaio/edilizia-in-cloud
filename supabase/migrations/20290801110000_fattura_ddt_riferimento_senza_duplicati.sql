-- Un collegamento documentale può descrivere una ricezione già fatturata,
-- ma non autorizza una seconda valorizzazione della stessa merce.
set local lock_timeout = '3s';
set local statement_timeout = '30s';

do $patch$
declare def text; ancora text; aggiunta text;
begin
 select pg_get_functiondef('private.fattura_ricezione_autonoma_guardia()'::regprocedure) into def;
 if position('FATTURA_DDT_RIFERIMENTO_DOCUMENTALE_V1' in def)>0 then return; end if;
 ancora := $old$  if exists(select 1 from public.ricezione_autonoma_ddt_quote link
    join public.fattura_ricezione_autonoma_quote fq on fq.company_id=link.company_id and fq.ricezione_id=link.ricezione_id$old$;
 aggiunta := $new$  -- FATTURA_DDT_RIFERIMENTO_DOCUMENTALE_V1: si consente solo il riferimento
  -- alla stessa fattura già attribuita; le guardie delle quote economiche restano attive.
  fid:=coalesce(d->>'fattura_id',d->>'fattura_ricevuta_id')::uuid;
  if tg_table_name='fattura_ddt' and nullif(d->>'ddt_ricezione_id','') is not null
    and exists(select 1 from public.ricezione_autonoma_ddt_quote link
      join public.fattura_ricezione_autonoma_quote fq on fq.company_id=link.company_id and fq.ricezione_id=link.ricezione_id
      join public.ddt_righe r on r.id=link.ddt_riga_id and r.company_id=link.company_id
      where link.company_id=company and r.ddt_ricezione_id=(d->>'ddt_ricezione_id')::uuid and fq.fattura_id=fid)
    and not exists(select 1 from public.ricezione_autonoma_ddt_quote link
      join public.fattura_ricezione_autonoma_quote fq on fq.company_id=link.company_id and fq.ricezione_id=link.ricezione_id
      join public.ddt_righe r on r.id=link.ddt_riga_id and r.company_id=link.company_id
      where link.company_id=company and r.ddt_ricezione_id=(d->>'ddt_ricezione_id')::uuid and fq.fattura_id<>fid) then
    perform 1 from public.fatture_ricevute where id=fid and company_id=company for update;
    return new;
  end if;
$new$;
 if position(ancora in def)=0 then raise exception 'Guardia DDT diversa dalla versione attesa'; end if;
 execute replace(def,ancora,aggiunta||ancora);
end
$patch$;
