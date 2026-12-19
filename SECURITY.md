# Sicurezza

Edilizia in Cloud è un gestionale multi-azienda: nello stesso database
convivono i dati di imprese diverse, e la separazione non è affidata al
frontend. Questo documento descrive come è tenuta, e dove sono i guardiani che
se ne accorgono quando si rompe.

## Segnalare un problema

Chi trova una vulnerabilità scriva a `info@edilizia.io` con una descrizione del
problema e, se possibile, i passi per riprodurlo, **senza** pubblicarla. Il
repository non usa le GitHub Issues per le segnalazioni di sicurezza.

## Come sono tenuti i segreti

Nessun segreto sta nel codice, nel repository o in una tabella leggibile.

- **Vault di Postgres.** I segreti di piattaforma stanno in
  `vault.decrypted_secrets` col nome `platform_settings.<chiave>`. Un trigger li
  sposta a ogni scrittura e nella tabella `platform_settings` resta la riga
  vuota. È segreta ogni chiave con `_key`, `_secret`, `_token`, `_pass` o
  `_password` (`e_segreto_piattaforma()`); le chiavi pubbliche e gli indicatori
  no.
- **Si leggono solo per funzione**, dal ruolo di servizio:
  `impostazione_piattaforma()` e `impostazioni_piattaforma()`, e nelle edge
  function `getPlatformSetting` / `leggiImpostazionePiattaforma`. Una select
  diretta sulla tabella, per un segreto, restituisce il valore vuoto: è voluto.
- **I job pianificati non contengono segreti in chiaro.** `cron.job.command` è
  una tabella leggibile e un dump se la porterebbe via: l'header
  `x-cron-secret` si legge dal Vault al momento della chiamata.
- **Il PIN dei numeri WhatsApp** (verifica in due passaggi su Meta) sta nel
  Vault e lo legge solo `pin_numero_whatsapp(id)` dal ruolo di servizio.
- `.env.example` elenca i nomi delle variabili con valori finti. Il `.env` reale
  non è versionato, e il controllo è automatico: nessun token vero è mai stato
  committato (verificato il 07/12/2026 su tutto l'albero).

## Separazione fra aziende

- **RLS attiva su ogni tabella con `company_id`.** Non esiste tabella di dati
  aziendali leggibile senza una regola.
- **Permessi per colonna dove il dato è sensibile anche dentro l'azienda.** Su
  `campo_rapportini` il ruolo `authenticated` non ha `costo_manodopera` né
  `presenze_registrate`; su `order_work_phases` non ha `importo_venduto`; su
  `order_work_phase_voci` non ha `importo`, `costo_manodopera`,
  `costo_materiali`; su `ai_whatsapp_numbers` non ha token né PIN. Il browser
  legge quelle colonne solo attraverso viste che le mascherano secondo i
  permessi. Conseguenza voluta: un `select("*")` su quelle tabelle **fallisce
  per tutti**, amministratori compresi.
- **Funzioni `SECURITY DEFINER` chiuse per default.** Una funzione nuova nasce
  con `REVOKE ALL … FROM PUBLIC, anon` e un `GRANT` esplicito. Le RPC che devono
  restare pubbliche (firma di un documento via token, form, slot calendario,
  sonda del battito) sono elencate **con il motivo scritto** in
  `funzioni_pubbliche_di_proposito`; la vista `v_funzioni_aperte_ad_anon` mostra
  cosa è aperto adesso, e una riga con motivo `NON CLASSIFICATA` è un errore da
  correggere.

## I guardiani

Non sono documenti: sono controlli che diventano rossi da soli.

| Guardiano | Cosa sorveglia |
|---|---|
| `v_regole_che_pretendono_la_riga` | deve restare vuota: elenca le regole RLS che pretendono di rileggere la riga che si sta inserendo, difetto che rifiuta la creazione a tutti |
| `src/test/security/rigaAppenaCreata.test.ts` | tiene ferme quelle correzioni: una `CREATE OR REPLACE` successiva non può rimettere il corpo vecchio in silenzio |
| `vistePermessiDiChiLegge` | sorveglia il `security_invoker` delle viste nei due versi: toglierlo mostra i dati di tutti, metterlo dove non va rende la vista illeggibile a chiunque |
| `admin_backup_tabelle_scoperte()` | deve restare vuota: se una tabella che la purga cancella non finisce nel backup, lo dice |
| `funzioniChiamateSenzaJwt`, `censimentoEdgeAccessi` | le edge function raggiungibili senza autenticazione e con quale controllo |
| `ops-canarino` | il battito della piattaforma: cron, code, credito AI, errori dei provider |
| workflow `sentinella-database` | salute e saturazione del database |

La suite `test:critical` riunisce i controlli che non devono mai diventare rossi
e gira a ogni push sul ramo principale.

## Autenticazione e sessioni

Autenticazione gestita da Supabase Auth. Le sessioni si possono revocare
dall'area amministrativa; la disconnessione automatica scatta dopo 45 giorni di
inattività; il blocco di un utente gli impedisce l'accesso senza cancellargli
l'account, e la purga di un'azienda non cancella gli account `auth`, così un
ripristino da backup li ritrova.

## Backup e ripristino

Un backup settimanale per azienda (domenica, 02:30 UTC) produce un JSON in
`company-exports`. Il contenuto è deciso da `admin_catalogo_backup()`: tutto ciò
che la purga cancellerebbe, meno le esclusioni scritte una per una col motivo.
Il ripristino ha due modi: `prova`, che ricostruisce tutto in uno schema
temporaneo, conta le righe e lo butta via senza toccare i dati veri; e `reale`,
tutto o niente, solo su un'azienda già purgata, con un controllo finale su ogni
chiave esterna che annulla l'operazione se qualcosa non torna.

**Un backup che non ha passato la prova non è un backup.**

## Dipendenze

Censimento delle licenze e distinta dei componenti in `THIRD_PARTY_NOTICES.md` e
`docs/sbom.json`, rigenerabili con `node scripts/genera-sbom.mjs`. Le
installazioni sono sempre a lockfile bloccato (`bun install --frozen-lockfile`),
sia in locale sia nei nove job del CI: nessuna dipendenza cambia versione da
sola.
