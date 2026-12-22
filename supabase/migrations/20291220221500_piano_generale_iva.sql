-- Piano economico della commessa generale: gli importi CON l'IVA, a richiesta (18/12/2026).
-- Testo completo e spiegazioni nel file 20291220221500_piano_generale_iva.sql.

set local lock_timeout = '3s';

alter table public.generale_piano_voci add column if not exists aliquota_iva numeric(5,2);

alter table public.generale_piano_voci drop constraint if exists generale_piano_voci_aliquota_iva;
alter table public.generale_piano_voci add constraint generale_piano_voci_aliquota_iva
  check (aliquota_iva is null or (aliquota_iva >= 0 and aliquota_iva <= 100));

comment on column public.generale_piano_voci.aliquota_iva is
  'Aliquota IVA della voce in percento (0, 4, 5, 10, 22…); null = non indicata. Serve solo a mostrare previsto e a finire con l''IVA: `importo` resta l''imponibile.';

grant select (aliquota_iva), insert (aliquota_iva), update (aliquota_iva) on public.generale_piano_voci to authenticated;

-- Il numero nel nome interno lo assegna il database: qui si calcola, così il file vale anche su
-- un database ricostruito da zero. In produzione il risultato è identico a quello già applicato.
do $migrazione$
declare
  v_oid oid := to_regprocedure('public.generale_piano_nuova_versione(uuid,jsonb)')::oid;
begin
  if v_oid is null or to_regprocedure(format('private.commercial_raw_rpc_%s(uuid,jsonb)', v_oid)) is null then
    raise notice 'generale_piano_nuova_versione: corpo interno raw assente, passo saltato';
    return;
  end if;
  execute replace($corpo$create or replace function private.commercial_raw_rpc_1043423(p_generale_id uuid, p_voci jsonb default null::jsonb)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
 set lock_timeout to '3s'
as $function$
declare
  v_azienda uuid := public.get_order_company_id(p_generale_id);
  v_id uuid;
  v_approvata uuid;
  v_numero integer;
begin
  if auth.uid() is null or v_azienda is null
     or not public.puo_modificare_commessa(p_generale_id)
     or not public.has_permission_for_company(auth.uid(), 'can_view_margins', v_azienda) then
    raise exception 'Non hai il permesso di modificare il piano economico.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.commesse_generali g where g.order_id = p_generale_id) then
    raise exception 'Commessa generale non trovata.' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_voci) = 'array' and jsonb_array_length(p_voci) > 300 then
    raise exception 'Troppe voci in una volta: al massimo 300.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('generale_piano:' || p_generale_id::text, 0));

  select x.id into v_id from public.generale_piano_versioni x where x.generale_id = p_generale_id and x.stato = 'bozza';
  if v_id is not null then
    return v_id;
  end if;
  select x.id into v_approvata from public.generale_piano_versioni x where x.generale_id = p_generale_id and x.stato = 'approvata';
  select coalesce(max(x.numero), 0) + 1 into v_numero from public.generale_piano_versioni x where x.generale_id = p_generale_id;

  insert into public.generale_piano_versioni (company_id, generale_id, numero, stato, created_by)
  values (v_azienda, p_generale_id, v_numero, 'bozza', auth.uid())
  returning id into v_id;

  if v_approvata is not null then
    insert into public.generale_piano_voci (company_id, versione_id, generale_id, tipo, categoria, descrizione, importo,
                                            mese, durata_mesi, figlia_id, categorie_costo, a_finire, nota, ordine, origine_id,
                                            stato_voce, aliquota_iva)
    select a.company_id, v_id, a.generale_id, a.tipo, a.categoria, a.descrizione, a.importo, a.mese, a.durata_mesi,
           case when exists (select 1 from public.orders o where o.id = a.figlia_id
                                and o.commessa_generale_id = p_generale_id and o.deleted_at is null)
                then a.figlia_id end,
           a.categorie_costo, a.a_finire, a.nota, a.ordine, a.id, a.stato_voce, a.aliquota_iva
      from public.generale_piano_voci a
     where a.versione_id = v_approvata;
  elsif jsonb_typeof(p_voci) = 'array' then
    insert into public.generale_piano_voci (company_id, versione_id, generale_id, tipo, categoria, descrizione, importo,
                                            mese, durata_mesi, ordine, nota)
    select v_azienda, v_id, p_generale_id, x.tipo, x.categoria, coalesce(x.descrizione, ''), coalesce(x.importo, 0),
           x.mese, greatest(1, least(120, coalesce(x.durata_mesi, 1))), coalesce(x.ordine, n.ord::integer),
           case when x.importo is null then concat_ws(' ',nullif(x.nota,''),'[EIC:DA_STIMARE]') else x.nota end
      from jsonb_array_elements(p_voci) with ordinality n(el, ord)
      cross join lateral jsonb_to_record(n.el)
        as x(tipo text, categoria text, descrizione text, importo numeric, mese date, durata_mesi integer, ordine integer, nota text);
  end if;
  return v_id;
