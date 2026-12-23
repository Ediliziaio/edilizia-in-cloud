-- Un articolo col prezzo scritto non è più «da definire» (23/12/2026).
--
-- `prezzo_da_definire` dice che il costo d'acquisto lo deciderà il fornitore. «Modifica commessa» salva
-- il prezzo (commessa_salva scrive purchase_price e prezzo_fonte) ma non quel segno: il prezzo c'era e
-- l'articolo restava «da definire», anche nell'ordine al fornitore, perché crea_oda_materiali_atomica
-- lo rilegge da qui.
--
-- Vale per chiunque scriva un prezzo: chi vuole tenere il segno lo dichiara nella stessa scrittura.
-- Il nome viene dopo a_oi_costi_protetti: chi non può vedere i costi si ritrova il prezzo di prima e
-- non decide niente. Un prezzo e il segno insieme non hanno senso (lo rifiuta già la preparazione delle
-- forniture): le righe rimaste così non si toccano adesso, si sistemano al prossimo salvataggio.
set local lock_timeout = '3s';
create or replace function public.order_items_prezzo_deciso()
returns trigger
language plpgsql
set search_path to ''
as $f$
begin
  if old.prezzo_da_definire and new.prezzo_da_definire
     and coalesce(new.purchase_price, 0) > 0 then
    new.prezzo_da_definire := false;
  end if;
  return new;
end
$f$;

revoke all on function public.order_items_prezzo_deciso() from public, anon, authenticated;

drop trigger if exists order_items_prezzo_deciso on public.order_items;
create trigger order_items_prezzo_deciso
  before update of purchase_price on public.order_items
  for each row execute function public.order_items_prezzo_deciso();
