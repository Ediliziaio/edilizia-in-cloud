-- La colonna restituita da una funzione perde il collate "C": l'elenco dei file usciva nell'ordine
-- della lingua, ma la ripresa (`chiave > dopo collate "C"`) usa quello dei byte. A ogni blocco
-- qualche file restava fuori: 27 su 13.426 nel primo archivio vero.
create or replace function public.esporta_tutto_file(p_id uuid, p_dopo text, p_limite integer)
returns jsonb language sql stable security definer set search_path to '' as $f$
  with e as (select company_id, creata_il from public.esportazioni_azienda where id = p_id and stato = 'in_corso'),
  f as (select x.* from e, lateral private.esporta_tutto_oggetti(e.company_id, e.creata_il) x
         where p_dopo is null or x.chiave > p_dopo collate "C" order by x.chiave collate "C" limit greatest(1, least(p_limite, 1000)))
  select coalesce(jsonb_agg(jsonb_build_object('chiave', f.chiave, 'bucket', f.bucket, 'nome', f.nome, 'byte', f.byte,
           'commessa', c.etichetta) order by f.chiave collate "C"), '[]'::jsonb)
    from f left join lateral (
      select concat_ws(' - ', nullif(o.order_code, ''), nullif(o.client_name, '')) etichetta
        from unnest(string_to_array(f.nome, '/')) s(v)
        join public.orders o on o.id = case when s.v ~ '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$' then s.v::uuid end
       where o.company_id = (select company_id from e) limit 1) c on true;
$f$;
