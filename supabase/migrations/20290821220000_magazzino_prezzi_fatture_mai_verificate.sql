-- Magazzino L7, seguito (07/12/2026): le fatture con consegne a magazzino che la
-- coda dei prezzi non ha mai visto.
--
-- private.fattura_prezzi_verifiche è nata dopo molte fatture già collegate alle bolle,
-- e nessuno le ha mai messe in coda: 1.303 fatture documentate (12 aziende) non sono
-- mai state verificate. Qui si accodano SOLO quelle con merce confermata a magazzino
-- (il prezzo vero della giacenza, L7). Le altre portano il prezzo sulle voci di
-- commessa e cambiano i margini: restano a una decisione a parte.
do $$
declare r record; n int := 0;
begin
  set local lock_timeout = '3s';
  set local statement_timeout = '60s';
  for r in
    select distinct f.id
      from public.fatture_ricevute f
      join public.fattura_ddt l on l.fattura_ricevuta_id = f.id and l.company_id = f.company_id
      join public.ddt_consegne c on c.ddt_id = l.ddt_ricezione_id and c.company_id = f.company_id
     where c.destinazione = 'magazzino' and c.tipo = 'ingresso'
       and not exists (select 1 from private.fattura_prezzi_verifiche v where v.fattura_id = f.id)
     order by f.id
  loop
    perform private.ddt_prezzi_accoda(r.id, null);
    n := n + 1;
  end loop;
  raise notice 'L7: fatture con consegne a magazzino accodate %', n;
end $$;