end;
$function$$corpo$, 'commercial_raw_rpc_1043423', format('commercial_raw_rpc_%s', v_oid));
end $migrazione$;

-- Il numero nel nome interno lo assegna il database: qui si calcola, così il file vale anche su
-- un database ricostruito da zero. In produzione il risultato è identico a quello già applicato.
do $migrazione$
declare
  v_oid oid := to_regprocedure('public.generale_piano_nuova_versione(uuid,jsonb)')::oid;
begin
  if v_oid is null or to_regprocedure(format('private.commercial_rls_rpc_%s(uuid,jsonb)', v_oid)) is null then
    raise notice 'generale_piano_nuova_versione: corpo interno rls assente, passo saltato';
    return;
  end if;
  execute replace($corpo$create or replace function private.commercial_rls_rpc_1043423(p_generale_id uuid, p_voci jsonb default null::jsonb)
 returns uuid
 language plpgsql
 set search_path to 'public'
 set lock_timeout to '3s'
as $function$
declare
  v_azienda uuid := public.get_order_company_id(p_generale_id);
  v_id uuid;
  v_approvata uuid;
  v_numero integer;
begin
  if auth.uid() is null or v_azienda is null
     or not public.puo_modificare_commessa(p_generale_id)
     or not public.has_permission_for_company(auth.uid(), 'can_view_margins', v_azienda) then
    raise exception 'Non hai il permesso di modificare il piano economico.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.commesse_generali g where g.order_id = p_generale_id) then
    raise exception 'Commessa generale non trovata.' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_voci) = 'array' and jsonb_array_length(p_voci) > 300 then
    raise exception 'Troppe voci in una volta: al massimo 300.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('generale_piano:' || p_generale_id::text, 0));

  select x.id into v_id from public.generale_piano_versioni x where x.generale_id = p_generale_id and x.stato = 'bozza';
  if v_id is not null then
    return v_id;
  end if;
  select x.id into v_approvata from public.generale_piano_versioni x where x.generale_id = p_generale_id and x.stato = 'approvata';
  select coalesce(max(x.numero), 0) + 1 into v_numero from public.generale_piano_versioni x where x.generale_id = p_generale_id;

  insert into public.generale_piano_versioni (company_id, generale_id, numero, stato, created_by)
  values (v_azienda, p_generale_id, v_numero, 'bozza', auth.uid())
  returning id into v_id;

  if v_approvata is not null then
    insert into public.generale_piano_voci (company_id, versione_id, generale_id, tipo, categoria, descrizione, importo,
                                            mese, durata_mesi, figlia_id, categorie_costo, a_finire, nota, ordine, origine_id,
                                            stato_voce, aliquota_iva)
    select a.company_id, v_id, a.generale_id, a.tipo, a.categoria, a.descrizione, a.importo, a.mese, a.durata_mesi,
           case when exists (select 1 from public.orders o where o.id = a.figlia_id
                                and o.commessa_generale_id = p_generale_id and o.deleted_at is null)
                then a.figlia_id end,
           a.categorie_costo, a.a_finire, a.nota, a.ordine, a.id, a.stato_voce, a.aliquota_iva
      from public.generale_piano_voci a
     where a.versione_id = v_approvata;
  elsif jsonb_typeof(p_voci) = 'array' then
    insert into public.generale_piano_voci (company_id, versione_id, generale_id, tipo, categoria, descrizione, importo,
                                            mese, durata_mesi, ordine, nota)
    select v_azienda, v_id, p_generale_id, x.tipo, x.categoria, coalesce(x.descrizione, ''), coalesce(x.importo, 0),
           x.mese, greatest(1, least(120, coalesce(x.durata_mesi, 1))), coalesce(x.ordine, n.ord::integer),
           case when x.importo is null then concat_ws(' ',nullif(x.nota,''),'[EIC:DA_STIMARE]') else x.nota end
      from jsonb_array_elements(p_voci) with ordinality n(el, ord)
      cross join lateral jsonb_to_record(n.el)
        as x(tipo text, categoria text, descrizione text, importo numeric, mese date, durata_mesi integer, ordine integer, nota text);
  end if;
  return v_id;
