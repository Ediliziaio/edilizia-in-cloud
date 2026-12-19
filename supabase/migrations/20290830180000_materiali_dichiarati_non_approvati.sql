-- Il materiale dichiarato in cantiere che NON è ancora arrivato a nessun elenco dell'ufficio.
--
-- Il pannello «Materiali usati in cantiere che la commessa non aveva» guarda solo i rapportini
-- APPROVATI, ed è giusto che sia così: da lì si crea una bolla di entrata, e una bolla per merce
-- dichiarata in un rapportino che l'ufficio può ancora rimandare indietro sarebbe peggio della
-- riga mancante.
--
-- Il difetto non è il filtro: è che di quel materiale non si sa niente. Se nessuno approva, il
-- pannello non compare proprio (`if (!righe.length) return null`) e il cemento dichiarato il 10
-- luglio non esiste per nessuno. Al 09/12/2026 sono 10 righe in 9 rapportini, tutte su aziende
-- demo — ma è una buca che si apre alla prima impresa che approva con calma.
--
-- Quindi: un elenco a parte, di sola lettura, che dice cosa c'è e da quando. Non si regolarizza
-- (e non si può: `materiali_regolarizza` rilegge `materiali_da_regolarizzare` riga per riga, che
-- questi non li contiene). Si approva il rapportino, e il materiale compare di sopra da solo.
--
-- Provata il 09/12/2026 impersonando un utente dell'ufficio su DEMO2-0030: 4 righe in attesa
-- (Cemento 5 sacchi dal 01/10, Malta, Tubi, Chiodi) che prima non si vedevano da nessuna parte,
-- accanto alle 5 regolarizzabili. `anon` rifiutato.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function public.materiali_dichiarati_non_approvati(p_order_id uuid)
returns table(rapportino_id uuid, data_lavoro date, nome text, quantita numeric, unita text)
language plpgsql stable security definer set search_path to '' as $$
declare v_company uuid;
begin
  select o.company_id into v_company from public.orders o where o.id = p_order_id and o.deleted_at is null;
  if v_company is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or auth.uid() is null
     or not public.puo_vedere_commessa(p_order_id)
     or not public.has_permission_for_company(auth.uid(), 'can_edit_orders', v_company) then
    raise exception 'Non hai accesso a questa commessa' using errcode = '42501';
  end if;
  return query
    with m as (
      select r.id as rid, r.data_lavoro as dl,
             coalesce(nullif(btrim(e->>'nome'), ''), nullif(btrim(e->>'descrizione'), '')) as n,
             coalesce(nullif(e->>'unita', ''), nullif(e->>'unita_misura', '')) as u,
             case when e->>'quantita' ~ '^[0-9]+([.,][0-9]+)?$' then replace(e->>'quantita', ',', '.')::numeric end as q
        from public.campo_rapportini r,
             jsonb_array_elements(case when jsonb_typeof(r.materiali_usati) = 'array' then r.materiali_usati else '[]'::jsonb end) e
       where r.order_id = p_order_id and r.stato = 'inviato' and r.annullato_at is null and jsonb_typeof(e) = 'object'
         and coalesce(nullif(btrim(e->>'nome'), ''), nullif(btrim(e->>'descrizione'), '')) is not null
         and nullif(e->>'order_item_id', '') is null
         and nullif(e->>'stock_item_id', '') is null
         and coalesce(e->>'provenienza', '') <> 'consumo'
         and coalesce((e->>'da_furgone')::boolean, false) = false
    )
    -- Raggruppato come il pannello di sopra: stesso nome e stessa unità, una riga sola.
    select m.rid, m.dl, min(m.n), sum(m.q), m.u
      from m group by m.rid, m.dl, lower(m.n), m.u
     order by 2, 3;
end $$;

revoke all on function public.materiali_dichiarati_non_approvati(uuid) from public, anon;
grant execute on function public.materiali_dichiarati_non_approvati(uuid) to authenticated;
