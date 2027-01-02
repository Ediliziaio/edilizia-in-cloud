-- Una provvigione pagata non si cancella: con la riga spariscono anche la data, la cifra e i suoi movimenti nel registro
-- (order_commission_ledger la segue in cascata). Prima si annulla il pagamento, poi si toglie il venditore.
-- Vale per «Rimuovi», il cambio di venditore nella modifica della commessa, l'eliminazione del venditore e quella
-- definitiva di una commessa fuori dal cestino (la funzione dell'app toglie prima le provvigioni).
-- Restano libere le commesse nel cestino e la rimozione definitiva di un'azienda.
create or replace function private.provvigione_pagata_non_si_cancella() returns trigger
language plpgsql security definer set search_path to '' as $f$
begin
  if exists (select 1 from public.orders o join public.companies c on c.id = o.company_id
              where o.id = old.order_id and o.deleted_at is null) then
    raise exception 'La provvigione di questo venditore è già stata pagata: prima annulla il pagamento, poi potrai toglierla.';
  end if;
  return old;
end $f$;
revoke all on function private.provvigione_pagata_non_si_cancella() from public, anon, authenticated;

drop trigger if exists provvigione_pagata_non_si_cancella on public.order_salespeople;
create trigger provvigione_pagata_non_si_cancella before delete on public.order_salespeople
  for each row when (old.is_paid) execute function private.provvigione_pagata_non_si_cancella();