end;
$function$$corpo$, 'commercial_rls_rpc_1043423', format('commercial_rls_rpc_%s', v_oid));
end $migrazione$;

create or replace function private.generale_piano_iva(p_generale_id uuid, p_costi boolean, p_ricavi boolean)
returns table(riga_id text, iva numeric, quota numeric)
language sql
stable security definer
set search_path to ''
as $function$
  with s as materialized (
    select o.id, o.company_id
      from public.orders o
     where o.deleted_at is null
       and (o.id = p_generale_id or o.commessa_generale_id = p_generale_id)
  ),
  cc as materialized (
    select c.id, c.company_id, c.order_id, c.amount, c.vat_rate, c.allocations, c.purchase_order_id, c.order_external_team_id
      from public.company_costs c
     where p_costi
       and c.company_id in (select s.company_id from s)
       and (c.order_id in (select s.id from s)
            or (jsonb_typeof(c.allocations) = 'array' and jsonb_array_length(c.allocations) > 0)
            or c.purchase_order_id in (select po.id from public.purchase_orders po join s on s.id = po.order_id and s.company_id = po.company_id))
  ),
  doc as materialized (
    select fr.company_cost_id as cost_id,
           bool_or(fr.tipo_documento in ('TD16', 'TD17', 'TD18', 'TD19') or fr.aliquota_reverse_charge is not null) as inversione,
           sum(abs(coalesce(fr.imponibile_totale, 0))) as imponibile,
           sum(abs(coalesce(fr.iva_totale, 0))) as iva
      from public.fatture_ricevute fr
      join cc on cc.id = fr.company_cost_id and cc.company_id = fr.company_id
     group by fr.company_cost_id
  ),
  q as materialized (
    select c.id,
           case when d.cost_id is not null
                then case when d.inversione then 0::numeric
                          when d.imponibile > 0 then d.iva / d.imponibile
                          else 0::numeric end
                else greatest(coalesce(c.vat_rate, 0), 0) / 100 end as quota
      from cc c
      left join doc d on d.cost_id = c.id
  ),
  costi as (
    select 'spesa:' || c.id::text || ':' || c.order_id::text as riga_id, coalesce(c.amount, 0) * q.quota as iva, q.quota
      from cc c
      join q on q.id = c.id
      join s on s.id = c.order_id
     where c.purchase_order_id is null and c.order_external_team_id is null
       and (c.allocations is null or jsonb_typeof(c.allocations) <> 'array' or jsonb_array_length(c.allocations) = 0)
    union all
    select 'spesa_divisa:' || c.id::text || ':' || (a.value ->> 'order_id'),
           coalesce(c.amount, 0) * (a.value ->> 'pct')::numeric / 100 * q.quota, q.quota
      from cc c
      join q on q.id = c.id
      cross join lateral jsonb_array_elements(c.allocations) a(value)
     where jsonb_typeof(c.allocations) = 'array' and jsonb_array_length(c.allocations) > 0
       and c.purchase_order_id is null and c.order_external_team_id is null
       and (a.value ->> 'order_id') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
       and (a.value ->> 'pct') ~ '^[0-9]+(\.[0-9]+)?$'
       and (a.value ->> 'order_id')::uuid in (select s.id from s)
    union all
    select 'oda:' || po.id::text || ':' || po.order_id::text, null::numeric,
           coalesce(k.iva / nullif(k.imponibile, 0),
                    case when coalesce(po.subtotal, 0) > 0 then greatest(coalesce(po.vat_total, 0), 0) / po.subtotal end,
                    0)
      from public.purchase_orders po
      join s on s.id = po.order_id and s.company_id = po.company_id
      left join lateral (
        select sum(abs(coalesce(c.amount, 0)) * q.quota) as iva, sum(abs(coalesce(c.amount, 0))) as imponibile
          from cc c join q on q.id = c.id
         where c.purchase_order_id = po.id
      ) k on true
     where p_costi and po.status in ('inviato', 'confermato', 'parziale', 'ricevuto')
    union all
    select 'squadra:' || ot.id::text || ':' || ot.order_id::text,
           coalesce(ot.total_cost, 0) - coalesce(ot.total_cost, 0) / (1 + coalesce(ot.vat_rate, 22) / 100), null::numeric
      from public.order_external_teams ot
      join s on s.id = ot.order_id
     where p_costi
  ),
  ricavi as (
    select 'fattura:' || i.id::text || ':' || i.order_id::text as riga_id,
           coalesce(i.tax_amount, coalesce(i.total, 0) - coalesce(i.subtotal, coalesce(i.total, 0)))
             - coalesce((select sum(coalesce(nc.tax_amount, coalesce(nc.total, 0) - coalesce(nc.subtotal, coalesce(nc.total, 0))))
                           from public.invoices nc
                          where nc.credited_invoice_id = i.id
                            and nc.document_type in ('credit_note', 'nota_credito')
                            and nc.deleted_at is null
                            and coalesce(nc.status, '') <> 'cancelled'), 0) as iva,
           null::numeric as quota
      from public.invoices i
      join s on s.id = i.order_id and s.company_id = i.company_id
     where p_ricavi
       and i.deleted_at is null
       and i.document_type in ('invoice', 'fattura', 'fattura_accompagnatoria', 'parcella')
       and i.status not in ('cancelled', 'canceled', 'annullata', 'credited')
    union all
    select 'documento_fiscale:' || d.id::text || ':' || d.ordine_id::text,
           case when d.tipo = 'nota_credito' then -1 else 1 end
             * case when d.imponibile_totale is null or upper(coalesce(d.esigibilita_iva, '')) = 'S' then 0
                    else coalesce(d.iva_totale, 0) end,
           null::numeric
      from public.documenti_fiscali d
      join s on s.id = d.ordine_id and s.company_id = d.company_id
     where p_ricavi
       and d.deleted_at is null
       and d.tipo in ('fattura', 'fattura_pa', 'nota_credito')
       and coalesce(d.stato, '') not in ('bozza', 'annullata', 'rifiutata')
       and upper(btrim(coalesce(d.sdi_stato, ''))) <> 'NS'
  )
  select x.riga_id, round(x.iva, 2), round(x.quota, 6) from costi x
  union all
  select x.riga_id, round(x.iva, 2), x.quota from ricavi x;
