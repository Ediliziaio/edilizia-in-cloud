-- Preavviso monomagazzino. La consegna effettiva resta nel flusso DDT.
create or replace function public.mcp_preavviso_ddt(
  p_company uuid, p_ordine uuid, p_versione timestamptz, p_numero text, p_data date, p_righe jsonb
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  ordine public.purchase_orders%rowtype;
  voce public.purchase_order_items%rowtype;
  richiesta record;
  righe jsonb := '[]';
  bolla jsonb;
begin
  if auth.uid() is null or p_company is null or p_company is distinct from public.get_effective_company_id()
    or public.utente_sola_lettura(p_company) is not false
    or exists(select from public.staff_permissions where company_id=p_company and user_id=auth.uid()
      and (only_assigned or only_my_warehouse or sola_lettura))
    or not (
      public.has_permission_for_company(auth.uid(),'can_view_orders',p_company) is true and
      public.has_permission_for_company(auth.uid(),'can_edit_orders',p_company) is true and
      public.has_permission_for_company(auth.uid(),'can_view_warehouse',p_company) is true
    ) then raise exception 'Accesso DDT negato' using errcode='42501'; end if;
  p_numero := btrim(p_numero);
  if coalesce(length(p_numero),0) not between 1 and 80 or p_data is null
    or jsonb_typeof(p_righe) is distinct from 'array' or jsonb_array_length(p_righe) not between 1 and 100 then
    raise exception 'Controlla numero, data e righe del DDT';
  end if;
  select * into ordine from public.purchase_orders where id=p_ordine and company_id=p_company for update;
  if not found or p_versione is null or ordine.updated_at is distinct from p_versione
    or ordine.status in ('bozza','annullato') or ordine.supplier_id is null
    or not exists(select 1 from public.warehouses where id=ordine.delivery_warehouse_id and company_id=p_company and is_active) then
    raise exception 'Rileggi l’ordine. Serve un ordine emesso con magazzino di consegna attivo';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_company::text||ordine.supplier_id::text||lower(p_numero),0));
  if exists(select from public.ddt_ricezione where company_id=p_company and supplier_id=ordine.supplier_id
    and lower(btrim(numero_ddt))=lower(p_numero) and extract(year from data_ricezione)=extract(year from p_data)) then
    raise exception 'DDT già presente per questo fornitore e anno';
  end if;
  if (select count(distinct riga_id) from jsonb_to_recordset(p_righe) as r(riga_id uuid))<>jsonb_array_length(p_righe) then
    raise exception 'Righe mancanti o ripetute';
  end if;
  for richiesta in select * from jsonb_to_recordset(p_righe) as r(riga_id uuid,quantita numeric,versione timestamptz) order by riga_id loop
    select * into voce from public.purchase_order_items where company_id=p_company and purchase_order_id=p_ordine and id=richiesta.riga_id for update;
    if not found or richiesta.versione is null or voce.updated_at is distinct from richiesta.versione
      or voce.ripartito or (voce.warehouse_id is not null and voce.warehouse_id<>ordine.delivery_warehouse_id)
      or jsonb_array_length(coalesce(voce.destinazioni_previste,'[]'))>0
      or richiesta.quantita is null or richiesta.quantita<>round(richiesta.quantita,4) or richiesta.quantita<=0 or richiesta.quantita>voce.quantity-coalesce(voce.quantity_received,0) then
      raise exception 'Controlla versione, residuo e destinazione della riga. Per ripartizioni usa il gestionale';
    end if;
    righe := righe || jsonb_build_array(jsonb_build_object('posizione',jsonb_array_length(righe)+1,
      'codice_articolo',voce.sku,'descrizione',voce.description,'unita_misura',voce.unit_of_measure,
      'quantita',richiesta.quantita,'purchase_order_item_id',voce.id,'abbinamento','manuale','origine','manuale'));
  end loop;
  bolla := public.ddt_registra_con_ordini(jsonb_build_object(
    'company_id',p_company,'purchase_order_id',ordine.id,'order_id',ordine.order_id,'supplier_id',ordine.supplier_id,
    'destinazione','magazzino','warehouse_id',ordine.delivery_warehouse_id,'numero_ddt',p_numero,
    'data_ricezione',p_data,'stato','atteso'),righe,array[ordine.id]);
  return (bolla->>'id')::uuid;
end $$;
revoke all on function public.mcp_preavviso_ddt(uuid,uuid,timestamptz,text,date,jsonb) from public,anon;
grant execute on function public.mcp_preavviso_ddt(uuid,uuid,timestamptz,text,date,jsonb) to authenticated;
notify pgrst,'reload schema';
