-- Ripartizione monotona in centesimi interi. L'ordine dell'array determina
-- il criterio stabile in caso di parità; il chiamante deve mantenerlo costante.
-- Non modifica né ricalcola movimenti o note di credito storici.
create or replace function private.fattura_riparto_monotono(p_pesi numeric[], p_importo numeric)
returns numeric[] language plpgsql immutable set search_path = '' as $$
declare
  n integer := pg_catalog.cardinality(p_pesi);
  totale numeric := 0;
  assegnati numeric[] := '{}';
  somma numeric := 0;
  base numeric;
  residuo integer;
  migliore integer;
  i integer;
  j integer;
begin
  if n is null or n < 1 or n > 201 or pg_catalog.array_ndims(p_pesi) <> 1
    or pg_catalog.array_lower(p_pesi, 1) <> 1 or p_importo is null
    or p_importo::text in ('NaN','Infinity','-Infinity')
    or p_importo < 0 or p_importo <> pg_catalog.trunc(p_importo) then
    raise exception 'Input ripartizione non valido';
  end if;
  for i in 1..n loop
    if p_pesi[i] is null or p_pesi[i]::text in ('NaN','Infinity','-Infinity')
      or p_pesi[i] < 0 or p_pesi[i] <> pg_catalog.trunc(p_pesi[i])
      or p_pesi[i] > 1000000000000000000000000 then
      raise exception 'Capacità ripartizione non valida';
    end if;
    totale := totale + p_pesi[i];
  end loop;
  if p_importo > totale then raise exception 'Importo superiore alla capacità'; end if;
  if totale = 0 then return pg_catalog.array_fill(0::numeric, array[n]); end if;
  for i in 1..n loop
    -- div è esatto anche per grandi numeri, evitando arrotondamenti della divisione numeric.
    base := pg_catalog.div(p_importo * p_pesi[i], totale);
    assegnati := pg_catalog.array_append(assegnati, base);
    somma := somma + base;
  end loop;
  residuo := (p_importo - somma)::integer;
  if residuo >= n then raise exception 'Errore nella ripartizione'; end if;
  for j in 1..residuo loop
    migliore := null;
    for i in 1..n loop
      if assegnati[i] >= p_pesi[i] then continue; end if;
      if migliore is null or p_pesi[i] * (assegnati[migliore] + 1)
        > p_pesi[migliore] * (assegnati[i] + 1) then migliore := i; end if;
    end loop;
    if migliore is null then raise exception 'Capacità insufficiente'; end if;
    assegnati[migliore] := assegnati[migliore] + 1;
  end loop;
  return assegnati;
end $$;
revoke all on function private.fattura_riparto_monotono(numeric[], numeric) from public, anon, authenticated;
comment on function private.fattura_riparto_monotono(numeric[], numeric) is
  'Riparto D''Hondt monotono in centesimi; ordinare stabilmente le capacità e includere eventuale quota non attribuita. Non storicizza le allocazioni.';
