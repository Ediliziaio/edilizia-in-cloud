set local lock_timeout = '3s';
create or replace function public.generale_piano_fotografa(p_generale_id uuid, p_mese date, p_origine text default 'automatica')
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_azienda uuid;
  v jsonb;
begin
  select o.company_id into v_azienda
    from public.orders o
    join public.commesse_generali g on g.order_id = o.id
   where o.id = p_generale_id and o.deleted_at is null;
  if v_azienda is null then
    return false;
  end if;
  v := public.generale_piano_numeri(p_generale_id, true, true);
  if v is null then
    return false;
  end if;

  insert into public.generale_fotografie (
    company_id, generale_id, mese, versione_id, versione_numero, versione_stato,
    ricavi_previsti, costi_previsti, ricavi_reali, costi_reali, ricavi_stima, costi_stima,
    capitale_massimo_previsto, capitale_investito, origine
  )
  values (
    v_azienda, p_generale_id, date_trunc('month', p_mese)::date,
    (v ->> 'versione_id')::uuid, (v ->> 'versione_numero')::integer, v ->> 'versione_stato',
    (v ->> 'ricavi_previsti')::numeric, (v ->> 'costi_previsti')::numeric,
    (v ->> 'ricavi_reali')::numeric, (v ->> 'costi_reali')::numeric,
    (v ->> 'ricavi_stima')::numeric, (v ->> 'costi_stima')::numeric,
    (v ->> 'capitale_massimo_previsto')::numeric, (v ->> 'capitale_investito')::numeric,
    case when p_origine = 'manuale' then 'manuale' else 'automatica' end
  )
  on conflict (generale_id, mese) do update set
    versione_id = excluded.versione_id, versione_numero = excluded.versione_numero, versione_stato = excluded.versione_stato,
    ricavi_previsti = excluded.ricavi_previsti, costi_previsti = excluded.costi_previsti,
    ricavi_reali = excluded.ricavi_reali, costi_reali = excluded.costi_reali,
    ricavi_stima = excluded.ricavi_stima, costi_stima = excluded.costi_stima,
    capitale_massimo_previsto = excluded.capitale_massimo_previsto, capitale_investito = excluded.capitale_investito,
    origine = excluded.origine, updated_at = now()
  where generale_fotografie.origine <> 'manuale' or excluded.origine = 'manuale';
  return found;
end;
$$;
revoke all on function public.generale_piano_fotografa(uuid,date,text) from public, anon, authenticated;
