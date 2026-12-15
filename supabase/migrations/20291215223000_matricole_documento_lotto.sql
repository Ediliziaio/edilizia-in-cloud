-- Lo stesso contratto alimenta anteprima e conferma. La ricezione e la
-- documentazione usano le procedure del gestionale in un'unica transazione.
create or replace function private.magazzino_matricole_documento(
 p_company uuid,p_azione text,p_dati jsonb,p_request uuid,p_versione text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 attore uuid:=auth.uid();
 b public.ddt_ricezione%rowtype;
 r public.ddt_righe%rowtype;
 o public.purchase_orders%rowtype;
 i public.purchase_order_items%rowtype;
 s public.warehouse_stock%rowtype;
 l public.stock_lotti%rowtype;
 wh uuid;
 stock uuid;
 sn jsonb:=p_dati->'matricole';
 n int;
 disponibili int;
 residuo numeric;
 arrivo date;
 codice text;
 scadenza date;
 chiave uuid:=gen_random_uuid();
 ricezione uuid;
 esito jsonb;
 proposta jsonb;
 versione text;
begin
 if attore is null or p_company is null or public.user_can_access_company(p_company) is not true
  or public.utente_bloccato() is not false or public.utente_e_cliente_esterno() is true
  or public.utente_sola_lettura(p_company) is not false
  or public.has_permission_for_company(attore,'can_view_warehouse',p_company) is not true
  or private.commercial_rpc_restricted(p_company,array[p_company]) is not false
  or exists(select from public.staff_permissions where company_id=p_company and user_id=attore and (only_assigned or only_my_warehouse))
 then raise insufficient_privilege; end if;
 perform private.commercial_rpc_assert_legacy(p_company,array[p_company]);
 perform public.warehouse_access_v2(p_company,'can_edit_warehouse');
 if p_azione is null or p_azione not in ('ricevi_ddt','crea_lotto','assegna_lotto')
  or jsonb_typeof(p_dati) is distinct from 'object' or (p_request is null)<>(p_versione is null)
 then raise exception 'Richiesta non valida' using errcode='22023'; end if;
 if p_azione='ricevi_ddt' and (
  public.has_permission_for_company(attore,'can_view_orders',p_company) is not true
  or public.has_permission_for_company(attore,'can_edit_orders',p_company) is not true
  or public.has_permission_for_company(attore,'can_manage_purchasing',p_company) is not true
 ) then raise insufficient_privilege; end if;
 if jsonb_typeof(sn) is distinct from 'array' or jsonb_array_length(sn) not between 1 and 100 then
  raise exception 'Indica da una a cento matricole' using errcode='22023';
 end if;
 n:=jsonb_array_length(sn);
 if (select count(distinct upper(v#>>'{}')) from jsonb_array_elements(sn) t(v)
     where jsonb_typeof(v)='string' and length(v#>>'{}') between 1 and 160 and btrim(v#>>'{}')=v#>>'{}')<>n
 then raise exception 'Controlla le matricole' using errcode='22023'; end if;
 if p_request is not null then
  esito:=public.warehouse_claim_v2(p_company,p_request,'matricole-'||p_azione,jsonb_build_array(p_dati,p_versione));
  if esito is not null then return esito; end if;
 end if;

 if p_azione='ricevi_ddt' then
  select * into b from public.ddt_ricezione where company_id=p_company and id=(p_dati->>'ddt_id')::uuid for update;
  if not found or b.warehouse_id is null or b.supplier_id is null or b.destinazione is distinct from 'magazzino'
   or b.has_damages or b.caricata_a_magazzino_at is not null
   or coalesce(b.stato,'') not in ('atteso','attesa','parziale','ricevuto','registrato')
  then raise exception 'Bolla non disponibile' using errcode='PT409'; end if;
  wh:=b.warehouse_id;
  perform public.warehouse_location_access_v3(p_company,wh);
  select * into o from public.purchase_orders where id=b.purchase_order_id and company_id=p_company for update;
  if not found or o.supplier_id is distinct from b.supplier_id or o.delivery_warehouse_id is distinct from wh
   or coalesce(o.status,'') not in ('inviato','confermato','parziale')
   or (b.order_id is not null and b.order_id is distinct from o.order_id)
  then raise exception 'Ordine non compatibile' using errcode='PT409'; end if;
  select * into r from public.ddt_righe where id=(p_dati->>'riga_id')::uuid and ddt_ricezione_id=b.id and company_id=p_company for update;
  if not found or r.movimento_id is not null or r.arrivo_registrato_il is not null or r.quantita is null
   or exists(select from public.ddt_consegne where company_id=p_company and riga_id=r.id)
  then raise exception 'Verifica i carichi già registrati' using errcode='PT409'; end if;
  select * into i from public.purchase_order_items where company_id=p_company and purchase_order_id=o.id and id=r.purchase_order_item_id for update;
  if not found or i.stock_item_id is null or (r.stock_item_id is not null and r.stock_item_id<>i.stock_item_id)
   or (i.warehouse_id is not null and i.warehouse_id<>wh) or i.ripartito or i.misura_tipo is not null
   or coalesce(to_jsonb(i.destinazioni_previste),'null'::jsonb) not in ('null'::jsonb,'[]'::jsonb)
   or (i.sku<>'' and r.codice_articolo<>'' and i.sku<>r.codice_articolo)
   or coalesce(i.quantity,0)-coalesce(i.quantity_received,0)<n
   or coalesce(public.ddt_unita(r.unita_misura),'')='' or public.ddt_unita(r.unita_misura) is distinct from public.ddt_unita(i.unit_of_measure)
  then raise exception 'Controlla riga ordine, unità e residui' using errcode='PT409'; end if;
  if exists(select from public.warehouse_oda_scan_receipts_v3 x where x.company_id=p_company
   and x.purchase_order_item_id=i.id and x.request_id is not null and x.ddt_ricezione_id is null
   and x.quantity_received>(select coalesce(sum(z.quantita),0) from public.ricezione_autonoma_ddt_quote z where z.company_id=p_company and z.ricezione_id=x.id))
  then raise exception 'Verifica prima le ricezioni senza documento' using errcode='PT409'; end if;
  stock:=i.stock_item_id;
  arrivo:=(p_dati->>'data_ricezione')::date;
  select r.quantita-coalesce(sum(z.quantita),0) into residuo from public.ricezione_autonoma_ddt_quote z where z.company_id=p_company and z.ddt_riga_id=r.id;
  if arrivo is null or not isfinite(arrivo) or arrivo>current_date or residuo<n then raise exception 'Data o residuo non validi' using errcode='22023'; end if;
  proposta:=jsonb_build_object('ddt_id',b.id,'numero_ddt',b.numero_ddt,'riga_id',r.id,'descrizione_bolla',r.descrizione,
   'ordine_id',o.id,'numero_ordine',o.oda_number,'fornitore_id',o.supplier_id,'riga_ordine_id',i.id,'data_ricezione',arrivo,
   'residuo_ddt_dopo',residuo-n,'residuo_ordine_dopo',i.quantity-coalesce(i.quantity_received,0)-n);
 else
  stock:=(p_dati->>'articolo_id')::uuid;
  select warehouse_id into wh from public.warehouse_stock where company_id=p_company and id=stock;
  if wh is null then raise insufficient_privilege; end if;
  perform public.warehouse_location_access_v3(p_company,wh);
  proposta:='{}'::jsonb;
 end if;
 select * into s from public.warehouse_stock where id=stock and company_id=p_company and warehouse_id=wh for update;
 if not found or s.tracking_mode is distinct from 'serialized'
  or not exists(select from public.warehouses where id=wh and company_id=p_company and is_active)
 then raise exception 'Articolo serializzato non disponibile' using errcode='PT409'; end if;
 proposta:=proposta||jsonb_build_object('articolo_id',s.id,'articolo',s.name,'magazzino_id',wh,'matricole',sn,'quantita',n);
 if p_azione='ricevi_ddt' then
  if public.ddt_unita(s.unita_misura) is distinct from public.ddt_unita(i.unit_of_measure)
   or exists(select from public.stock_units u where u.company_id=p_company and u.serial_number in (select jsonb_array_elements_text(sn)))
  then raise exception 'Unità diverse o matricola già registrata' using errcode='PT409'; end if;
 else
  perform id from public.stock_units u where u.company_id=p_company and u.stock_item_id=stock and u.warehouse_id=wh
   and u.serial_number in (select jsonb_array_elements_text(sn)) order by id for update;
  select count(distinct u.serial_number) into disponibili from public.stock_units u where u.company_id=p_company and u.stock_item_id=stock
   and u.warehouse_id=wh and u.lotto_id is null and u.serial_number in (select jsonb_array_elements_text(sn));
  if disponibili<>n then raise exception 'Matricole assenti o già assegnate' using errcode='PT409'; end if;
  if p_azione='crea_lotto' then
   codice:=btrim(p_dati->>'codice_lotto');
   scadenza:=(p_dati->>'scadenza')::date;
   if coalesce(length(codice),0) not between 1 and 100 or not isfinite(scadenza) then raise exception 'Codice o scadenza non validi' using errcode='22023'; end if;
   perform pg_advisory_xact_lock(hashtextextended(p_company::text||upper(codice),0));
   if exists(select from public.stock_lotti where company_id=p_company and upper(btrim(codice_lotto))=upper(codice))
   then raise exception 'Codice lotto esistente' using errcode='PT409'; end if;
   proposta:=proposta||jsonb_build_object('codice_lotto',codice,'scadenza',scadenza);
  else
   select * into l from public.stock_lotti where company_id=p_company and id=(p_dati->>'lotto_id')::uuid for update;
   if not found or l.stock_item_id is distinct from stock or l.warehouse_id is distinct from wh
   then raise exception 'Lotto non compatibile' using errcode='PT409'; end if;
   select count(*) into disponibili from public.stock_units where company_id=p_company and lotto_id=l.id;
   if disponibili+n>l.quantita then raise exception 'Quantità dichiarata del lotto superata' using errcode='PT409'; end if;
   proposta:=proposta||jsonb_build_object('lotto_id',l.id,'codice_lotto',l.codice_lotto,'scadenza',l.data_scadenza,'gia_associate',disponibili,'dichiarate',l.quantita);
  end if;
 end if;

 versione:=md5(jsonb_build_array(p_azione,proposta,r.updated_at,i.updated_at,s.unita_misura)::text);
 if p_request is null then return proposta||jsonb_build_object('versione',versione); end if;
 if versione<>p_versione then raise exception 'Anteprima superata' using errcode='PT409'; end if;
 if p_azione='ricevi_ddt' then
  esito:=public.warehouse_receive_oda_autonoma(o.id,wh,jsonb_build_array(jsonb_build_object(
   'oda_item_id',i.id,'stock_item_id',stock,'quantity',n,'expected_received',coalesce(i.quantity_received,0),'serial_numbers',sn)),arrivo,chiave,null);
  if (esito->>'created_units')::int is distinct from n or (esito->>'shipped_items')::int is distinct from 1 then raise exception 'Carico incompleto'; end if;
  select id into strict ricezione from public.warehouse_oda_scan_receipts_v3 where company_id=p_company and request_id=chiave and purchase_order_item_id=i.id;
  esito:=public.ricezione_autonoma_collega_ddt(b.id,r.id,ricezione,n,residuo,n,gen_random_uuid());
  if esito->>'collegamento_id' is null then raise exception 'Bolla non collegata'; end if;
  -- Il riferimento diretto serve anche al dettaglio della singola unità.
  update public.stock_units set purchase_ddt_ricezione_id=b.id,purchase_date=arrivo
   where company_id=p_company and stock_item_id=stock and warehouse_id=wh
    and purchase_ddt_ricezione_id is null and created_by=attore
    and serial_number in (select jsonb_array_elements_text(sn));
  get diagnostics disponibili=row_count;
  if disponibili<>n then raise exception 'Matricole non collegate alla bolla'; end if;
  esito:=proposta||jsonb_build_object('ricezione_id',ricezione,'collegamento_id',esito->'collegamento_id');
 else
  if p_azione='crea_lotto' then
   insert into public.stock_lotti(company_id,warehouse_id,stock_item_id,codice_lotto,descrizione,quantita,unita_misura,data_scadenza,created_by)
   values(p_company,wh,stock,codice,s.name,n,s.unita_misura,scadenza,attore) returning id into l.id;
  end if;
  update public.stock_units set lotto_id=l.id where company_id=p_company and stock_item_id=stock and warehouse_id=wh
   and lotto_id is null and serial_number in (select jsonb_array_elements_text(sn));
  get diagnostics disponibili=row_count;
  if disponibili<>n then raise exception 'Assegnazione incompleta'; end if;
  esito:=proposta||jsonb_build_object('lotto_id',l.id);
 end if;
 update public.warehouse_operation_requests set response=esito where company_id=p_company and request_id=p_request;
 return esito;
end $$;

create or replace function public.magazzino_matricole_documento(
 p_company uuid,p_azione text,p_dati jsonb,p_request uuid,p_versione text
) returns jsonb language sql security invoker set search_path='' as $$
 select private.magazzino_matricole_documento(p_company,p_azione,p_dati,p_request,p_versione)
$$;
revoke all on function private.magazzino_matricole_documento(uuid,text,jsonb,uuid,text), public.magazzino_matricole_documento(uuid,text,jsonb,uuid,text) from public,anon,authenticated,service_role;
grant execute on function private.magazzino_matricole_documento(uuid,text,jsonb,uuid,text), public.magazzino_matricole_documento(uuid,text,jsonb,uuid,text) to authenticated;
