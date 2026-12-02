-- `commessa_iva` non deve dire il valore della commessa a chi non ha gli importi.
--
-- `public.commessa_iva(p_order_id)` è una RPC che il browser chiama dal pannello
-- «IVA della commessa» (src/components/orders/IvaCommessa.tsx, senza alcun
-- controllo di permesso lato client) e restituisce `valore_commessa`,
-- `debito_previsto`, `saldo_ad_oggi`: cifre, non solo l'aliquota.
--
-- In 20290801170000 le ho fatto leggere la commessa da
-- `private.ordine_riga_reale`, che dà i valori VERI — di proposito: se leggesse
-- quelli mascherati, chi non ha «Venduto e importi» emetterebbe fatture con
-- l'IVA calcolata su zero. Ma `ordine_riga_reale` chiede solo che la riga sia
-- VISIBILE, non che chi legge abbia diritto agli importi: così un utente con
-- `can_view_orders` e senza `can_view_order_amounts` — quello a cui la stessa
-- migrazione ha restituito l'elenco commesse — poteva farsi dire il valore
-- della commessa da questa RPC. È il buco che la migrazione doveva chiudere,
-- riaperto da un'altra parte.
--
-- Qui il filtro distingue i due casi, come in 20290801170300:
--   * richiesta di un UTENTE (`authenticated`): serve il diritto `amounts`,
--     altrimenti la CTE non trova la riga e la funzione restituisce `null` —
--     lo stesso esito che aveva stamattina, e il pannello mostra «Dati IVA non
--     disponibili» senza rompere la pagina (il pulsante «Riprova» compare solo
--     in caso di errore, non con il `null`: IvaCommessa.tsx:38);
--   * service_role, proprietario, `pg_cron`: valori veri, perché è il codice
--     che emette le fatture e non deve mai calcolare l'IVA su zero.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

do $iva$
declare def text; nuova text;
begin
  select pg_get_functiondef(p.oid) into def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'commessa_iva' limit 1;
  def := coalesce(def, '');
  nuova := replace(def,
    'from private.ordine_riga_reale(p_order_id) orders where id = p_order_id and deleted_at is null',
    'from private.ordine_riga_reale(p_order_id) orders where id = p_order_id and deleted_at is null'
    || ' and (coalesce(auth.role(), '''') not in (''authenticated'', ''anon'')'
    || ' or coalesce((private.office_diritti_commessa_visibile(orders.company_id) ->> ''amounts'')::boolean, false))');
  if nuova <> def then execute nuova;
  elsif def ~ 'ordine_riga_reale\(p_order_id\) orders where id = p_order_id and deleted_at is null and \(coalesce' then
    null;  -- già applicata
  else
    raise exception 'commessa_iva: non trovo la lettura della commessa, controllare a mano';
  end if;
end $iva$;
