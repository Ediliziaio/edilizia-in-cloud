-- «Lavori extra» al posto di «variante» nei messaggi scritti dal database (26/12/2026).
--
-- Il titolare ha chiesto una sola dicitura per il lavoro in più su un contratto: «lavori extra». L'interfaccia è già
-- cambiata; restavano gli errori, gli avvisi, le note e i nomi dei file che scrivono le funzioni SQL.
--
-- Cambiano solo frasi: nessun calcolo, permesso, colonna, codice d'errore o dato già salvato. Restano com'erano:
--   - le chiavi tecniche ('variante' come origine delle voci, 'variante:<id>' dei file su Drive, 'variante.numero' …);
--   - la perizia di variante dei lavori pubblici (computo contrattuale e materiali che ne derivano);
--   - le varianti di prodotto, listino, planimetria e annunci.
--
-- Le funzioni si cercano dalla frase e non dal nome: quelle commerciali (commercial_raw_rpc_…, commercial_rls_rpc_…) hanno
-- nel nome un numero che cambia da un database all'altro. Se una frase non c'è più, né vecchia né nuova, ci si ferma.
-- Si può rilanciare: la seconda volta non fa niente.
set local lock_timeout='3s';
set local statement_timeout='60s';

-- La definizione che si sostituisce resta in private.definizioni_sostituite:
-- supabase/rollback/20300131040000_dicitura_lavori_extra.sql rimette quella.
do $dicitura$
declare
  r record; v_oid oid; v_quali oid[]; v_impronta text;
