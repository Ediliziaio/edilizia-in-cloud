# Permessi per azione: messa in produzione

Stato al 08/12/2026. Ramo `codex/permessi-completi-20261203`: 181 migrazioni `202909*`,
65 edge function, circa 865 file del frontend. In produzione non c'è ancora niente
(ultima migrazione applicata `20290827100000`, nessun trigger `zz_authorization_*`).

## Perché si può fare senza togliere niente a nessuno

- Il «nega» scatta solo con una regola esplicita salvata per quella persona. Oggi nessuna.
- Le regole non si possono salvare finché `binding_ready` è spento (lo è per tutte le 410 azioni).
- Amministratori, servizi e cron passano sempre.
- L'interfaccia nasconde un pulsante solo con un «nega» esplicito.
- La prova `scripts/fixtures/action-permissions-nessuna-regola.sql`, nella verifica CI sullo
  schema completo, fa scrivere una dipendente senza regole e un servizio su ogni tabella con un
  trigger `zz_authorization_*` (inserimento, ogni colonna, cancellazione): nessun trigger deve
  fermarli.

## Ordine

Il database prima del codice: il frontend nuovo chiama RPC che nascono nelle migrazioni, e le
migrazioni senza regole non cambiano il comportamento del frontend vecchio.

### 0. Prima di partire
1. Verifica CI verde sull'ultimo commit (tag `verify-master-db-permessi-NN-<sha>`).
2. Ramo riallineato all'ultimo `origin/main`, poi di nuovo la verifica.
3. Suite intera confrontata con main (i rossi preesistenti vanno tolti dal confronto).
4. Revisione con l'agente `revisore-pubblicazione` sui soli file del ramo.

### 1. Migrazioni in produzione (di sera, a basso traffico)
- Una alla volta con `apply_migration`, in ordine di versione, e subito dopo, **in una chiamata
  separata**, il riallineamento della versione (`update supabase_migrations.schema_migrations
  set version='<file>' where name='<nome>' and left(version,4)='2026'`).
- Ogni file ha già `SET LOCAL lock_timeout='3s'`: se trova la tabella occupata fallisce invece di
  bloccare. Si riprova più tardi, non si alza il tempo.
- A blocchi (contesto e runtime; campo; commesse; contabilità; email/SMS/WhatsApp; lotti A-F e
  fase 3), con un controllo dopo ogni blocco: errori in `postgres_logs`, scritture che passano
  (`v_regole_che_pretendono_la_riga` vuota, nessun 42501 nuovo nei log di PostgREST).
- Se un blocco va storto: la migrazione fallita non lascia niente (transazione); le precedenti
  restano e sono inerti finché non ci sono regole.

### 2. Codice
- Merge del ramo su `main` dopo il blocco 1 completo: parte il deploy di Cloudflare Pages e il
  job delle edge function. Il controllo Supabase Preview deve trovare il registro già allineato.
- Controllo del chunk delle pagine permessi online e di una scrittura vera per area.

### 3. Osservazione
Qualche giorno con tutto acceso ma `binding_ready` spento: deve cambiare niente.

### 4. Accensione (fase 4, solo col via del titolare)
- `binding_ready=true` per dominio, prima su un'azienda di prova (Demo Azienda 2), poi sulle altre.
- Per ogni dominio: un «nega» salvato su un utente di prova, la scrittura fermata, il «togli»
  che la riapre.
- La delega (capacità già scritte per email, SMS, WhatsApp, commesse) si accende dopo, a parte.
