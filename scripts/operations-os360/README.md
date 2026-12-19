# Fixture PostgreSQL OS360

Solo loopback, password e dati sintetici, database temporaneo eliminato al termine.
Nessun URL/DSN cloud viene letto dai runner. Non collegare il frontend a questi dati:
non è un emulatore Supabase né il replay completo delle migrazioni.

Usa gli strumenti pinned già presenti sotto `work/commercial-access/postgres-tool`
(preparabili tramite `node scripts/commercial-native/setup.mjs`, se mancanti).

```sh
node scripts/operations-os360/start-postgres.mjs
```

Il server dedicato usa 127.0.0.1:6547, directory ignorata
`work/operations-os360/security-pg/data`, PostgreSQL17.11, fsync disattivato soltanto
per fixture. Non riusa la porta6545 del precedente laboratorio commerciale.
Lascia il processo attivo; Ctrl+C lo arresta senza toccare altri progetti.

In un'altra shell, dalla radice repository:

```sh
node scripts/operations-os360/test-documento-trash-native.mjs --reproduce-only
node scripts/operations-os360/test-documento-trash-native.mjs
```

Il primo comando dimostra il diniego prima del candidato; il secondo ricrea il
factory RPC reale e il trigger fiscale reale, applica il candidato locale e
verifica casi leciti/negati. La matrice dei permessi è sintetica per esporre
separatamente i confini. Non certifica tutte le policy native installate: il
candidato rimane fuori `supabase/migrations` e non pronto per produzione.

## Regressione applicativa locale

`node scripts/operations-os360/verify-application.mjs` esegue l’elenco esplicito application-tests.json (fixture/provider simulati, un worker) e poi il controllo TypeScript dei sei entrypoint UI e delle dipendenze reali. Non accede al database cloud, non installa pacchetti, non cambia baseline, non invia messaggi. Non equivale alla suite globale o al replay Supabase completo.

`--tests-only` e `--types-only` permettono di ripetere il singolo controllo. La build completa resta separata: `npm run build`, con i guard di risorsa originali.

## Demo Azienda 2 con backend locale

La procedura isolata e i confini sono in `dev/operations-os360-local/README.md`. La nuova Regia richiede il candidato RPC caricato dal setup locale. Il frontend ufficiale8086 usa soltanto dati sintetici.
