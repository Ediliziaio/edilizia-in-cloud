-- Torna alle due regole di prima; indici e funzioni nuove possono restare, nessuno li usa senza la pagina.
do $r$ declare v record; n int := 0; begin
  for v in select definizione from private.definizioni_sostituite where versione = '20300131219000' loop execute v.definizione; n := n + 1; end loop;
  if n = 0 then raise exception 'Definizioni precedenti non trovate'; end if;
end $r$;
