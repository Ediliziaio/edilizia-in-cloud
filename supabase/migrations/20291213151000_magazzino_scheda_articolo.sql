-- Un solo commit per la scheda manuale, con le policy del chiamante.
-- L'id della bozza è la PK dell'articolo. Un retry non può creare altri effetti.
create or replace function public.warehouse_salva_scheda_articolo(
  p_company_id uuid, p_id uuid, p_articolo jsonb, p_costo jsonb default null, p_vista jsonb default null
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  a public.warehouse_stock%rowtype;
  precedente public.warehouse_stock%rowtype;
  differenza numeric;
  data_pagamento date;
  minimo numeric := (p_articolo->>'min_stock_level')::numeric;
begin
  if auth.uid() is null or p_company_id is null or public.user_can_access_company(p_company_id) is not true
     or public.has_permission_for_company(auth.uid(),'can_edit_warehouse',p_company_id) is not true then
    raise exception 'Magazzino non modificabile' using errcode='42501';
  end if;
  if p_id is null or jsonb_typeof(p_articolo) is distinct from 'object'
     or minimo is null or minimo < 0 or minimo <> trunc(minimo) or minimo > 2147483647 then
    raise exception 'Verifica i dati e inserisci una soglia minima intera.' using errcode='22023';
  end if;
  a := jsonb_populate_record(null::public.warehouse_stock,p_articolo);
  if p_vista is not null then
    if p_costo is not null then raise exception 'Il costo iniziale è consentito solo alla creazione.' using errcode='22023'; end if;
    select * into precedente from public.warehouse_stock
      where company_id=p_company_id and id=p_id for update;
    if not found then raise exception 'Articolo non disponibile.' using errcode='42501'; end if;
    if precedente.updated_at is distinct from (p_vista->>'updated_at')::timestamptz
      or precedente.quantity is distinct from (p_vista->>'quantity')::numeric then
      raise exception 'La scheda è cambiata nel frattempo. Riaprila prima di correggere la giacenza.' using errcode='PT409';
    end if;
    a.warehouse_id := precedente.warehouse_id;
    a.unita_misura := precedente.unita_misura;
    a.tracking_mode := coalesce(a.tracking_mode,precedente.tracking_mode);
    if a.quantity < precedente.quantity and a.quantity < coalesce(precedente.quantity_reserved,0) then
      raise exception 'La rettifica supera la disponibilità libera. Verifica gli impegni.' using errcode='PT409';
    end if;
  end if;
  a.name := btrim(a.name);
  a.unita_misura := coalesce(nullif(btrim(a.unita_misura),''),'pz');
  if nullif(a.name,'') is null or a.quantity is null or a.quantity < 0 or a.quantity >= 'Infinity'::numeric
     or a.unit_cost is null or a.unit_cost < 0 or a.unit_cost >= 'Infinity'::numeric
     or a.vat_rate is null or a.vat_rate not between 0 and 100
     or (a.quantity <> trunc(a.quantity) and (a.tracking_mode='serialized' or precedente.tracking_mode='serialized' or lower(a.unita_misura) in ('pz','nr','cad','pezzi','pezzo'))) then
    raise exception 'Verifica nome, quantità, prezzo e IVA.' using errcode='22023';
  end if;
  if (a.unit_cost > 0 or p_costo is not null) and
     public.has_permission_for_company(auth.uid(),'can_view_costs',p_company_id) is not true then
    raise exception 'Costo non autorizzato' using errcode='42501';
  end if;
  if (a.warehouse_id is not null and not exists(select from public.warehouses w where w.id=a.warehouse_id and w.company_id=p_company_id and w.is_active))
     or (a.supplier_id is not null and not exists(select from public.suppliers s where s.id=a.supplier_id and s.company_id=p_company_id))
     or (a.section_id is not null and not exists(select from public.warehouse_sections s where s.id=a.section_id and s.company_id=p_company_id and (s.warehouse_id is null or s.warehouse_id=a.warehouse_id))) then
    raise exception 'Verifica magazzino, zona e fornitore.' using errcode='42501';
  end if;
  if p_vista is null then
    insert into public.warehouse_stock(id,company_id,warehouse_id,name,description,quantity,unita_misura,unit_cost,vat_rate,
      supplier_id,section_id,min_stock_level,barcode,internal_code,tracking_mode,requires_warranty,default_warranty_months)
    values(p_id,p_company_id,a.warehouse_id,a.name,a.description,a.quantity,a.unita_misura,a.unit_cost,a.vat_rate,
      a.supplier_id,a.section_id,minimo,a.barcode,a.internal_code,coalesce(a.tracking_mode,'fungible'),coalesce(a.requires_warranty,false),a.default_warranty_months)
    on conflict (id) do nothing;
    if not found then
      raise exception 'Articolo già registrato. Ricarica il magazzino prima di riprovare.' using errcode='PT409';
    end if;
    differenza := a.quantity;
  else
    differenza := a.quantity - precedente.quantity;
    update public.warehouse_stock set
      name=a.name,description=a.description,quantity=a.quantity,
      unit_cost=case when public.has_permission_for_company(auth.uid(),'can_view_costs',p_company_id) then a.unit_cost else precedente.unit_cost end,
      vat_rate=case when public.has_permission_for_company(auth.uid(),'can_view_costs',p_company_id) then a.vat_rate else precedente.vat_rate end,
      supplier_id=a.supplier_id,section_id=a.section_id,min_stock_level=minimo,
      barcode=a.barcode,internal_code=a.internal_code,tracking_mode=coalesce(a.tracking_mode,precedente.tracking_mode),
      requires_warranty=coalesce(a.requires_warranty,precedente.requires_warranty),default_warranty_months=a.default_warranty_months,
      updated_at=clock_timestamp()
    where id=p_id and company_id=p_company_id;
    if not found then raise exception 'Articolo non modificabile.' using errcode='42501'; end if;
  end if;
  -- Il trigger differito verifica se esiste già un movimento. Registrarlo qui
  -- conserva le frazioni e propaga eventuali errori a tutta la transazione.
  if differenza <> 0 then
    insert into public.warehouse_movements(stock_item_id,movement_type,quantity,notes,performed_by,company_id,warehouse_id)
    values(p_id,case when differenza>0 then 'carico' else 'scarico' end,abs(differenza),
      case when p_vista is null then 'Giacenza iniziale da scheda articolo'
        else 'Rettifica da scheda articolo da '||precedente.quantity||' a '||a.quantity end,
      auth.uid(),p_company_id,a.warehouse_id);
    if not found then raise exception 'Movimento non confermato'; end if;
  end if;
  if p_costo is not null then
    data_pagamento := (p_costo->>'paid_date')::date;
    if data_pagamento is null or a.quantity*a.unit_cost <= 0 then
      raise exception 'Indica quantità, prezzo e data di pagamento.' using errcode='22023';
    end if;
    insert into public.company_costs(company_id,name,cost_type,amount,vat_rate,supplier_id,due_date,is_paid,paid_date,category,recurrence)
    values(p_company_id,a.name||' (acquisto magazzino)','variable',a.quantity*a.unit_cost,a.vat_rate,a.supplier_id,
      data_pagamento,true,data_pagamento,coalesce(nullif(btrim(p_costo->>'category'),''),'Magazzino'),'once');
    if not found then raise exception 'Costo non confermato'; end if;
  end if;
  return p_id;
end $$;
revoke all on function public.warehouse_salva_scheda_articolo(uuid,uuid,jsonb,jsonb,jsonb) from public,anon;
grant execute on function public.warehouse_salva_scheda_articolo(uuid,uuid,jsonb,jsonb,jsonb) to authenticated;
