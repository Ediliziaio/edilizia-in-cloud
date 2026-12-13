# Collaudo locale Preventivi e Silvio AI — 2 dicembre 2026

> Aggiornamento del 2 dicembre 2026: il [collaudo successivo](./collaudo-build-lint-silvio-20261202.md) aggiorna build locale, lint, simulazioni AI e spaziatura. Il nuovo esito di compilazione riguarda il comando locale dedicato; il vecchio comando completo con prerender non è stato convalidato.


## Ambito e isolamento

Lavoro sul branch `codex/collaudo-preventivi-locale-20261201`, base `ec5d8e1c08263963929b55416d16a1677efd1738`. Nessun push, deploy, preview pubblicata o migrazione sul database remoto. Modifiche non committate. Questo rapporto riguarda Preventivi e Silvio AI incorporato nel computo, non una nuova verifica delle precedenti ricerche Fatture/Ordini.

Applicazione su `127.0.0.1:8080`, autenticazione utente esistente e provider AI reale configurato. Scritture dei preventivi di collaudo dirottate su PostgreSQL 17 isolato, attraverso l’adattatore QA in `work/preventivi-completamento-20261201/runtime/`. Scenari inventati e fonti pubbliche. L’inferenza usa il provider remoto: non è un’AI offline; uso e cronologia del provider possono essere registrati. Nessun preventivo/ordine aziendale salvato sul database remoto durante questi scenari.

## Funzioni completate e problemi corretti

- Stati indipendenti di quantità, materiale, vendita e costo; dati rinviati senza quantità o prezzi inventati. Zero intenzionale distinto dal dato mancante, anche dopo modifica in chat e riapertura.
- Bozze incomplete salvabili, riapribili e trasferibili esplicitamente dall’AI; accessori e alternative non confermate non diventano automaticamente lavorazioni fatturabili.
- Pannello Da completare per documento; gestione prezzi da listino e offerta ricevuta; provenienza del prezzo con snapshot e variazioni manuali. Sostituzione della singola riga nei suoi otto editor nativi.
- Costi e riferimenti riservati separati dai dati pubblici e dalle richieste AI. Controlli di permesso anche al salvataggio, RLS e vincoli sul database.
- Copie atomiche/idempotenti e revisioni concorrenti, senza trasferire firme o collegamenti operativi. Gli allegati binari generici non vengono fittiziamente copiati: richiesta esplicita con allegati non supportati rifiutata; copia senza allegati segnala le esclusioni.
- PDF preliminare e totali parziali coerenti; risolto importo complessivo erroneamente zero nelle clausole del contratto quando il preventivo è incompleto.
- Risolto errore reale `Invalid workerSrc type` che impediva la lettura visiva dei PDF in sviluppo; verificata nuovamente la chiamata AI dalla schermata richiesta.
- Risolto rifiuto SQL degli attributi opzionali serializzati come JSON null; verificato il payload effettivo del browser.
- Stabilizzata la normalizzazione delle bozze per evitare salvataggi ripetuti/conflitti fittizi alla riapertura.

## Simulazioni reali nella schermata richiesta

1. Bagno: scenario completo con lavorazioni preliminari, geometria nota e vecchi rivestimenti non misurati. Nessuna quantità inventata per le demolizioni. Prova mirata di due righe, trasferimento, revisione, applicazione e salvataggio locale. Prezzo manuale zero conservato e diverso da prezzo vuoto.
2. PDF sintetico quotato: bagno 3 × 2 m, porta 0,80 × 2,10 m, rivestimento alto 2,10 m. Visione reale dopo correzione worker; nessuna riga prima della conferma. Successivamente due sole voci: pavimento 6 mq; rivestimento 2 × (3 + 2) × 2,10 − 0,80 × 2,10 = 19,32 mq. Prezzi lasciati da definire. Applicazione e stato Salvato riscontrati; righe presenti nel PostgreSQL locale e alla riapertura del dialogo.
3. Planimetria pubblica senza scala: OCR insufficiente dichiarato; confronto sovrapposizione/rimozione cucina senza decisione automatica; camera conservata e soffitto escluso. Strumento visivo reale: descrizione prudente dei possibili ambienti, nessuna superficie o prezzo inventato, zero righe aggiunte. La richiesta scritta ordinaria usa OCR; la visione si attiva con lo strumento dedicato e lo dichiara.

Le prime due simulazioni indipendenti usavano la sessione Codex autenticata come confronto; non sono attribuite a OpenRouter. Le successive prove browser usano il provider dell’app. L’etichetta modello mostrata dall’interfaccia non costituisce verifica indipendente dell’identificatore restituito dal provider.

