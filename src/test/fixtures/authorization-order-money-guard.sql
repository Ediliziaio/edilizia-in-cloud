-- Pinned native financial guard; permission-right resolution is supplied by
-- the synthetic fixture and verified with the actual helper in full replay.
CREATE OR REPLACE FUNCTION private.commessa_guardia_importi(p_company uuid, p_commessa uuid, p_campi jsonb, p_rate jsonb)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_diritti jsonb;
  v_prima jsonb;
  v_campo record;
  v_ha boolean;
begin
  if coalesce(auth.role(), '') = 'service_role' or auth.uid() is null then
    return;
  end if;
  v_diritti := coalesce(private.office_company_rights(p_company), '{}'::jsonb);

  if p_rate is not null and not coalesce((v_diritti->>'amounts')::boolean, false) then
    raise exception 'Il piano dei pagamenti lo cambia solo chi ha il permesso «Venduto e importi». Chiedi al titolare dell''azienda di darti l''accesso.'
      using errcode = '42501';
  end if;

  if p_campi is null or p_campi = '{}'::jsonb then
    return;
  end if;
  select to_jsonb(o) into v_prima from public.orders o where o.id = p_commessa;

  for v_campo in
    select f.column_name, f.right_name
      from private.office_projection_fields f
     where f.table_name = 'orders'
  loop
    continue when not (p_campi ? v_campo.column_name);
    v_ha := coalesce((v_diritti->>v_campo.right_name)::boolean, false)
            and (v_campo.right_name <> 'payments' or coalesce((v_diritti->>'amounts')::boolean, false));
    continue when v_ha;
    continue when (p_campi->v_campo.column_name) is not distinct from (v_prima->v_campo.column_name);
    raise exception 'Il dato «%» lo cambia solo chi ha il permesso «%». Chiedi al titolare dell''azienda di darti l''accesso.',
      case v_campo.column_name when 'total_amount' then 'importo totale' when 'vat_rate' then 'IVA'
        when 'payment_type' then 'tipo di pagamento' when 'tetto_importo' then 'tetto'
        when 'financing_cost' then 'costo della finanziaria' when 'financing_cost_mode' then 'pagamento della finanziaria'
        else replace(v_campo.column_name, '_', ' ') end,
      case v_campo.right_name when 'amounts' then 'Venduto e importi'
                              when 'payments' then 'Venduto e importi'
                              when 'costs' then 'Costi'
                              else v_campo.right_name end
      using errcode = '42501';
  end loop;
end
$function$