begin
  for r in select * from (values
  -- lavori extra della commessa
  ($v$'La variante non è più da firmare.'$v$, $n$'Il lavoro extra non è più da firmare.'$n$),
  ($v$'La variante non è di questa azienda.'$v$, $n$'Il lavoro extra non è di questa azienda.'$n$),
  ($v$'Non hai il permesso di modificare questa variante.'$v$, $n$'Non hai il permesso di modificare questo lavoro extra.'$n$),
  ($v$'Variante non trovata'$v$, $n$'Lavoro extra non trovato'$n$),
  ($v$'Variante non più approvabile'$v$, $n$'Lavoro extra non più approvabile'$n$),
  ($v$'La variante non può essere annullata'$v$, $n$'Il lavoro extra non può essere annullato'$n$),
  ($v$'Variante #'||$v$, $n$'Lavoro extra n. '||$n$),
  ($v$'Dalla variante n. ' || v.numero_odv || ', approvata il '$v$, $n$'Dal lavoro extra n. ' || v.numero_odv || ', approvato il '$n$),
  ($v$, 'Variante.pdf',$v$, $n$, 'Lavoro extra.pdf',$n$),
  ($v$'Variante n. ' || coalesce($v$, $n$'Lavoro extra n. ' || coalesce($n$),
  ($v$' approvata dal committente'$v$, $n$' approvato dal committente'$n$),
  ($v$' rifiutata dal committente'$v$, $n$' rifiutato dal committente'$n$),
  ($v$'Firmata da ' else 'Risposta di '$v$, $n$'Firmato da ' else 'Risposta di '$n$),
  ($v$vanno registrate come variante di quella commessa.$v$, $n$vanno registrate come lavoro extra di quella commessa.$n$),
  ($v$rivedi i costi o chiedi una variante'$v$, $n$rivedi i costi o chiedi un lavoro extra'$n$),
  ($v$cambia il saldo dovuto per via delle varianti.$v$, $n$cambia il saldo dovuto per via dei lavori extra.$n$),
  ($v$Serve prima una variante o un atto aggiuntivo.$v$, $n$Serve prima un lavoro extra o un atto aggiuntivo.$n$),
  -- venduto delle fasi
  ($v$Con questo importo contratto e varianti approvate (%s €)$v$, $n$Con questo importo contratto e lavori extra approvati (%s €)$n$),
  ($v$'Le fasi superavano contratto e varianti: il venduto$v$, $n$'Le fasi superavano contratto e lavori extra: il venduto$n$),
  ($v$supera contratto e varianti approvate (%s €) di %s €. Riduci gli importi, approva la variante,$v$,
   $n$supera contratto e lavori extra approvati (%s €) di %s €. Riduci gli importi, approva il lavoro extra,$n$),
  ($v$supera contratto e varianti approvate. Chiedi$v$, $n$supera contratto e lavori extra approvati. Chiedi$n$),
  -- contratti con le ditte in subappalto
  ($v$le voci affidate si cambiano con una variante.$v$, $n$le voci affidate si cambiano con un lavoro extra.$n$),
  ($v$non si tolgono dall''elenco, si cambiano con una variante.$v$, $n$non si tolgono dall''elenco, si cambiano con un lavoro extra.$n$),
  ($v$importo, condizioni e firma si cambiano solo con una variante.$v$, $n$importo, condizioni e firma si cambiano solo con un lavoro extra.$n$),
  ($v$serve un percorso di variante, non la riscrittura della base$v$, $n$registra un lavoro extra, la base non si riscrive$n$),
  ($v$oltre l’affidamento: autorizza prima una variante$v$, $n$oltre l’affidamento: autorizza prima un lavoro extra$n$),
  ($v$oneri e il motivo della variante$v$, $n$oneri e il motivo del lavoro extra$n$),
  ($v$oppure registra una variante in aumento$v$, $n$oppure registra un lavoro extra in aumento$n$),
  ($v$'Variante: '||btrim(p_motivo)$v$, $n$'Lavoro extra: '||btrim(p_motivo)$n$),
  ($v$'Variante: ' || btrim(p_motivo)$v$, $n$'Lavoro extra: ' || btrim(p_motivo)$n$),
  ($v$si cambia con una variante del contratto.$v$, $n$si cambia con un lavoro extra del contratto.$n$),
  ($v$si toglie con una variante del contratto.$v$, $n$si toglie con un lavoro extra del contratto.$n$),
  ($v$scrivi il motivo della variante.$v$, $n$scrivi il motivo del lavoro extra.$n$),
  ($v$(misure e SAL), poi la variante sulle voci.$v$, $n$(misure e SAL), poi il lavoro extra sulle voci.$n$),
  ($v$Una voce della variante non è affidata$v$, $n$Una voce del lavoro extra non è affidata$n$),
  ($v$Una voce della variante è in un altro$v$, $n$Una voce del lavoro extra è in un altro$n$),
  ($v$compare due volte nella variante.$v$, $n$compare due volte nel lavoro extra.$n$),
  ($v$Quantità e prezzo della variante:$v$, $n$Quantità e prezzo del lavoro extra:$n$),
  ($v$La variante toglierebbe tutte le voci:$v$, $n$Il lavoro extra toglierebbe tutte le voci:$n$),
  ($v$rifai l''elenco lavori prima della variante.$v$, $n$rifai l''elenco lavori prima del lavoro extra.$n$),
  ($v$del contratto: serve prima una variante'$v$, $n$del contratto: serve prima un lavoro extra'$n$),
  ($v$si cambiano con una variante (pulsante «Variante» o$v$, $n$si cambiano con un lavoro extra (pulsante «Lavoro extra» o$n$),
  ($v$prima va tolta dal contratto con una variante.$v$, $n$prima va tolta dal contratto con un lavoro extra.$n$),
  -- quello che legge Silvio
  ($v$'una variante'$v$, $n$'un lavoro extra'$n$),
  ($v$'una variante in preparazione'$v$, $n$'un lavoro extra in preparazione'$n$),
  ($v$Venduto = contratti più varianti,$v$, $n$Venduto = contratti più lavori extra,$n$),
  ($v$(contratto più varianti approvate)$v$, $n$(contratto più lavori extra approvati)$n$),
  ($v$imponibile con le varianti approvate;$v$, $n$imponibile con i lavori extra approvati;$n$),
  -- permessi per azione
  ($v$Le copie firmate e le approvazioni varianti richiedono$v$, $n$Le copie firmate e le approvazioni dei lavori extra richiedono$n$)
  ) f(vecchia,nuova) loop
    select array_agg(p.oid) into v_quali from pg_proc p join pg_namespace s on s.oid=p.pronamespace
     where s.nspname in ('public','private') and p.prokind in ('f','p') and strpos(p.prosrc,r.vecchia)>0;
    if v_quali is null and not exists(
      select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace
       where s.nspname in ('public','private') and strpos(p.prosrc,r.nuova)>0) then
      raise exception 'Frase non trovata, la funzione è cambiata: rileggerla prima di riscriverla (%)',r.vecchia;
    end if;
    foreach v_oid in array coalesce(v_quali,'{}'::oid[]) loop
      insert into private.definizioni_sostituite(versione,oggetto,definizione)
        values ('20300131040000',v_oid::regprocedure::text,pg_get_functiondef(v_oid)) on conflict do nothing;
      select md5(prosrc) into v_impronta from pg_proc where oid=v_oid;
      execute replace(pg_get_functiondef(v_oid),r.vecchia,r.nuova);
      -- Chi legge gli importi delle commesse è riconosciuto anche dall'impronta del testo: cambiano solo parole, la segue.
      if to_regclass('private.commessa_importi_lettori_verificati') is not null then
        update private.commessa_importi_lettori_verificati l set body_md5=md5(p.prosrc)
          from pg_proc p where p.oid=v_oid and l.funzione=p.pronamespace::regnamespace::text||'.'||p.proname and l.body_md5=v_impronta;
      end if;
    end loop;
  end loop;
end $dicitura$;
