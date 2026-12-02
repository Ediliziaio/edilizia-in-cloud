-- Lettura del lavoro e del rendiconto nello stesso periodo. Nessuna scrittura aziendale.
create or replace function public.hr_confronto_ore_commessa(p_order_id uuid, p_da date, p_a date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_company uuid;
  v_rights jsonb;
  v_amounts boolean;
  v_work jsonb;
  v_sales jsonb;
  v_cost numeric;
  v_revenue numeric;
  v_iva jsonb;
  v_iva_pct numeric;
begin
  if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() then
    raise exception 'Lettura del personale non consentita' using errcode='42501';
  end if;
  select o.company_id into v_company from public.orders o
    where o.id=p_order_id and o.deleted_at is null and private.office_visible_order(o.id);
  if v_company is null or not public.puo_vedere_persone(v_company)
     or not public.has_permission_for_company(auth.uid(),'can_view_giornale_lavori',v_company) then
    raise exception 'Lettura del personale non consentita' using errcode='42501';
  end if;
  if p_da is null or p_a is null or p_da>p_a or p_a-p_da>366 then
    raise exception 'Scegli un periodo valido di massimo un anno' using errcode='22023';
  end if;
  v_rights:=coalesce(private.office_order_rights(p_order_id),'{}'::jsonb);
  v_amounts:=coalesce((v_rights->>'amounts')::boolean,false);

  with reports as (
    select r.* from public.campo_rapportini r
      where r.company_id=v_company and r.order_id=p_order_id and r.annullato_at is null
        and r.data_lavoro between p_da and p_a and r.stato in ('approvato','inviato')
  ), approved as (
    select r.* from reports r where r.stato='approvato'
  ), snapshots as (
    select r.id,s.value,
      case when s.value->>'ore' ~ '^\d+(\.\d+)?$' then (s.value->>'ore')::numeric end hours,
      case when s.value->>'costo' ~ '^\d+(\.\d+)?$' then (s.value->>'costo')::numeric end cost
    from approved r cross join lateral jsonb_array_elements(
      case when jsonb_typeof(r.presenze_registrate)='array' then r.presenze_registrate else '[]'::jsonb end) s
    where r.costo_registrato_at is not null and s.value->>'employee_id' is not null
  ), declared as (
    select r.id,p->>'employee_id' employee_id,
      sum(case when p->>'ore' ~ '^[0-9]+([.][0-9]+)?$' then (p->>'ore')::numeric end) hours,
      bool_or(not coalesce(p->>'ore' ~ '^[0-9]+([.][0-9]+)?$',false)) invalid
    from approved r cross join lateral jsonb_array_elements(
      case when jsonb_typeof(r.presenze)='array' then r.presenze else '[]'::jsonb end) p
    where p->>'subappaltatore_id' is null group by r.id,p->>'employee_id'
  ), missing as (
    select count(*) n from approved r where
      exists(select 1 from declared d where d.id=r.id and
        (d.invalid or (d.hours>0 and (d.employee_id is null or d.hours is distinct from
          (select sum(s.hours) from snapshots s where s.id=r.id and s.value->>'employee_id'=d.employee_id)))))
      or (r.role_type is distinct from 'subcontractor'
        and (case when jsonb_typeof(r.presenze)='array' then jsonb_array_length(r.presenze)=0 else true end)
        and not exists(select 1 from declared d where d.id=r.id)
        and not exists(select 1 from snapshots s where s.id=r.id)
        and coalesce(r.ore_lavorate,0)+coalesce(r.ore_straordinario,0)>0)
  )
  select jsonb_build_object(
    'reports', (select count(*) from reports), 'pendingReports',(select count(*) from reports where stato='inviato'),
    'missingSnapshots',(select n from missing),
    'invalidSnapshots',count(*) filter(where hours is null or hours>24 or cost is null or (hours>0 and cost=0) or value->>'costo_mancante'='true'),
    'hours',case when (select n from missing)>0 or count(*) filter(where hours is null or hours>24)>0 then null else coalesce(sum(hours),0) end,
    'cost',case when (select n from missing)>0 or count(*) filter(where hours is null or hours>24 or cost is null or (hours>0 and cost=0) or value->>'costo_mancante'='true')>0 then null else coalesce(sum(cost),0) end)
    into v_work from snapshots;

  if v_amounts then
    with billings as (
      select r.*, coalesce(lower(btrim(r.unita_misura)) in ('ora','ore','h','hr','hour','hours'),false) hourly,
        (r.stato in ('confermata','in_sal','fatturata') and (g.id is null or g.stato='confermato')) confirmed,
        coalesce(s.stato='fatturato',false) invoiced
      from public.appalto_rendiconto_righe r
        left join public.rendiconti_giornalieri g on g.id=r.rendiconto_giornaliero_id and g.company_id=v_company and g.order_id=p_order_id
        left join public.appalto_sal s on s.id=r.sal_id and s.company_id=v_company and s.order_id=p_order_id
      where r.company_id=v_company and r.order_id=p_order_id
        and coalesce(g.data,r.data) between p_da and p_a and (g.id is null or g.stato<>'annullato')
        and r.subappaltatore_id is null and (r.categoria='manodopera' or (r.categoria is null and r.employee_id is not null))
    )
    select jsonb_build_object(
      'confirmedLines',count(*) filter(where confirmed), 'draftLines',count(*) filter(where not confirmed),
      'invoicedLines',count(*) filter(where confirmed and invoiced),
      'nonHourlyLines',count(*) filter(where confirmed and not hourly),
      'missingPrices',count(*) filter(where confirmed and (prezzo_unitario is null or (prezzo_unitario=0 and not prezzo_a_mano) or importo is null)),
      'hours',case when count(*) filter(where confirmed)=0 or count(*) filter(where confirmed and not hourly)>0 then null
        else sum(quantita) filter(where confirmed and hourly) end,
      'revenue',case when count(*) filter(where confirmed)=0 or count(*) filter(where confirmed and (prezzo_unitario is null or (prezzo_unitario=0 and not prezzo_a_mano) or importo is null))>0 then null
        else sum(importo) filter(where confirmed) end)
      into v_sales from billings;
    v_revenue:=(v_sales->>'revenue')::numeric;
    if v_revenue is not null then
      -- La scelta IVA è della commessa, come nel documento originale.
      v_iva:=public.rendiconto_iva_commessa(p_order_id);
      v_iva_pct:=(v_iva->>'iva_pct')::numeric;
      v_revenue:=round(case when v_iva_pct is not null
        and coalesce((v_iva->>'iva_compresa')::boolean,false)
        and not coalesce((v_iva->>'inversione')::boolean,false)
        then v_revenue / (1 + v_iva_pct / 100) else v_revenue end, 2);
    end if;
  end if;
  v_cost:=(v_work->>'cost')::numeric;
  return jsonb_build_object('companyId',v_company,'orderId',p_order_id,'start',p_da,'end',p_a,
    'workedHours',v_work->'hours','billableHours',case when v_amounts then v_sales->'hours' end,
    'laborCost',case when coalesce((v_rights->>'personal')::boolean,false) then v_cost end,
    'revenue',case when v_amounts then v_revenue end,
    'laborMargin',case when coalesce((v_rights->>'personal')::boolean,false) and v_amounts
      and coalesce((v_rights->>'margins')::boolean,false) and (v_work->>'pendingReports')::integer=0 then round(v_revenue-v_cost,2) end,
    'reports',v_work->'reports','pendingReports',v_work->'pendingReports',
    'missingSnapshots',v_work->'missingSnapshots','invalidSnapshots',v_work->'invalidSnapshots',
    'confirmedLines',case when v_amounts then v_sales->'confirmedLines' end,
    'draftLines',case when v_amounts then v_sales->'draftLines' end,
    'invoicedLines',case when v_amounts then v_sales->'invoicedLines' end,
    'nonHourlyLines',case when v_amounts then v_sales->'nonHourlyLines' end,
    'missingPrices',case when v_amounts then v_sales->'missingPrices' end);
end;
$$;
revoke all on function public.hr_confronto_ore_commessa(uuid,date,date) from public,anon;
grant execute on function public.hr_confronto_ore_commessa(uuid,date,date) to authenticated;
