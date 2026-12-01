-- Proposta locale: prezzo della ricezione autonoma solo se ogni quota DDT è
-- completamente valorizzata. Non scrive movimenti, giacenze o fatture.
-- Da integrare nel ricalcolo cronologico, dopo le quote e prima del collaudo.
create schema if not exists private;
create or replace function private.ricezione_autonoma_costo_certo(p_company uuid,p_ricezione uuid)
returns numeric language sql stable security definer set search_path='' as $$
 with rec as (
  select r.* from public.warehouse_oda_scan_receipts_v3 r
  where r.company_id=p_company and r.id=p_ricezione and r.movimento_id is not null
 ), righe as (
  select q.quantita quota, d.id ddt_id, d.quantita quantita_ddt,
   (select coalesce(sum(c.quantita),0) from public.fattura_ddt_consumi(p_company,array[d.ddt_ricezione_id],null) c where c.riga_id=d.id) fatturata,
   (select coalesce(sum(c.quantita),0) from public.fattura_ddt_consumi(p_company,array[d.ddt_ricezione_id],null) c
    join public.ddt_valorizzazioni v on v.company_id=p_company and v.riga_id=c.riga_id and v.fattura_id=c.fattura_id
    where c.riga_id=d.id and v.prezzo_unitario is not null and v.prezzo_unitario>=0) valorizzata,
   (select sum(c.quantita*v.prezzo_unitario)/nullif(sum(c.quantita),0) from public.fattura_ddt_consumi(p_company,array[d.ddt_ricezione_id],null) c
    join public.ddt_valorizzazioni v on v.company_id=p_company and v.riga_id=c.riga_id and v.fattura_id=c.fattura_id
    where c.riga_id=d.id and v.prezzo_unitario is not null and v.prezzo_unitario>=0) prezzo,
   exists(select 1 from public.fattura_ddt_quantita storno join public.fattura_ddt_quantita orig on orig.id=storno.rettifica_di and orig.company_id=storno.company_id
    where storno.company_id=p_company and orig.ddt_riga=d.id) ha_storno
  from public.ricezione_autonoma_ddt_quote q
  join public.ddt_righe d on d.id=q.ddt_riga_id and d.company_id=q.company_id
  where q.company_id=p_company and q.ricezione_id=p_ricezione
 )
 select case when count(*)>0 and max(rec.quantity_received)>0
   and abs(sum(righe.quota)-max(rec.quantity_received))<=0.000001
   and bool_and(righe.quantita_ddt>0 and abs(righe.fatturata-righe.quantita_ddt)<=0.000001
     and abs(righe.valorizzata-righe.quantita_ddt)<=0.000001 and righe.prezzo is not null and not righe.ha_storno)
  then sum(righe.quota*righe.prezzo)/sum(righe.quota) else null::numeric end
 from rec cross join righe
$$;
revoke all on function private.ricezione_autonoma_costo_certo(uuid,uuid) from public,anon,authenticated,service_role;
