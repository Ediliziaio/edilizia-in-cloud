-- Bolla creata dalla commessa: lo scarico del magazzino si fa da lì
-- ─────────────────────────────────────────────────────────────────
-- La bolla creata dalla scheda commessa non scaricava il magazzino e non lo diceva. Ora la persona sceglie:
--   · `bolla_scarica_magazzino` registra l'uscita (una per magazzino) e la lega alla bolla;
--   · `bolla_collega_uscita` lega alla bolla un'uscita già registrata, senza scaricare di nuovo.
-- Una bolla che ha già le sue uscite non scarica una seconda volta.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function private.bolla_per_scarico(p_documento_id uuid)
returns public.documenti_fiscali language plpgsql security definer set search_path = '' as $$
declare d public.documenti_fiscali;
begin
  select * into d from public.documenti_fiscali where id = p_documento_id and tipo = 'ddt' for update;
  perform public.warehouse_access_v2(d.company_id, 'can_edit_warehouse');
  if d.deleted_at is not null or d.stato = 'annullata' then raise exception 'La bolla è stata eliminata.' using errcode = '22023'; end if;
  if d.ordine_id is null or not exists (select 1 from public.orders o where o.id = d.ordine_id and o.company_id = d.company_id and o.deleted_at is null
       and coalesce(public.can_see_order(o.id, o.assigned_to, o.destination_warehouse_id), false)) then
    raise exception 'La bolla non è di una commessa che puoi usare.' using errcode = '42501';
  end if;
  return d;
end $$;
revoke all on function private.bolla_per_scarico(uuid) from public, anon, authenticated;

create or replace function private.lega_uscita_a_bolla(p_uscita uuid, p_documento uuid, p_numero text)
returns void language sql security definer set search_path = '' as $$
  update public.warehouse_uscite set documento_id = p_documento, stato = 'ddt_creato',
         documenti_precedenti = array_remove(documenti_precedenti, p_documento), updated_at = now() where id = p_uscita;
  update public.warehouse_movements set notes = regexp_replace(coalesce(notes, ''), ' · DDT .*$', '') || ' · DDT ' || p_numero
   where uscita_id = p_uscita and movement_type = 'scarico';
$$;
revoke all on function private.lega_uscita_a_bolla(uuid, uuid, text) from public, anon, authenticated;

create or replace function public.bolla_scarica_magazzino(p_documento_id uuid, p_righe jsonb, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare d public.documenti_fiscali; v_replay jsonb; v_uscite jsonb := '[]'; v_una jsonb; v_nome text; g record;
begin
  d := private.bolla_per_scarico(p_documento_id);
  v_replay := public.warehouse_claim_v2(d.company_id, p_request_id, 'bolla-scarico', jsonb_build_object('documento', p_documento_id, 'righe', p_righe));
  if v_replay is not null then return v_replay; end if;
  if exists (select 1 from public.warehouse_uscite where documento_id = d.id and stato <> 'annullata') then
    raise exception 'Questa bolla ha già scaricato il magazzino.' using errcode = 'PT409';
  end if;
  if jsonb_typeof(p_righe) is distinct from 'array' or jsonb_array_length(p_righe) = 0 or jsonb_array_length(p_righe) > 500 then
    raise exception 'Scegli almeno un articolo da scaricare.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_righe) e left join public.warehouse_stock s
      on s.id = (e->>'stock_item_id')::uuid and s.company_id = d.company_id where s.id is null or s.warehouse_id is null) then
    raise exception 'Un articolo della bolla non è in nessun magazzino.' using errcode = 'P0002';
  end if;
  select s.name into v_nome from jsonb_array_elements(p_righe) e join public.warehouse_stock s on s.id = (e->>'stock_item_id')::uuid
   where s.tracking_mode = 'serialized' limit 1;
  if found then raise exception '% ha le matricole: registra l’uscita dal Magazzino, dove si scelgono.', v_nome using errcode = '22023'; end if;

  for g in select s.warehouse_id, jsonb_agg(jsonb_build_object('stock_item_id', s.id, 'order_item_id', e->'order_item_id', 'quantity', e->'quantity') order by s.id) as scans
             from jsonb_array_elements(p_righe) e join public.warehouse_stock s on s.id = (e->>'stock_item_id')::uuid
            group by s.warehouse_id order by s.warehouse_id loop
    v_una := public.warehouse_register_uscita_v2(g.warehouse_id,
      jsonb_build_object('tipo', 'cantiere', 'order_id', d.ordine_id, 'cliente_snapshot', d.cliente_snapshot),
      g.scans, md5(p_request_id::text || g.warehouse_id::text)::uuid, d.ddt_vettore, null);
    perform private.lega_uscita_a_bolla((v_una->>'uscita_id')::uuid, d.id, d.numero);
    v_uscite := v_uscite || jsonb_build_array(jsonb_build_object('uscita_id', v_una->'uscita_id', 'numero', v_una->'numero'));
  end loop;
  v_una := jsonb_build_object('documento_id', d.id, 'uscite', v_uscite);
  update public.warehouse_operation_requests set response = v_una where company_id = d.company_id and request_id = p_request_id;
  return v_una;
end $$;
revoke all on function public.bolla_scarica_magazzino(uuid, jsonb, uuid) from public, anon;
grant execute on function public.bolla_scarica_magazzino(uuid, jsonb, uuid) to authenticated;

create or replace function public.bolla_collega_uscita(p_documento_id uuid, p_uscita_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare d public.documenti_fiscali; u public.warehouse_uscite;
begin
  d := private.bolla_per_scarico(p_documento_id);
  select * into u from public.warehouse_uscite where id = p_uscita_id and company_id = d.company_id for update;
  if u.id is null or u.order_id is distinct from d.ordine_id then raise exception 'L’uscita non è di questa commessa.' using errcode = '42501'; end if;
  perform public.warehouse_location_access_v2(d.company_id, u.warehouse_id);
  if u.documento_id is distinct from d.id then
    if u.stato <> 'registrata' then raise exception 'L’uscita % ha già una bolla o è annullata.', u.numero using errcode = 'PT409'; end if;
    perform private.lega_uscita_a_bolla(u.id, d.id, d.numero);
  end if;
  return jsonb_build_object('documento_id', d.id, 'uscite', jsonb_build_array(jsonb_build_object('uscita_id', u.id, 'numero', u.numero)));
end $$;
revoke all on function public.bolla_collega_uscita(uuid, uuid) from public, anon;
grant execute on function public.bolla_collega_uscita(uuid, uuid) to authenticated;
