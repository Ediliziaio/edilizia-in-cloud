# Gare — concorrenza e interruzioni reali, 28 novembre 2026

Collaudo locale concluso nel perimetro caricamenti, compilazione, salvataggio
DGUE e consegna interna al revisore. Nessun push, deploy, acquisto, firma o invio.
Le Commesse non sono state modificate.

## Esecuzione coordinata

| Responsabile | Modello effettivo | Consegna | Stato |
| --- | --- | --- | --- |
| CONC-TPL | GPT-6.2 Sol, high | Compilazione, versioni, recupero dopo arresto | Chiuso |
| CONC-SAVE | GPT-6.2 Sol, high | Upload, DGUE, revisione atomica e relativi test | Chiuso |
| Coordinatore | Modello host | Harness HTTP, prova reale, integrazione e dati originali | Chiuso |
| REV-CONC | GPT-6.2 Astra, high | Nuova revisione indipendente | Chiuso |

## Metodo e riscontri iniziali

Due processi worker indipendenti, due sessioni Auth distinte dello stesso utente
e un secondo attore sintetico con ruolo editor. PostgREST, PostgreSQL e Storage
sono quelli reali del laboratorio su 127.0.0.1:55431. I worker QA hanno porte
casuali, separate dal servizio ordinario 9091. Nessun provider AI è chiamato.

Il proxy QA inoltra esclusivamente al loopback e interrompe il collegamento
prima dell'inoltro oppure dopo una risposta upstream 2xx completa. Le barriere
certificano due arrivi; la scadenza fa fallire la prova. Un caso arresta davvero
il processo con SIGKILL prima della pubblicazione e riprova da un nuovo processo.
I worker QA non possono eseguire il recupero globale dei job AI all'avvio:
quella scrittura non rientra nel perimetro del collaudo.

La baseline validata `baseline-987bc5d7.json` riproduce sei problemi su sette:
due v1 per richieste identiche, due v1 per valori concorrenti diversi, un file
non referenziato dopo interruzione dei metadati, un file dopo ACK Storage perso,
un originale senza record dopo anteprima fallita, documento in verifica senza
consegna valida dopo ACK perso. Il retry dopo ACK dei metadati perso era già
positivo. Le esecuzioni con setup incompleto non sono conteggiate come baseline.

## Correzioni applicate

- Riconoscimento dello stesso modello atomico; compilazione e aggiornamento
  della mappatura nella stessa transazione. Le revisioni provengono dalla scheda
  aperta dal compilatore. Richieste identiche riusano una bozza; valori diversi
  su una scheda obsoleta ricevono 409 e richiedono un aggiornamento esplicito.
- Tentativi di pubblicazione conservati in un registro privato, con manifest
  immutabile, ambito e revisione. La ripresa riconcilia il tentativo dopo perdita
  della risposta o arresto del processo, prima di compensare gli oggetti inutili.
- Caricamenti senza upsert, con verifica dell'impronta e percorso per famiglia,
  contenuto e occorrenza. Il file che perde una revisione resta recuperabile:
  il tentativo esplicito dalla testa aggiornata lo riusa come versione seguente.
  Gare, categorie e ritorno a contenuti storici mantengono percorsi compatibili
  con l'unicità del database.
- Consegna al revisore: controllo, stato e registro in una sola transazione.
  Retry dello stesso autore e della stessa richiesta recuperano la consegna;
  un diverso autore o payload non si appropria del risultato.
- DGUE: un ACK perso non provoca una seconda revisione; un payload diverso
  su revisione superata resta in conflitto. ZIP: riuso e recupero dei membri.

Le migrazioni 20290609100002 e 20290609100003 sono state preparate, verificate
in PGlite e revisionate indipendentemente, poi applicate **solo al laboratorio**
in transazione. Nessuna storia di migrazione remota è stata alterata. Le quattro
RPC pubbliche sono eseguibili soltanto da service_role, con controllo del ruolo
effettivo dell'attore; ledger e helper privati non sono accessibili ai client.
Nel PostgreSQL Supabase reale sono consentiti i set_config locali al corpo ma
non le clausole SET dei claim nel CREATE FUNCTION: la differenza rispetto alla
prima fixture PGlite è stata verificata e corretta senza ampliare i privilegi.

## Risultato finale

`verify-15432569.json`: **18/18 prove HTTP reali passate**.

