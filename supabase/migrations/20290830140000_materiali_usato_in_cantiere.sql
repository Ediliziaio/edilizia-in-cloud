-- Aggiunta e poi tolta lo stesso giorno (vedi 20290830150000): il conto esisteva già in
-- `src/lib/distinta/consumiMateriali.ts`, con regole migliori. Il file resta perché la versione è
-- registrata: la funzione la crea e la migrazione successiva la toglie.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function public.materiali_usato_in_cantiere(p_order uuid)
returns table(order_item_id uuid, usato numeric, unita text, giornate integer, unita_discordi boolean)
language plpgsql stable security definer set search_path to '' as $$
declare v_company uuid;
begin
  select o.company_id into v_company from public.orders o where o.id = p_order and o.deleted_at is null;
  if v_company is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
     or not public.puo_vedere_commessa(p_order) then
    raise exception 'Non hai accesso a questa commessa' using errcode = '42501';
  end if;
  return query
    with righe as (
      select oi.id, lower(btrim(oi.name)) as nome, oi.stock_item_id
        from public.order_items oi
       where oi.order_id = p_order and oi.natura_riga = 'materiale'
    ), dich as (
      select r.id as rid,
             nullif(e->>'order_item_id', '')::uuid as voce,
             nullif(e->>'stock_item_id', '')::uuid as magazzino,
             lower(btrim(coalesce(nullif(btrim(e->>'nome'), ''), nullif(btrim(e->>'descrizione'), '')))) as nome,
             nullif(lower(btrim(coalesce(nullif(e->>'unita', ''), nullif(e->>'unita_misura', '')))), '') as u,
             case when e->>'quantita' ~ '^[0-9]+([.,][0-9]+)?$' then replace(e->>'quantita', ',', '.')::numeric end as q
        from public.campo_rapportini r,
             jsonb_array_elements(case when jsonb_typeof(r.materiali_usati) = 'array' then r.materiali_usati else '[]'::jsonb end) e
       where r.order_id = p_order and r.stato = 'approvato' and r.annullato_at is null and jsonb_typeof(e) = 'object'
    ), abbinate as (
      select d.rid, d.u, d.q,
             (select ri.id from righe ri
               where (d.voce is not null and ri.id = d.voce)
                  or (d.voce is null and d.magazzino is not null and ri.stock_item_id = d.magazzino)
                  or (d.voce is null and d.magazzino is null and d.nome is not null and ri.nome = d.nome)
               order by ri.id limit 1) as voce_abbinata
        from dich d
       where d.q is not null and d.q > 0
    )
    select a.voce_abbinata,
           case when count(distinct coalesce(a.u, '')) > 1 then null else round(sum(a.q), 6) end,
           min(a.u),
           count(distinct a.rid)::integer,
           count(distinct coalesce(a.u, '')) > 1
      from abbinate a
     where a.voce_abbinata is not null
     group by a.voce_abbinata;
end; $$;
revoke all on function public.materiali_usato_in_cantiere(uuid) from public, anon;
grant execute on function public.materiali_usato_in_cantiere(uuid) to authenticated;
