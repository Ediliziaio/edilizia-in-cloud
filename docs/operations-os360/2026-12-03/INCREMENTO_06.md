# Incremento 06 — risorse, prontezza comune, Programmazione e Mappa

4 dicembre 2026. Baseline `141274c3a` più lavoro locale preservato. Solo
laboratorio sintetico Demo Azienda 2: nessun push, deploy, migrazione, invio o
modifica dei clienti. Gli allegati restano requisiti unitari del piano OS360;
questo incremento non completa tutti i tredici master prompt.

## Un solo contratto operativo

`operations/readiness.ts`, `resourceReadiness.ts`, `readReadiness.ts` e
`useProntezzaOperativa` condividono sei stati, versione di regola, giorno,
identità della commessa, motivi e provenienza/tempo delle fonti. Regia,
Programmazione e Mappa consumano lo stesso risultato. Non duplicano il planner,
HR, i materiali, le regole SQL o il motore delle automazioni.

Il reader usa sessione GoTrue reale, RLS e proiezioni protette ufficiali.
Verifica la visibilità corrente degli ordini prima di mostrare identificativi,
nomi o coordinate. Legge programma salvato e preflight nativi, confronta le
versioni e riusa `planMaterial`. Bozza, assenza approvata, mezzo fuori servizio,
risorse mancanti e copertura materiali incompleta restano spiegabili.
Le fonti negata, errore, ignota e troncata non diventano zero o via libera.
Una prova positiva di blocco autorizzata può emergere anche da lettura parziale,
indicata esplicitamente. Non vengono lette motivazioni sanitarie o retribuzioni.

Query per attore/tenant/view-as/permessi/giorno/ordini/versione; AbortSignal,
nessun recupero di payload precedente durante refetch/errore, TTL120s e polling
60s soltanto in primo piano. Limiti100 ordini e1000 interventi, troncamento
segnalato. Il consumer Regia riusa la giornata Europe/Rome.

**Sicurezza e prerequisiti restano ignoti:** il reader effettivo non certifica
`pronto` finché queste fonti non hanno contratti completi e autorizzati. La
copertura di tutti i sei stati nel calcolo puro non certifica l'intero cantiere.

## Interfacce e semplicità

Panel comune «Prima di partire»: stato sintetico, quattro filtri, sei righe
per pagina e dettagli progressivi con motivi e fonti. Integrato nella Regia e
nel pianificatore esistente; nessun nuovo cruscotto o azione automatica.
Programmazione conserva autosave, conflitti PT409 e pubblicazione nativi.
Bozza non salvata/conflitto mascherano i risultati del vecchio piano.

La Mappa usa gli stessi stati per pin e lista, coordinate correnti confermate,
selezione coerente e lista progressiva24 righe. Le commesse senza coordinate
restano in elenco. Nomi persone/mezzi letti in batch autorizzati, senza fallback
legacy. GPS storico spento per impostazione iniziale, attivabile solo con
permessi espliciti: una timbratura non è posizione attuale. Routing opt-in,
limite10 percorsi e cache separata per identità/permessi. Nessun tracking nuovo.

Al rinnovo delle fonti il filtro resta selezionato, mentre dati, mappa, GPS e
selezione precedenti scompaiono; GPS e routing richiedono un nuovo opt-in.
Cambi di identità/azienda/giorno/permessi azzerano lo stato privato.
La revisione ha riprodotto e fatto correggere questo difetto di lifecycle e la
divergenza di fuso orario della Regia. Nessun P0/P1 riprodotto aperto nel perimetro.

## Scenario locale ripetibile

Giornata2026-12-04, due interventi su due ordini sintetici, due persone e un
mezzo dimostrativo condiviso; piano salvato versione1, **BOZZA non pubblicata**.
Il mezzo è fuori servizio: entrambe le commesse risultano bloccate nei tre
consumer. Non sono state registrate presenze o ore per creare l'esempio.

`seed-programmazione-readiness-preview.mjs` non sovrascrive una giornata
esistente. `set-readiness-preview-vehicle.mjs --ripristina` può ripristinare il
solo mezzo sintetico tramite sessione/RLS, senza pubblicare il programma.
Prova assenza con pubblicazione solo dentro BEGIN/ROLLBACK e verifica finale
che bozza ed eventi persistenti non siano cambiati.

URL locale:
- `/azienda` — Regia con prontezza comune;
- `/azienda/ordini?tab=programmazione&giorno=2026-12-04&vista_programmazione=cantieri`;
- stesso URL con `vista_programmazione=mappa`.

Il backend PostgreSQL/Auth/REST/Storage è reale e isolato in rete `none`.
La cartografia esterna non è disponibile nel laboratorio: punti e lista restano
consultabili su sfondo neutro con avviso esplicito, non con tile finte.
Nessun servizio esterno a pagamento o invio WhatsApp eseguito. Le nuove
automazioni OS restano Meta, WhatsApp Locale escluso.

## Verifiche e residuo

Le evidenze definitive di test applicativi, TypeScript, lint, build completa,
controlli HTTP nativi, revisione indipendente e browser sono registrate in
`work/operations-os360/increment06-validation.json` dopo il freeze.
Rapporti degli autori e revisore: `20261204-{readiness-resources,
programmazione-readiness,mappa-readiness,increment06-independent-review}.md`
nella stessa cartella work.

Restano aperti sicurezza/prerequisiti/extra, integrazione nella singola Commessa,
lifecycle completo delle automazioni, nuovi layer richieste/consegne, Realtime,
provider reali e benchmark p50/p95 dell'intera applicazione. Nessuna dichiarazione
di completamento OS360 o autorizzazione al rilascio deriva da questo incremento.