1. Prima compilazione identica simultanea: una sola bozza.
2. Valori diversi sulla stessa revisione: un successo e un conflitto.
3. Interruzione prima dei metadati e retry.
4. Risposta Storage persa dopo il commit e recupero.
5. Risposta metadati persa dopo il commit e recupero.
6. Anteprima interrotta e ripresa senza residui.
7. Risposta di consegna persa e replay senza duplicazione.
8. Risposte DGUE concorrenti: un solo aggiornamento.
9. ACK DGUE perso: replay identico, rifiuto del payload diverso.
10. Versione successiva concorrente: un solo figlio.
11. ACK pubblicazione perso: una sola bozza.
12. Consegna identica simultanea: un solo controllo.
13. Scheda obsoleta dopo salvataggio altrui e aggiornamento legittimo.
14. Riconoscimento e compilazione simultanei da fonte nuova.
15. Interruzione prima della pubblicazione SQL e recupero.
16. SIGKILL prima della pubblicazione, nuovo processo e recupero.
17. Due file v2 diversi, conflitto e recupero esplicito del perdente come v3.
18. Replay della consegna da un altro attore rifiutato.

Cinque perdite socket sono certificate dopo upstream 2xx; i percorsi di recupero
completati non hanno lasciato oggetti senza riferimento. La revisione indipendente
ha controllato i report reali, i difetti riprodotti e le correzioni, rieseguendo
entrambi gli script SQL e i test mirati. Nessun rilievo bloccante residuo nel
perimetro verificato.

Suite integrate: **247 test interfaccia in 47 file, 173 backend, 8 smoke**:
428 test passati. Smoke con Word, due DGUE e OCR, senza inferenza a pagamento.
SQL/PGlite: `scripts/test-gare-template-publication.mjs` e
`scripts/test-gare-handoff.mjs`, entrambi passati. Lint: zero errori e 14 avvisi
preesistenti; git diff --check passato. Il typecheck API mirato passa; quello
globale non è dichiarato superato perché ha esaurito l'heap predefinito.

Castelcovati è invariata nei record di partecipazione, documenti, requisiti,
fascicolo DGUE e presentazioni. Revisione 5, quattro consegne attuali, 47 risposte
complete, 139 non attive, zero risposte aperte e nessuna presentazione. Hash del
file principale Commesse invariato. Il localhost è stato verificato sulla
revisione con quattro documenti, dopo il riavvio del servizio aggiornato.

I sei bandi sintetici creati durante setup e prove sono marcati non pertinenti;
le quattro partecipazioni QA sono ritirate e conservate in archivio. Nessuna
cancellazione di dati o originali. La pipeline attiva conserva solo Castelcovati.

## Riproduzione e limiti

L'harness rifiuta endpoint diversi dal laboratorio e richiede opt-in esplicito:

```sh
GARE_REAL_CONCURRENCY=1 \
GARE_TRIAL_RUNTIME=/Users/agenteai/.local/share/edilizia-in-cloud/gare-local \
GARE_PYTHON=/Users/agenteai/.local/share/edilizia-in-cloud/gare-local/python/bin/python \
node dev/gare-local/concurrency/run.mjs verify
```

Occorrono le migrazioni locali installate e la cache PostgREST aggiornata: il
preflight verifica le RPC prima di creare una gara. Il comando crea nuove
fixture sintetiche e un account editor di prova locale; le credenziali restano
nel runtime privato. Non si usa sul progetto ospitato. Le prove sono ripetibili
ma non costituiscono un benchmark di carico prolungato o di failover fra macchine.

Un tentativo mai riproposto può conservare oggetti e manifest per il recupero;
non è stata introdotta cancellazione automatica degli originali. Restano da
validare l'accettazione su Sintel e le tredici verifiche reali della procedura.
Il successivo collaudo della concorrenza dei job AI e del recupero è concluso:
vedi [AI-CONCORRENZA-2026-11-28.md](AI-CONCORRENZA-2026-11-28.md).
Nessuna attestazione di ammissibilità deriva da queste prove tecniche.

Evidenze, copie antecedenti e log sono conservati privatamente in
`/Users/agenteai/.local/share/edilizia-in-cloud/gare-local/audits/2026-11-28-concurrency/`.
Nessun credito OpenRouter consumato. Token e costo degli agenti non sono esposti
dalla piattaforma e non vengono stimati.
