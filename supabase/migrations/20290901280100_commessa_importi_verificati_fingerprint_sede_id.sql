-- Causa reale del 42501 in CI ("Complete offline database reconstruction",
-- fixture commercial-financial-activation.sql e analoghe) E in produzione,
-- da oggi (09/12/2026): la migrazione 20290901280000 ha cambiato il corpo del
-- clone RLS di commessa_salva (private.commercial_rls_rpc_<oid>, trovato
-- dinamicamente per schema+prefisso+firma+frammento «commessa_salva:») per
-- aggiungere sede_id. Cambiare il corpo cambia il suo md5(prosrc), e la
-- whitelist private.commessa_importi_lettori_verificati teneva ancora
-- l'hash VECCHIO per quella funzione. Il trigger zz_commessa_importi_guardia
-- (su commercial_resource_policies e su marketing_calendars.booking_settings)
-- legge private.commessa_importi_lettori_scoperti, che considera "scoperta"
-- (non verificata) ogni funzione non-SECURITY DEFINER, eseguibile da
-- authenticated, il cui corpo cita "orders" e una colonna protetta di
-- private.office_projection_fields (qui tetto_importo, già presente prima
-- del patch sede_id), quando l'hash registrato non coincide più col corpo
-- attuale. Risultato: ogni INSERT/UPDATE su commercial_resource_policies
-- (salvare l'accesso di un ruolo a una pipeline/calendario/campagna/report/
-- automazione — pagina permessi commerciali) o su booking_settings di un
-- calendario di prenotazione va in 42501 «Prima di configurare l'accesso
-- commerciale vanno sistemate le funzioni...», per TUTTI, titolare compreso.
--
-- Non è un buco di permessi: la rottura è nel verso opposto, una guardia
-- anti-regressione troppo severa perché nessuno le ha detto che il corpo
-- (legittimamente) è cambiato. La correzione riallinea il fingerprint della
-- stessa funzione trovata dinamicamente da 20290901280000 (stesso criterio:
-- schema private, prefisso commercial_rls_rpc_<oid>, non SECURITY DEFINER,
-- corpo con «commessa_salva:»), senza toccare il trigger né la vista.
--
-- Provato prima/dopo in una transazione annullata sul database reale
-- (rsbrguhkodgnqfomrevo): PRIMA un insert di prova su
-- commercial_resource_policies falliva con 42501 citando esattamente
-- private.commercial_rls_rpc_603538; DOPO questo riallineamento lo stesso
-- insert passa e private.commessa_importi_lettori_scoperti torna a 0 righe.
-- Deve continuare a funzionare: il titolare/company_admin che configura
-- l'accesso commerciale, qualunque pipeline/calendario esistente, e il
-- resto delle 35 funzioni clonate (nessuna toccata da questa migrazione).
set local lock_timeout = '3s';

do $patch$
declare
  r record;
  v_trovate integer := 0;
begin
  for r in
    select p.oid, n.nspname, p.proname, md5(p.prosrc) as v_md5_attuale
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'private'
       and p.proname ~ '^commercial_rls_rpc_[0-9]+$'
       and not p.prosecdef
       and p.prosrc ilike '%commessa_salva:%'
  loop
    v_trovate := v_trovate + 1;

    update private.commessa_importi_lettori_verificati
       set body_md5 = r.v_md5_attuale,
           verificato_il = now()::date,
           motivo = 'Riallineato dopo 20290901280000 (sede_id aggiunto a commessa_salva): '
                    || 'stesso corpo verificato in precedenza, solo con sede_id in più '
                    || 'nella whitelist e nell''UPDATE SET — nessuna nuova lettura/scrittura '
                    || 'di importi. Vedi 20290901280100.'
     where funzione = r.nspname || '.' || r.proname;

    if not found then
      insert into private.commessa_importi_lettori_verificati(funzione, body_md5, verificato_il, motivo)
      values (
        r.nspname || '.' || r.proname,
        r.v_md5_attuale,
        now()::date,
        'Verificato con 20290901280100 dopo il patch sede_id di commessa_salva (20290901280000).'
      );
    end if;
  end loop;

  if v_trovate <> 1 then
    raise exception 'commessa_importi_verificati_fingerprint_sede_id: attesa 1 funzione (clone RLS di commessa_salva), trovate %', v_trovate;
  end if;
end
$patch$;

-- Guardia di non-regressione: dopo il riallineamento la vista delle funzioni
-- "scoperte" deve restare vuota. Se non lo è, qualcosa (questa migrazione o
-- un patch successivo a mano) ha lasciato un fingerprint disallineato, e la
-- migrazione stessa deve fermarsi qui piuttosto che lasciare l'azienda
-- bloccata al primo salvataggio di un permesso commerciale.
do $verifica$
declare v_scoperte text;
begin
  select string_agg(funzione, ', ') into v_scoperte
    from private.commessa_importi_lettori_scoperti;
  if v_scoperte is not null then
    raise exception 'commessa_importi_verificati_fingerprint_sede_id: restano funzioni scoperte dopo il riallineamento: %', v_scoperte;
  end if;
end
$verifica$;
