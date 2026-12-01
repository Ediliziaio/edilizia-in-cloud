-- Proposta locale: la bolla tardiva può descrivere una ricezione già fatturata
-- senza generare un altro carico. Non consente una seconda imputazione economica
-- della stessa riga tramite DDT: le eccezioni restano in verifica manuale.
do $patch$
declare def text; a text; b text;
begin
 select pg_get_functiondef('private.fattura_ricezione_autonoma_guardia()'::regprocedure) into def;
 if position('FATTURA_DDT_SUCCESSIVO_V1' in def)>0 then return; end if;
 a:=$old$  if exists(select 1 from public.fattura_ricezione_autonoma_quote q where q.company_id=company and q.ricezione_id=rid) then
   raise exception 'Ricezione già collegata a una fattura senza DDT: riconciliazione separata necessaria.' using errcode='PT409'; end if;$old$;
 b:=$new$  -- FATTURA_DDT_SUCCESSIVO_V1
  if exists(select 1 from public.fattura_ricezione_autonoma_quote q where q.company_id=company and q.ricezione_id=rid)
    and (exists(select 1 from public.ddt_valorizzazioni v where v.company_id=company and v.riga_id=(d->>'ddt_riga_id')::uuid)
      or exists(select 1 from public.fattura_ddt_quantita z where z.company_id=company and z.ddt_riga=(d->>'ddt_riga_id')::uuid)
      or exists(select 1 from public.ddt_righe r join public.fattura_ddt z on z.company_id=r.company_id and z.ddt_ricezione_id=r.ddt_ricezione_id where r.company_id=company and r.id=(d->>'ddt_riga_id')::uuid)) then
   raise exception 'Il DDT ha già fatture o valorizzazioni: controlla la possibile duplicazione.' using errcode='PT409'; end if;$new$;
 if position(a in def)=0 then raise exception 'Guardia ricezione DDT diversa dalla versione attesa'; end if; def:=replace(def,a,b);
 -- Serializza la verifica con le scritture economiche concorrenti del DDT.
 -- NOWAIT evita inversioni con gli altri flussi che già bloccano documento e ricezione.
 a:=$old$  perform 1 from public.warehouse_oda_scan_receipts_v3 where id=rid and company_id=company for update;$old$;
 b:=$new$  begin
   perform 1 from public.ddt_ricezione doc join public.ddt_righe r on r.ddt_ricezione_id=doc.id and r.company_id=doc.company_id
    where r.id=(d->>'ddt_riga_id')::uuid and r.company_id=company for update of doc nowait;
   perform 1 from public.warehouse_oda_scan_receipts_v3 where id=rid and company_id=company for update nowait;
  exception when lock_not_available then raise exception 'Documento o ricezione in aggiornamento: riprova.' using errcode='PT409'; end;$new$;
 if position(a in def)=0 then raise exception 'Lock ricezione DDT diverso dalla versione attesa'; end if; def:=replace(def,a,b);

 a:=$old$  fid:=coalesce(d->>'fattura_id',d->>'fattura_ricevuta_id')::uuid;$old$;
 b:=$new$  begin
   perform 1 from public.ddt_ricezione doc where doc.company_id=company and (doc.id=(d->>'ddt_ricezione_id')::uuid or doc.id=(select r.ddt_ricezione_id from public.ddt_righe r where r.company_id=company and r.id=coalesce(d->>'riga_id',d->>'ddt_riga')::uuid)) for update nowait;
  exception when lock_not_available then raise exception 'Documento DDT in aggiornamento: riprova.' using errcode='PT409'; end;
  if exists(select 1 from public.ricezione_autonoma_ddt_quote link
    join public.fattura_ricezione_autonoma_quote fq on fq.company_id=link.company_id and fq.ricezione_id=link.ricezione_id
    join public.ddt_righe r on r.id=link.ddt_riga_id and r.company_id=link.company_id
    where link.company_id=company and (link.ddt_riga_id=coalesce(d->>'riga_id',d->>'ddt_riga')::uuid or r.ddt_ricezione_id=(d->>'ddt_ricezione_id')::uuid)) then
   raise exception 'La merce del DDT è già associata a una fattura: evita una seconda imputazione.' using errcode='PT409'; end if;
  fid:=coalesce(d->>'fattura_id',d->>'fattura_ricevuta_id')::uuid;$new$;
 if position(a in def)=0 then raise exception 'Guardia valorizzazione DDT diversa dalla versione attesa'; end if; def:=replace(def,a,b);
 execute def;
 select pg_get_functiondef('private.ricezione_autonoma_costo_diretto(uuid,uuid)'::regprocedure) into def;
 a:=$old$   and not exists(select 1 from public.ricezione_autonoma_ddt_quote z where z.company_id=p_company and z.ricezione_id=p_ricezione)$old$;
 if position(a in def)=0 then raise exception 'Costo diretto diverso dalla versione attesa'; end if;
 execute replace(def,a,'   -- FATTURA_DDT_SUCCESSIVO_V1: la quota DDT è solo documentale');
end $patch$;
