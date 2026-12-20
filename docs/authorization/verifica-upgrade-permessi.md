# Collaudo locale delle migrazioni dei permessi

Una nuova installazione esegue i file SQL in ordine di versione. Un archivio già aggiornato può avere migrazioni più recenti di quelle del ramo da integrare. Per esempio, le rate miste e le scadenze dei cedolini possono essere già presenti quando viene applicato il controllo di Prima nota.

## Due prove indipendenti

Usare un motore Docker locale. Eseguire i comandi in sequenza dalla radice del worktree. Il primo ricostruisce la storia cronologica. Il secondo esegue prima la base Git selezionata, poi tutte le migrazioni residue in ordine di versione. Entrambi eseguono i contratti finali e le prove con dati sintetici.

```sh
python3 scripts/test-migration-history.py
EIC_LOCAL_UPGRADE_FROM=ab684e0976 python3 scripts/test-migration-history.py
```

Per una base successiva, usare l'identificativo immutabile del commit scelto per il confronto. Il controllo si interrompe se manca un file di base o se il suo contenuto è cambiato. Nessuna migrazione viene esclusa. Le prove usano PostgreSQL isolato dalla rete, con cron disattivato. Non importano dati di clienti.

## Risultati da controllare

- Verificare che entrambe le esecuzioni riportino lo stesso numero di migrazioni e nessuna correzione rinviata.
- Eseguire `PYTHONPATH=scripts python3 -m unittest scripts/test_migration_history_order.py` per controllare l'ordine e il rifiuto di basi modificate.
- La suite `actionPermissionsLedgerCanonicalSource.test.ts` confronta il codice di eliminazione e scrittura divisa nei due ordini e prova il rifiuto di modifiche inattese.
- La prova `action-permissions-payments-chain.sql` usa un totale di 122 euro con una rata di 22 euro già riconciliata. Deve respingere un pagamento di 101 euro e accettarne uno di 100, senza duplicare la rata.

Una differenza nella definizione di una funzione richiede il confronto del codice, dei privilegi e dei dati interessati. Conservare il controllo sul corpo originale e verificare separatamente il testo e la posizione delle modifiche pubblicate. Queste prove non certificano la corrispondenza con il registro delle migrazioni di un ambiente online.
