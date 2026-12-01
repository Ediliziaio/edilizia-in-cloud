-- ============================================================================
-- Un ritiro Ri.Ba. si riconosce dall'operazione, non dal numero (01/12/2026)
-- ----------------------------------------------------------------------------
-- Su Impresa Vulcano c'è un addebito del 07/09/2026 da 14.623,73 € che NON
-- compariva in nessuna riga di `riba_quadratura_distinte`: né come distinta con
-- scarto, né fra le righe residue. Non è il caso della distinta senza rate —
-- quello si vede bene (il 31/08 e il 24/09 escono con zero rate e il loro
-- scarto). Questo spariva del tutto.
--
-- La causale è:
--   «RITIRO DISPOSIZIONE ELETTRONICA RIBA RITIRO DISPOSIZIONE ELETTRONICA RIBA
--    PER NUMERO 0593858599 SCADUTA IL 5/09/26 CREDITORE CAME S.R.L. RIF»
--
-- e il riconoscimento cercava `%RITIRO DISPOSIZIONE ELETTRONICA RIBA PER N.%`,
-- col punto. «PER NUMERO» non ha il punto dopo la N: il movimento non veniva
-- classificato come Ri.Ba. E perché nessuno se ne accorgesse, era anche
-- `reconciled`, quindi fuori anche dalle «uscite in banca da abbinare», che
-- contano solo le `pending`. Invisibile da tutte e due le parti.
--
-- Sono i 14.623,73 € della terza Ri.Ba. della fattura 101 di CAME (43.871,20 €
-- in tre), che da noi era una rata sola: il caso da cui nasce tutto il lavoro
-- sulla riconciliazione.
--
-- **Un ritiro si riconosce dall'operazione, non dalla forma del riferimento che
-- segue.** La banca scrive il numero della distinta come le pare — «PER N.
-- 0015 DEL 31/08/26», «PER NUMERO 0593858599 SCADUTA IL …» — e ogni variante
-- nuova sarebbe un altro pagamento che sparisce in silenzio.
--
-- Controllato su tutta la piattaforma prima di allargare: i movimenti con
-- «RITIRO DISPOSIZIONE ELETTRONICA RIBA» sono sei, cinque già riconosciuti e
-- questo. Niente altro entra. In particolare NON entra l'insoluto, che la banca
-- scrive «INSOLUTO RIBA INSOLUTO RIBA PER NR. 2 EFFETTI»: è un'altra cosa (un
-- effetto tornato indietro) e non è un ritiro.
--
-- Si innesta sulle funzioni come stanno adesso, invece di riscriverle: il
-- riconoscimento vive in due posti (`private.distinte_addebiti` e
-- `public.distinta_proposta`) e altre sessioni le stanno cambiando. Così la
-- correzione non riporta indietro il loro lavoro.
-- ============================================================================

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
    -- Nessuna funzione da correggere: o è già fatta, o il riconoscimento è
    -- stato riscritto altrove. Non è un errore, ma la prova qui sotto deve
    -- comunque trovare zero occorrenze del vecchio modello.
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