## Verifiche concluse

- Suite offline finale: **2.646 test passati, zero fallimenti**. Report: `work/preventivi-completamento-20261201/test-finali-verificati.json`.
- Database PostgreSQL nativo: **81 verifiche passate** su migrazione reale, RLS, permessi, concorrenza, isolamento aziende, rollback e copie. Fixture Auth/RBAC sintetiche: non è una replica completa di tutte le migrazioni ERP.
- TypeScript: controllo di 175 sorgenti/test con dichiarazioni ambientali, più controllo mirato finale di visione PDF e nuovo test worker, entrambi senza errori.
- PDF prodotto dal payload realmente salvato: tre pagine renderizzate e ispezionate visivamente. Quantità e prezzi mancanti corretti; clausola Importo complessivo da definire; assenza di costi privati di prova. File finale: `work/preventivi-completamento-20261201/computo-silvio-preliminare.pdf`.
- Renderer PDF rigenerati; controlli warehouse e immagini locali superati. `git diff --check` superato. Hash delle 174 sorgenti congelate invariati al termine della suite finale; la successiva modifica mirata di normalizzazione è verificata separatamente.
- Dopo la suite completa, migliorata la normalizzazione del builder classico al confine di scrittura (eliminato un effetto con render aggiuntivo): sei test mirati passati, compresi dato mancante, identità stabile e zero confermato; TypeScript mirato finale del builder e del test superato senza errori. Nessuna altra sorgente funzionale modificata dopo il congelamento iniziale.
- Lint consolidato: 21 errori preesistenti nel builder classico, confermati anche applicando il linter al file di HEAD; nessuna nuova categoria di errore rimasta dopo la correzione della normalizzazione. Il controllo globale non è pertanto dichiarato verde. Sono presenti anche avvisi Fast Refresh, tipi preesistenti e dipendenze degli hook.
- Build locale: prima corretta la risoluzione di `@capacitor/core` nel pacchetto temporaneo usato dalle dipendenze locali, senza esternalizzare il modulo. Tentativo con heap limitato a 4 GB terminato per esaurimento memoria; secondo tentativo con limite 6 GB interrotto intenzionalmente dopo aver raggiunto 6,2 GB di memoria fisica contabilizzata e rallentato il desktop. La build completa resta NON VERIFICATA, non è un esito positivo. Non è stato eseguito il prerender browser del comando npm completo e non viene dichiarata una pipeline CI di produzione superata.

## Fonti pubbliche e limiti verificati

I file, URL e hash sono registrati in `work/preventivi-completamento-20261201/fonti.json`.

- [Computo pubblico Montresta 2018](https://files.regione.sardegna.it/cmsras/allegati_bandi/2020-07-21-08-41-57-508-07___Computo_Metrico_Estimativo_5bc832f707360.pdf): riferimento storico, non prezzi correnti. Tentativo con importatore ordinario non concluso: il PDF richiede percorso AI server non implementato dall’adattatore QA locale; nessuna falsa dichiarazione di importazione riuscita.
- [Esempio ACTACOMP](https://www.actaareasoftware.com/Download/Esempi%20ACTACOMP/Progettisti/Computo%20metrico%20per%20offerta.pdf): analizzato come caso con prezzi vuoti e quantità parziali; non attribuito a lavori reali dell’azienda.
- [Apartment.png, Jan Křivka, pubblico dominio](https://commons.wikimedia.org/wiki/File:Apartment.png): immagine senza quote effettivamente allegata alle simulazioni.
- Computo pubblico lavori edili 2025 scaricato come ulteriore corpus: non contato come importazione o simulazione AI conclusa.

Il server QA implementa soltanto il sottoinsieme di API necessario ai flussi provati: non certifica l’intero backend remoto, l’intera azienda o il rilascio in produzione. Le prove con offerte RFQ sono sintetiche, con controlli SQL/UI; non sono state modificate offerte di fornitori reali. Nessun test può garantire tutte le future risposte del modello. Nessuna firma o accettazione contrattuale eseguita.

## Stato di consegna locale

Server aggiornato su 8080, database QA isolato su 8084. Riapertura finale dopo riavvio: stato Salvato, quantità 6 / 19,32 e prezzi vuoti conservati. Dialogo Silvio AI aperto sulla bozza `a1000000-0000-4000-a000-000000000023` per consentire prove manuali. Nessuna compilazione pesante lasciata attiva. Le modifiche restano locali e non costituiscono un rilascio certificato: restano la verifica della build complessiva con risorse adeguate e il debito lint preesistente.
