# Demo Azienda 2 — Operations OS, laboratorio nativo locale

Dalla radice della checkout:

```sh
node dev/operations-os360-local/start.mjs
```

Aprire http://127.0.0.1:8086/azienda.
Il launcher riavvia soltanto il laboratorio sintetico già preparato, preservandone
le prove. Avvia il processo separato dal terminale: la fine della chat non lo ferma.
Colima e i servizi devono restare accesi. PID/log privati in
`work/operations-os360/native/`; nessuna installazione di servizi al login.

È il frontend ufficiale con Auth GoTrue, PostgreSQL17, PostgREST e Storage reali,
su un database nuovo costruito da tutte le 6.726 migrazioni del main141274c3a.
Nessun dato cliente copiato. I nove profili selezionabili nella barra blu sono
identità sintetiche con vere sessioni e i permessi/RLS nativi. La selezione è
esclusiva del laboratorio di sviluppo e non appartiene alla build di produzione.

La barra in basso permette di aprire:

- **Regia**: priorità da gestire, agenda Oggi/Domani/7/14 giorni, fonti verificate e grafico su richiesta.
- **Attività**: ricerca/conteggi e paginazione server da50 righe.
- **Approvazioni**: flusso “OS360 · Conferma attività”, scheda **Impostazioni**,
  con governance, anteprima canonica e conferme persistenti. La prima proposta di
  prova è già stata confermata: il worker reale ha creato una sola attività.
- **App Campo**: selezionare **Capocantiere** per vedere Fine giornata, ricevuta
  materiali e revisione condivisa. “Invii e bozze” mostra le ricevute vocali.

Le nuove automazioni OS usano solo **Meta / Business API**. Gli invii esterni
restano bloccati. Il parser esegue il callback reale con vere ricevute/Storage,
ma provider vocale e pagamento sono **fixture fisse dichiarate**: la registrazione
non viene trascritta, non c'è spesa e il risultato è una bozza non approvata.
Realtime, cartografia esterna e altri Edge non collegati non sono collaudati:
le operazioni non disponibili falliscono esplicitamente, senza inoltro cloud.

Database/servizi condividono una rete Docker `none`, cron disattivati. CSP e fetch
browser/worker permettono solo l'origine locale. Il bridge trasporta richieste,
non inventa autorizzazioni né sostituisce le policy SQL. Cache Vite8086 dedicata.
Gli SQL OS sono candidati locali fuori dalle migrazioni canoniche: nessun deploy.
I vecchi `backend.mjs`, `setup.mjs` e relativi test su6547 sono fixture storiche
per test mirati; **app.mjs non li importa e il launcher nativo non li avvia**.

Verifiche riproducibili, con laboratorio acceso:

```sh
node scripts/operations-os360/test-native-permissions.mjs
node scripts/operations-os360/test-campo-voice-native.mjs
node --test dev/operations-os360-local/launcher.test.mjs dev/operations-os360-local/native-readiness.test.mjs
```

Non tutto il progetto dei13prompt è completo. Vedere
`docs/operations-os360/2026-12-03/VERIFICA_COPERTURA_2026-12-04.md` per la matrice
esistente/parziale/mancante, e `INCREMENTO_04.md` per le prove della versione corrente.

Incremento05: `node scripts/operations-os360/seed-regia-demo.mjs` prepara soltanto
scenari sintetici etichettati sotto vera sessione/RLS, senza cambiare scelte già fatte.
Le letture protette possono usare `/rest/v1` oltre a `/__os360/rest/v1`: entrambi
passano dallo stesso bridge con verifiche Host/Origin/loopback e dalle stesse RLS.
Verifica il reader e le proiezioni URL reali con `node scripts/operations-os360/test-regia-native.mjs`.
