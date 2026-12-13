-- Seguito di L7 (07/12/2026), deciso dal titolare: si recupera l'arretrato.
--
-- 1. Le fatture collegate a bolle con un costo mai ripartito e un piano completo
--    (destinazioni certe dalle bolle) si ripartiscono come avrebbe fatto
--    fattura_ddt_allinea se le bolle non fossero state completate con operazioni
--    massive. Il 07/12: 18 fatture, una sola azienda, circa 55.000 € su commesse.
--    Nessuna scelta manuale viene toccata: fattura_ddt_allinea si ferma da sé su
--    «manuale», «gestita_altrove» e sui costi già ripartiti.
-- 2. Le fatture collegate a bolle che la coda dei prezzi non ha mai visto (1.303,
--    12 aziende) entrano in coda: le lavora il cron ddt-prezzi-fatture, 12 al minuto,
--    con i suoi controlli (fornitore, riga, quantità, unità, valorizzazioni manuali).
do $$
declare r record; n_rip int := 0; n_coda int := 0; esito text;
begin
  set local lock_timeout = '3s';
  set local statement_timeout = '120s';

  for r in
    select distinct f.id
      from public.fatture_ricevute f
      join public.company_costs c on c.id = f.company_cost_id and c.company_id = f.company_id
     where exists (select 1 from public.fattura_ddt l where l.fattura_ricevuta_id = f.id)
       and not coalesce(f.aggancio_oda_manuale, false)
       and c.order_id is null
       and jsonb_array_length(coalesce(c.allocations, '[]'::jsonb)) = 0
       and coalesce(c.quota_magazzino, 0) = 0
       and not exists (select 1 from private.fattura_ddt_ripartizioni p where p.fattura_id = f.id)
     order by f.id
  loop
    esito := private.fattura_ddt_allinea(r.id);
    if esito = 'allineata' then n_rip := n_rip + 1; end if;
  end loop;

  for r in
    select distinct f.id
      from public.fatture_ricevute f
      join public.fattura_ddt l on l.fattura_ricevuta_id = f.id and l.company_id = f.company_id
     where not exists (select 1 from private.fattura_prezzi_verifiche v where v.fattura_id = f.id)
       and private.ddt_prezzi_documentata(f)
     order by f.id
  loop
    perform private.ddt_prezzi_accoda(r.id, null);
    n_coda := n_coda + 1;
  end loop;

  raise notice 'Arretrato: fatture ripartite %, fatture in coda prezzi %', n_rip, n_coda;
end $$;
