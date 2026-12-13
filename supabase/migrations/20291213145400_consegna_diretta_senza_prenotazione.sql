-- Il suffisso delle copie private dipende dal database di origine e si conserva al ripristino.
-- Lo stato "received" implica una prenotazione totale se manca la quantità esplicita.
-- Le consegne dirette non devono acquisire né rilasciare una prenotazione centrale.
set local lock_timeout='3s';
do $patch$
declare
  f record;
  n integer:=0;
  prima text:=$a$quantity_received=coalesce(quantity_received,0)+segno*q,last_goods_receipt_date=now(),fulfillment_status=case when coalesce(quantity_received,0)+segno*q>=coalesce(quantity,0) then 'received' else 'not_started' end,updated_at=now() where id=v_oi;$a$;
  dopo text:=$b$quantity_received=coalesce(quantity_received,0)+segno*q,last_goods_receipt_date=now(),
    warehouse_reserved_quantity=case when stock_item_id is null then warehouse_reserved_quantity
      when public.fulfillment_status_holds_reserve(fulfillment_status) then coalesce(warehouse_reserved_quantity,quantity,0)
      else 0 end,
    fulfillment_status=case
      when stock_item_id is not null and public.fulfillment_status_holds_reserve(fulfillment_status)
        and coalesce(warehouse_reserved_quantity,quantity,0)>0 then fulfillment_status
      when coalesce(quantity_received,0)+segno*q>=coalesce(quantity,0) then 'received' else 'not_started' end,
    updated_at=now() where id=v_oi;$b$;
begin
  for f in select p.oid,p.prosrc from pg_catalog.pg_proc p
    where p.oid in (to_regprocedure(format('private.commercial_raw_rpc_%s(uuid,uuid,jsonb)',
      (select coalesce(substring(w.prosrc from 'commercial_(?:rls|raw)_rpc_([0-9]+)'), w.oid::text)
       from pg_catalog.pg_proc w where w.oid=to_regprocedure('public.ddt_conferma_consegna(uuid,uuid,jsonb)')))),
                    to_regprocedure(format('private.commercial_rls_rpc_%s(uuid,uuid,jsonb)',
      (select coalesce(substring(w.prosrc from 'commercial_(?:rls|raw)_rpc_([0-9]+)'), w.oid::text)
       from pg_catalog.pg_proc w where w.oid=to_regprocedure('public.ddt_conferma_consegna(uuid,uuid,jsonb)')))),
                    to_regprocedure('public.ddt_conferma_consegna(uuid,uuid,jsonb)'))
      and (p.pronamespace='private'::regnamespace or position('ddt_riga_origine_id' in p.prosrc)>0)
  loop
    n:=n+1;
    if position(dopo in f.prosrc)>0 then continue; end if;
    if position('Il reso supera i materiali ricevuti in cantiere' in f.prosrc)=0
       or array_length(string_to_array(f.prosrc,prima),1) is distinct from 2 then
      raise exception 'Aggiornamento delle consegne dirette non riconosciuto';
    end if;
    execute replace(pg_catalog.pg_get_functiondef(f.oid),prima,dopo);
  end loop;
  if n=0 then raise exception 'Procedura di consegna assente'; end if;
end $patch$;
