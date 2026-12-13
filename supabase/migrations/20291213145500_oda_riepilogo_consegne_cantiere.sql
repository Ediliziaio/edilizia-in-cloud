-- Il suffisso delle copie private dipende dal database di origine e si conserva al ripristino.
-- La consegna fisica in commessa non passa dal registro delle scansioni di magazzino.
-- Si attribuisce il valore della sola riga interamente riconciliata con la fattura.
set local lock_timeout='3s';
do $patch$
declare
  f record;
  n integer:=0;
  prima text:='tutte as (select * from dirette union all select * from ddt)';
  dopo text:=$nuovo$in_cantiere as (
    select c.riga_id,c.ddt_id,sum(c.quantita) quantita
    from public.ddt_consegne c
    join public.purchase_order_items i on i.id=c.purchase_order_item_id and i.company_id=c.company_id
    where c.company_id=azienda and i.purchase_order_id=p_oda and c.tipo='ingresso'
      and c.destinazione='cantiere' and public.puo_vedere_commessa(c.order_id)
    group by c.riga_id,c.ddt_id
  ), importi_cantiere as (
    select v.fattura_id,
      sum(case when v.quantita=r.quantita and c.quantita=r.quantita
          then c.quantita*v.prezzo_unitario else 0 end) netto,
      bool_or(v.quantita is distinct from r.quantita or c.quantita is distinct from r.quantita
        or v.prezzo_unitario is null
        or exists(select from public.ddt_consegne z join public.ddt_consegne o on o.id=z.consegna_origine_id
          where z.company_id=azienda and o.company_id=azienda and o.riga_id=c.riga_id and z.tipo='reso')
        or exists(select from public.fattura_ddt_quantita rett join public.fattura_ddt_quantita orig
          on orig.id=rett.rettifica_di and orig.company_id=rett.company_id
          where rett.company_id=azienda and orig.ddt_riga=c.riga_id)) incerta
    from in_cantiere c
    join public.ddt_righe r on r.id=c.riga_id and r.company_id=azienda and r.ddt_ricezione_id=c.ddt_id
    join public.ddt_valorizzazioni v on v.riga_id=c.riga_id and v.ddt_id=c.ddt_id and v.company_id=azienda
    where exists(select from public.fattura_ddt fd where fd.company_id=azienda
      and fd.ddt_ricezione_id=c.ddt_id and fd.fattura_ricevuta_id=v.fattura_id)
    group by v.fattura_id
  ), tutte as (select * from dirette union all select * from ddt union all select * from importi_cantiere)$nuovo$;
begin
  for f in select p.oid,p.prosrc from pg_catalog.pg_proc p
    where p.oid in (to_regprocedure(format('private.commercial_raw_rpc_%s(uuid)',
      (select coalesce(substring(w.prosrc from 'commercial_(?:rls|raw)_rpc_([0-9]+)'), w.oid::text)
       from pg_catalog.pg_proc w where w.oid=to_regprocedure('public.oda_fatture_ricezioni_riepilogo(uuid)')))),
                    to_regprocedure(format('private.commercial_rls_rpc_%s(uuid)',
      (select coalesce(substring(w.prosrc from 'commercial_(?:rls|raw)_rpc_([0-9]+)'), w.oid::text)
       from pg_catalog.pg_proc w where w.oid=to_regprocedure('public.oda_fatture_ricezioni_riepilogo(uuid)')))),
                    to_regprocedure('public.oda_fatture_ricezioni_riepilogo(uuid)'))
      and (p.pronamespace='private'::regnamespace or position('dirette as (' in p.prosrc)>0)
  loop
    n:=n+1;
    if position(dopo in f.prosrc)>0 then continue; end if;
    if position(prima in f.prosrc)=0 or position('puo_vedere_documenti_fornitore' in f.prosrc)=0 then
      raise exception 'Riepilogo ordini non riconosciuto';
    end if;
    execute replace(pg_catalog.pg_get_functiondef(f.oid),prima,dopo);
  end loop;
  if n=0 then raise exception 'Riepilogo ordini mancante'; end if;
end $patch$;
