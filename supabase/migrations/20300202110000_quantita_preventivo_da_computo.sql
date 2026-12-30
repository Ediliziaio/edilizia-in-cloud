-- La copia cambia gli id delle righe. Confrontiamo il multinsieme delle
-- variazioni proposte, compresi i duplicati, prima di confermare la scrittura.
create or replace function public.aggiorna_quantita_da_computo(
  p_company_id uuid, p_quote_id uuid, p_variazioni jsonb
) returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
  n integer;
  difforme boolean;
begin
  if coalesce(jsonb_array_length(p_variazioni), 0) = 0 then
    raise exception 'Nessuna variazione';
  end if;
  perform 1 from public.quotes
   where company_id = p_company_id and id = p_quote_id
     and status::text in ('bozza', 'draft') and signed_at is null and deleted_at is null
   for update;
  if not found then raise exception 'Bozza non modificabile'; end if;

  with attese as (
    select * from jsonb_to_recordset(p_variazioni)
      as x(voce uuid, prima numeric, dopo numeric, prezzo numeric, sconto numeric)
  ), candidate as materialized (
    select i.id, v.id as voce, i.quantity as prima, round(v.quantita::numeric, 2) as dopo,
           i.unit_price as prezzo, i.discount_percent as sconto
      from public.quote_items i join public.computo_voci_estratte v
        on v.id = i.computo_voce_id and v.company_id = i.company_id
     where i.quote_id = p_quote_id and i.company_id = p_company_id
       and i.quantity <> round(v.quantita::numeric, 2)
     for update of i
  ), aggiornate as (
    update public.quote_items i set quantity = c.dopo
      from candidate c where i.id = c.id and i.company_id = p_company_id and i.quote_id = p_quote_id
    returning c.voce, c.prima, i.quantity as dopo, c.prezzo, c.sconto
  )
  select count(*), exists(table attese except all table aggiornate)
    into n, difforme from aggiornate;
  if difforme or n <> jsonb_array_length(p_variazioni) then
    raise exception 'Il preventivo o il computo sono cambiati';
  end if;
  return n;
end;
$$;
revoke all on function public.aggiorna_quantita_da_computo(uuid,uuid,jsonb) from public, anon;
grant execute on function public.aggiorna_quantita_da_computo(uuid,uuid,jsonb) to authenticated;
