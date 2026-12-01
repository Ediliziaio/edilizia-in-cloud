-- Proposta locale: ricerca limitata alle ricezioni di questa azienda, dello
-- stesso fornitore e dei soli depositi accessibili, massimo 25 per pagina.
create or replace function public.fattura_ricezioni_autonome_candidati(p_fattura uuid,p_riga text,p_dopo uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare f public.fatture_ricevute%rowtype; voce jsonb; n int; maxq numeric; imponibile numeric; residuo numeric; u text; candidato record;
 lista jsonb:='[]'::jsonb; ultima uuid; altra boolean:=false; conta int:=0;
begin
 select * into f from public.fatture_ricevute where id=p_fattura;
 if not found or auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or public.utente_sola_lettura(f.company_id)
  or not coalesce(public.user_can_access_company(f.company_id),false)
  or not coalesce(public.has_permission_for_company(auth.uid(),'can_manage_purchasing',f.company_id) or public.e_super_admin_dentro(f.company_id),false) then
  raise exception 'Non puoi consultare queste ricezioni.' using errcode='42501'; end if;
 perform public.warehouse_access_v2(f.company_id,'can_edit_warehouse');
 -- Non offrire una scrittura se manca la catena economica verificabile.
 if to_regprocedure('public.fattura_collega_ricezione_autonoma(uuid,text,uuid,numeric,uuid,boolean)') is null
  or to_regprocedure('public.fattura_rettifica_ricezione_autonoma(uuid,numeric,text,uuid,text,uuid,boolean)') is null
  or to_regprocedure('private.ricezione_autonoma_costo_diretto(uuid,uuid)') is null
  or to_regprocedure('private.ricezione_autonoma_costo_certo(uuid,uuid)') is null
  or not exists(select 1 from pg_catalog.pg_trigger where tgrelid=to_regclass('public.warehouse_oda_scan_receipts_v3') and tgname='ricezione_unita_snapshot_guardia' and tgenabled in ('O','A'))
  or not coalesce(position('UNITA_RICEZIONE_SNAPSHOT_V1' in pg_get_functiondef(to_regprocedure('public.fattura_collega_ricezione_autonoma(uuid,text,uuid,numeric,uuid,boolean)')))>0,false)
  or not coalesce(position('UNITA_RICEZIONE_SNAPSHOT_V1' in pg_get_functiondef(to_regprocedure('public.fattura_rettifica_ricezione_autonoma(uuid,numeric,text,uuid,text,uuid,boolean)')))>0,false)
  or not coalesce(position('UNITA_RICEZIONE_SNAPSHOT_V1' in pg_get_functiondef(to_regprocedure('public.fattura_ricezione_note_candidati(uuid,uuid,integer)')))>0,false)
  or not coalesce(position('s.unita_snapshot as unit_of_measure' in pg_get_functiondef(to_regprocedure('public.fattura_ricezioni_autonome_candidati(uuid,text,uuid)')))>0,false)
  or to_regprocedure('private.ricezione_autonoma_scarico_incerto(uuid,uuid,timestamptz)') is null
  or not coalesce(position('RICEZIONE_DIRETTA_COSTO_V1' in pg_get_functiondef(to_regprocedure('private.ricezione_autonoma_costo_certo(uuid,uuid)')))>0,false)
  or not coalesce(position('RICEZIONE_AUTONOMA_COSTO_V1' in pg_get_functiondef(to_regprocedure('public.ddt_prezzo_stock(uuid,uuid)')))>0,false)
  or not coalesce(position('ricezione_autonoma_scarico_incerto' in pg_get_viewdef(to_regclass('private.office_order_economics_base'),true))>0,false)
  or not exists(select 1 from pg_catalog.pg_trigger where tgrelid=to_regclass('public.fattura_ricezione_autonoma_quote') and tgname='fattura_ricezione_costo' and tgenabled in ('O','A'))
  or not exists(select 1 from pg_catalog.pg_trigger where tgrelid=to_regclass('public.fattura_ricezione_autonoma_rettifiche') and tgname='fattura_ricezione_rettifica_costo' and tgenabled in ('O','A')) then
  return jsonb_build_object('servizio_pronto',false,'candidati','[]'::jsonb); end if;
 if public.e_nota_credito_ricevuta(f.tipo_documento) or public.e_autofattura_ricevuta(f.tipo_documento) or f.stato in ('rifiutata','scartata','annullata','eliminata')
  or f.fornitore_id is null or jsonb_typeof(f.righe) is distinct from 'array'
  or exists(select 1 from public.fattura_ddt x where x.company_id=f.company_id and x.fattura_ricevuta_id=f.id)
  or exists(select 1 from public.fattura_ddt_quantita x where x.company_id=f.company_id and x.fattura_id=f.id)
  or exists(select 1 from public.ddt_valorizzazioni x where x.company_id=f.company_id and x.fattura_id=f.id) then
  return jsonb_build_object('servizio_pronto',true,'documento_compatibile',false,'candidati','[]'::jsonb); end if;
 select count(*),min(z::text)::jsonb into n,voce from jsonb_array_elements(f.righe) with ordinality t(z,i) where coalesce(z->>'numero_linea',i::text)=p_riga;
 if n<>1 then raise exception 'Riga fattura non disponibile.' using errcode='22023'; end if;
 maxq:=public.fattura_numero(voce->>'quantita'); imponibile:=public.fattura_numero(voce->>'imponibile'); u:=public.fattura_unita(coalesce(voce->>'unita_misura',voce->>'unita',voce->>'um'));
 if maxq is null or maxq<=0 or maxq>1000000000 or imponibile is null or imponibile<0 or imponibile>=1000000000000 or imponibile/maxq>1000000000 or u='' then
  return jsonb_build_object('servizio_pronto',true,'documento_compatibile',false,'candidati','[]'::jsonb); end if;
 select maxq-coalesce(sum(q.quantita-coalesce((select sum(z.quantita) from public.fattura_ricezione_autonoma_rettifiche z where z.company_id=q.company_id and z.quota_id=q.id and z.nota_credito_id is null),0)),0)
 into residuo from public.fattura_ricezione_autonoma_quote q where q.company_id=f.company_id and q.fattura_id=f.id and q.fattura_riga=p_riga;
 for candidato in
  select s.id ricezione_id,s.receipt_date,pi.description,pi.sku,pi.unit_of_measure,po.oda_number,
    s.quantity_received-coalesce((select sum(q.quantita-coalesce((select sum(z.quantita) from public.fattura_ricezione_autonoma_rettifiche z where z.company_id=q.company_id and z.quota_id=q.id),0))
      from public.fattura_ricezione_autonoma_quote q where q.company_id=s.company_id and q.ricezione_id=s.id),0) residuo_ricezione,
    (public.fattura_unita(pi.unit_of_measure)=u) compatibile,
    not exists(select 1 from public.ricezione_autonoma_ddt_quote z where z.company_id=f.company_id and z.ricezione_id=s.id) puo_collegare,
    coalesce((select jsonb_agg(jsonb_build_object('quota_id',q.id,'quantita',q.quantita,'residuo',q.quantita-coalesce((select sum(z.quantita) from public.fattura_ricezione_autonoma_rettifiche z where z.company_id=q.company_id and z.quota_id=q.id),0),'prezzo_unitario',q.prezzo_unitario,'created_at',q.created_at,
       'rettifiche',coalesce((select jsonb_agg(jsonb_build_object('quantita',z.quantita,'motivo',z.motivo,'created_at',z.created_at,'nota_credito_id',z.nota_credito_id,'nota_credito_riga',z.nota_credito_riga,'nota_numero',(select fr.numero_fattura from public.fatture_ricevute fr where fr.id=z.nota_credito_id and fr.company_id=q.company_id)) order by z.created_at,z.id) from public.fattura_ricezione_autonoma_rettifiche z where z.company_id=q.company_id and z.quota_id=q.id),'[]'::jsonb)) order by q.created_at,q.id)
      from public.fattura_ricezione_autonoma_quote q where q.company_id=f.company_id and q.fattura_id=f.id and q.fattura_riga=p_riga and q.ricezione_id=s.id),'[]'::jsonb) quote
  from public.warehouse_oda_scan_receipts_v3 s
  join public.purchase_orders po on po.id=s.purchase_order_id and po.company_id=f.company_id and po.supplier_id=f.fornitore_id
  join public.purchase_order_items pi on pi.id=s.purchase_order_item_id and pi.company_id=f.company_id and pi.purchase_order_id=po.id
  join public.warehouse_movements m on m.id=s.movimento_id and m.company_id=f.company_id and m.movement_type='carico' and m.stock_item_id=pi.stock_item_id and m.warehouse_id=s.warehouse_id and m.quantity=s.quantity_received
  where s.company_id=f.company_id and s.request_id is not null and s.ddt_ricezione_id is null and s.warehouse_id is not null
    and coalesce(public.warehouse_location_allowed_v3(f.company_id,s.warehouse_id),false)
    and (not exists(select 1 from public.ricezione_autonoma_ddt_quote z where z.company_id=f.company_id and z.ricezione_id=s.id)
      or exists(select 1 from public.fattura_ricezione_autonoma_quote fq where fq.company_id=f.company_id and fq.fattura_id=f.id and fq.fattura_riga=p_riga and fq.ricezione_id=s.id))
    and (p_dopo is null or s.id>p_dopo)
  order by s.id limit 26
 loop
  if conta=25 then altra:=true; exit; end if;
  lista:=lista||jsonb_build_array(to_jsonb(candidato)); conta:=conta+1; ultima:=candidato.ricezione_id;
 end loop;
 return jsonb_build_object('servizio_pronto',true,'documento_compatibile',true,'riga',jsonb_build_object('numero',p_riga,'descrizione',voce->>'descrizione','codice',voce->>'codice_articolo','unita',u,'quantita',maxq,'residuo',greatest(residuo,0),'prezzo_unitario',imponibile/maxq),
  'candidati',lista,'altra_pagina',altra,'dopo',ultima);
end $$;
revoke all on function public.fattura_ricezioni_autonome_candidati(uuid,text,uuid) from public,anon;
grant execute on function public.fattura_ricezioni_autonome_candidati(uuid,text,uuid) to authenticated;