$function$;

revoke all on function private.generale_piano_iva(uuid, boolean, boolean) from public, anon;
grant execute on function private.generale_piano_iva(uuid, boolean, boolean) to authenticated, service_role;

create or replace function public.commessa_generale_piano_iva(p_generale_id uuid)
returns jsonb
language plpgsql
stable
set search_path to ''
as $function$
declare
  v_azienda uuid := public.get_order_company_id(p_generale_id);
  v_costi boolean;
  v_importi boolean;
begin
  if auth.uid() is null or v_azienda is null
     or not public.has_permission_for_company(auth.uid(), 'can_view_orders', v_azienda)
     or not public.has_permission_for_company(auth.uid(), 'can_view_margins', v_azienda) then
    raise exception 'Non hai il permesso di vedere il piano economico di questa commessa.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.commesse_generali g where g.order_id = p_generale_id) then
    raise exception 'Commessa generale non trovata.' using errcode = 'P0002';
  end if;
  v_costi := public.puo_vedere_costi(auth.uid(), v_azienda);
  v_importi := public.has_permission_for_company(auth.uid(), 'can_view_order_amounts', v_azienda);
  return jsonb_build_object(
    'permessi', jsonb_build_object('costi', v_costi, 'importi', v_importi),
    'iva', coalesce((
      select jsonb_agg(jsonb_build_object('riga_id', x.riga_id, 'iva', x.iva, 'quota', x.quota) order by x.riga_id)
        from private.generale_piano_iva(p_generale_id, v_costi, v_importi) x), '[]'::jsonb)
  );
end;
$function$;

revoke all on function public.commessa_generale_piano_iva(uuid) from public, anon;
grant execute on function public.commessa_generale_piano_iva(uuid) to authenticated, service_role;
