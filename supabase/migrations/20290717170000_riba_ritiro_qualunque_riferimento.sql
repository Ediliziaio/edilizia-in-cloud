do $innesto$
declare
  r record;
  vecchio constant text := 'RITIRO DISPOSIZIONE ELETTRONICA RIBA PER N.%';
  nuovo   constant text := 'RITIRO DISPOSIZIONE ELETTRONICA RIBA%';
  quante integer := 0;
begin
  for r in
    select p.oid, n.nspname, p.proname, pg_get_functiondef(p.oid) as def
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'private') and p.prokind = 'f'
       and position(vecchio in pg_get_functiondef(p.oid)) > 0
  loop
    execute replace(r.def, vecchio, nuovo);
    quante := quante + 1;
    raise notice 'Ritiro Ri.Ba.: riconoscimento allargato in %.%', r.nspname, r.proname;
  end loop;

  if quante = 0 then
    raise notice 'Ritiro Ri.Ba.: nessuna funzione da correggere.';
  end if;
end
$innesto$;

do $prova$
declare
  resta text;
begin
  select string_agg(n.nspname || '.' || p.proname, ', ')
    into resta
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private') and p.prokind = 'f'
     and position('RITIRO DISPOSIZIONE ELETTRONICA RIBA PER N.%' in pg_get_functiondef(p.oid)) > 0;

  if resta is not null then
    raise exception 'Il ritiro Ri.Ba. si riconosce ancora solo con «PER N.» in: %', resta;
  end if;
end
$prova$;

notify pgrst, 'reload schema';

