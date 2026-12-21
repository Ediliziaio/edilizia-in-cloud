-- Una transazione con il ruolo dell'utente, comprese le riletture RLS.
set local lock_timeout='3s';
create or replace function public.mcp_commessa_completa(
 p_ordine jsonb, p_righe jsonb, p_rate jsonb, p_fasi jsonb, p_request uuid
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 u uuid := auth.uid();
 c uuid := (p_ordine->>'company_id')::uuid;
 cliente uuid := (p_ordine->>'customer_id')::uuid;
 incaricato uuid := (p_ordine->>'assigned_to')::uuid;
 codice text := p_ordine->>'order_code';
 netto numeric := (p_ordine->>'total_amount')::numeric;
 iva numeric := (p_ordine->>'vat_rate')::numeric;
 n integer := jsonb_array_length(p_rate);
 ordine jsonb;
 righe jsonb;
 rate jsonb;
 fasi jsonb;
 esito jsonb;
 nuovo uuid;
begin
 if u is null or c is null or c is distinct from public.get_effective_company_id()
 then raise exception 'Commessa non autorizzata' using errcode='42501'; end if;
 if nullif(btrim(codice),'') is null then raise exception 'Codice mancante'; end if;
 -- Se una richiesta aspetta il codice, ricontrollare i diritti dopo l'attesa.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(c::text||':mcp-codice:'||lower(codice),0));
 if public.utente_bloccato() is not false or public.utente_e_cliente_esterno() is not false
    or public.utente_sola_lettura(c) is not false
    or public.has_permission_for_company(u,'can_view_orders',c) is not true
    or public.has_permission_for_company(u,'can_edit_orders',c) is not true
    or (public.e_amministratore_di(c) is not true and exists(
        select from public.staff_permissions where company_id=c and user_id=u
         and (only_my_warehouse or only_assigned)))
    or (public.e_amministratore_di(c) is not true and
        public.has_permission_for_company(u,'can_view_order_amounts',c) is not true)
    or (incaricato is not null and incaricato<>u)
    or public.has_role(cliente,'customer'::public.app_role) is not true
    or not exists(select from public.profiles where id=cliente and company_id=c and deleted_at is null)
 then raise exception 'Commessa non autorizzata' using errcode='42501'; end if;

 if p_request is null
    or nullif(btrim(p_ordine->>'description'),'') is null
    or (netto between 0.01 and 99999999.99 and netto=round(netto,2)
       and iva between 0 and 100 and iva=round(iva,2)
       and jsonb_array_length(p_righe) between 1 and 100
       and n between 1 and 3 and jsonb_array_length(p_fasi) between 1 and 60) is not true
 then raise exception 'Piano incompleto'; end if;

 -- Ricostruzione esplicita. Nessun movimento, pagamento o campo libero aggiuntivo.
 select jsonb_agg(jsonb_build_object('position',i-1,'name',r->>'name',
    'quantity',(r->>'quantity')::numeric,'unit_price',(r->>'unit_price')::numeric,
    'vat_rate',iva,'unita_misura',r->>'unita_misura','status','da_ordinare') order by i)
 into righe from jsonb_array_elements(p_righe) with ordinality t(r,i)
 where nullif(btrim(r->>'name'),'') is not null and nullif(btrim(r->>'unita_misura'),'') is not null
    and (r->>'quantity')::numeric between 0.0001 and 1000000
    and (r->>'unit_price')::numeric between 0 and 99999999.99
    and round((r->>'unit_price')::numeric,2)=(r->>'unit_price')::numeric;
 select jsonb_agg(jsonb_build_object('position',i-1,'label',r->>'label',
    'amount',(r->>'amount')::numeric,'type',case when i=n then 'balance' else 'deposit' end,
    'expected_date',(r->>'expected_date')::date,'trigger_evento','data_fissa',
    'giorni_preavviso',7,'is_paid',false) order by i)
 into rate from jsonb_array_elements(p_rate) with ordinality t(r,i)
 where nullif(btrim(r->>'label'),'') is not null and (r->>'amount')::numeric>0
    and (r->>'amount')::numeric=round((r->>'amount')::numeric,2)
    and coalesce((r->>'is_paid')::boolean,false)=false and r->>'paid_date' is null;
 select jsonb_agg(jsonb_build_object('nome',r->>'nome','data_inizio',(r->>'data_inizio')::date,
    'data_fine',(r->>'data_fine')::date) order by i)
 into fasi from jsonb_array_elements(p_fasi) with ordinality t(r,i)
 where length(btrim(r->>'nome')) between 1 and 160 and
   ((r->>'data_inizio' is null and r->>'data_fine' is null)
     or (r->>'data_inizio')::date<=(r->>'data_fine')::date);
 if jsonb_array_length(righe) is distinct from jsonb_array_length(p_righe)
    or jsonb_array_length(rate) is distinct from n
    or jsonb_array_length(fasi) is distinct from jsonb_array_length(p_fasi)
    or (select sum(round((r->>'quantity')::numeric*(r->>'unit_price')::numeric,2))
         from jsonb_array_elements(righe) r) is distinct from netto
    or (select sum((r->>'amount')::numeric) from jsonb_array_elements(rate) r)
         is distinct from round(netto*(1+iva/100),2)
 then raise exception 'Righe, rate o fasi incoerenti'; end if;

 if codice is distinct from public.prossimo_numero_commessa(c)
    or (p_ordine->>'current_status_id')::uuid is distinct from
      (select id from public.order_statuses where company_id=c
       order by is_default desc nulls last,position,created_at,id limit 1)
 then raise exception 'Anteprima superata'; end if;
 ordine := jsonb_build_object('company_id',c,'customer_id',cliente,'description',p_ordine->>'description',
   'order_code',codice,'work_address',p_ordine->>'work_address','assigned_to',incaricato,
   'current_status_id',p_ordine->>'current_status_id','total_amount',netto,'vat_rate',iva,
   'payment_type','standard','creation_request_id',p_request,
   'deposit_amount',case when n>1 then (rate->0->>'amount')::numeric else 0 end,
   'deposit_2_amount',case when n>2 then (rate->1->>'amount')::numeric else 0 end,
   'balance_amount',(rate->-1->>'amount')::numeric,
   'deposit_expected_date',case when n>1 then rate->0->>'expected_date' end,
   'deposit_2_expected_date',case when n>2 then rate->1->>'expected_date' end,
   'balance_expected_date',rate->-1->>'expected_date');
 esito := public.create_order_atomic(ordine,righe,null,u,rate);
 nuovo := (esito->>'id')::uuid;
 if nuovo is null or coalesce((esito->>'gia_creata')::boolean,false)
    or not exists(select from public.orders_visibili where id=nuovo and company_id=c and customer_id=cliente
      and created_by=u and assigned_to is not distinct from incaricato and order_code=codice
      and total_amount=netto and vat_rate=iva and deleted_at is null)
 then raise exception 'Commessa non verificata'; end if;
 if public.aggiungi_fasi_commessa(nuovo,fasi) is distinct from jsonb_array_length(fasi)
 then raise exception 'Fasi non applicate'; end if;
 if (select jsonb_agg(jsonb_build_object('position',position,'name',name,'quantity',quantity,
      'unit_price',unit_price,'vat_rate',vat_rate,'unita_misura',unita_misura,'status',status) order by position)
       from public.order_items where order_id=nuovo) is distinct from righe
   or (select jsonb_agg(jsonb_build_object('position',position,'label',label,'amount',amount,'type',type,
       'expected_date',expected_date,'trigger_evento',trigger_evento,'giorni_preavviso',giorni_preavviso,
       'is_paid',is_paid) order by position) from public.order_installments_visibili where order_id=nuovo) is distinct from rate
   or (select jsonb_agg(jsonb_build_object('nome',name,'data_inizio',start_date,'data_fine',end_date)
       order by position) from public.order_work_phases_visibili where company_id=c and order_id=nuovo) is distinct from fasi
 then raise exception 'Rilettura del piano non conforme'; end if;
 return jsonb_build_object('id',nuovo,'verificata',true);
end $$;
revoke all on function public.mcp_commessa_completa(jsonb,jsonb,jsonb,jsonb,uuid) from public,anon;
grant execute on function public.mcp_commessa_completa(jsonb,jsonb,jsonb,jsonb,uuid) to authenticated;
notify pgrst,'reload schema';
