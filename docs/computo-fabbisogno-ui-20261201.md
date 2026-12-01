# Computo → fabbisogno: interfaccia e collaudo locale

Stato: codice locale, nessun commit/push/deploy, nessuna chiamata a Supabase reale o a modelli AI a pagamento. Le verifiche browser usano dati sintetici e il vero dialogo/calcolo, con gli accessi dati sostituiti da fixture.

## Comportamento implementato

- Il passo Controllo considera problemi matematici, voci da chiarire o scomporre e somme da verificare. Non confonde quadratura aritmetica e chiarezza della lavorazione.
- Le fasi AI si richiedono con un pulsante esplicito. Chiave e consenso sono legati ad azienda, attore, permessi, ordine, computo e contenuto dei candidati; risposte tardive di un contesto precedente non vengono applicate. Il motore deterministico resta disponibile.
- Il catalogo parzialmente letto o arrivato ai limiti della query viene segnalato; è disponibile un retry. Le corrispondenze mancanti non vengono presentate come assenza certa di prodotti.
- Ogni materiale mostra evidenze e stato di verifica, senza trasformare il ranking in percentuali di probabilità. I dettagli espongono fonte, file/pagina/foglio/cella/versione, formula della ricetta, netto/sfrido/lordo, ipotesi di confezione e dati mancanti.
- Una rettifica modifica il fabbisogno, senza alterare la voce originaria del computo. Il pannello permette quantità netta, sfrido, responsabile della fornitura, motivazione, fonte tecnica, confronto prima/dopo e ripristino.
- Il modulo puro del coordinatore applica le rettifiche prima del collegamento al catalogo. Fonti cambiate sospendono la rettifica. Mancanza di fonte tecnica resta da verificare. La rettifica richiede una nuova selezione e non viene trasformata automaticamente in una regola generale di scomposizione.
- Fornitura del committente, di altra impresa o di recupero conserva il fabbisogno tecnico ma azzera i nuovi acquisti: la riga resta visibile, non è selezionabile e non viene inviata come articolo a quantità zero.
- Anche queste esclusioni vengono conservate nel JSON nativo del computo con `salvaRettificheFabbisogno`, riusando `archivioRisorseComputo` e il CAS su `updated_at`. Il piano viene salvato prima delle proposte. Un errore successivo non cancella le scelte e viene spiegato all’utente. Il reset salva un piano esplicitamente vuoto, che prevale sulle vecchie rettifiche contenute nelle origini.
- Lettura delle rettifiche fallita → salvataggio bloccato e retry, senza sostituire alla cieca le proposte. Le rettifiche positive storiche possono essere riprese dalle origini attraverso la RPC esistente `materiali_proposti_elenco`, senza riconfermarle automaticamente.
- Bozze del dispositivo in namespace v2 per azienda/utente/ordine/computo. Nessuna lettura delle vecchie chiavi senza identità. Validazione dei dati di rettifica, scadenza a 14 giorni, nessun File/blob o credenziale nel deposito.
- Creazione articolo da un fabbisogno ancora da verificare impedita. Le confezioni comuni rimangono ipotesi; il core conserva l’unità tecnica finché non esiste una conversione documentata.
- A 375 px i materiali si dispongono in righe leggibili e i pulsanti restano raggiungibili. Il footer di questo dialogo neutralizza il margine negativo mobile condiviso, senza cambiare gli altri dialoghi.

## File posseduti da questo sottoagente

- `src/components/orders/materiali/GeneraMaterialiDialog.tsx`
- `src/components/orders/materiali/MaterialiProposti.tsx`
- `src/lib/distinta/scelteInSospeso.ts`
- `src/test/ui/generaDalComputo.test.tsx`
- `src/test/logic/scelteInSospeso.test.ts`
- `src/lib/campo/lingua/dizionari/{en,fr,de,ro,sq,es,arMA,arEG}.ts` (39 nuove traduzioni per lingua; varianti spagnole ereditano il dizionario base)
- `scripts/computo-materiali-browser-harness.tsx`
- `scripts/qa-computo-materiali-browser.mjs`

I moduli puri di rettifica e salvataggio CAS, il motore semantico, importazione, SQL proposto e test nativi sono del coordinatore o dell’agente importazione. Non sono stati duplicati.

## Verifiche

`npx vitest run src/test/ui/generaDalComputo.test.tsx src/test/logic/scelteInSospeso.test.ts src/test/ui/importaVociDialog.test.tsx src/test/logic/ufficioLingua.test.ts --maxWorkers=1`

Risultato: **99/99 PASS** (30 UI generazione, 8 UI importazione, 6 deposito, 55 lingue). Le prime tre nuove regressioni sono state riprodotte rosse prima del fix: apertura su eccezioni semantiche, richiesta AI automatica e catalogo silenziosamente vuoto. Le assertion legacy sulle percentuali sono state sostituite da verifiche delle evidenze; i test mantengono provenienza, fasi, selezione, articolo/listino e permessi. L’assenza di selezione nelle ricette non verificate viene distinta dal numero di materiali generati.

Copertura aggiunta: reidratazione fonte/cella/calcolo, netta50 e sfrido10% → lorda55 prima delle confezioni, audit inviato nelle origini, assenza di modifica del computo originale, terzi/recupero a zero, cambio azienda/attore, fonte mutata con rettifica sospesa, risposta AI tardiva, mancata eredità del consenso AI, catalogo incompleto e retry, creazione SKU impedita su dati incerti, ripresa da proposte, archivio non leggibile, esclusione durevole indipendente dal deposito locale, errore dopo CAS e reset persistente.

Typecheck semantico mirato con le opzioni del progetto, dipendenze reali, setup Vitest e dichiarazioni ambientali: `.tmp/tsconfig-computo-ui.json`. ESLint mirato su componenti, deposito, test e harness. Esiti finali: typecheck mirato PASS (zero diagnostici) ed ESLint PASS (zero errori e zero warning). Log `/tmp/computo-ui-types-freeze.log` e `/tmp/computo-ui-eslint-freeze.log`. Nessuna soglia del progetto o baseline linguistica modificata.

`node scripts/qa-computo-materiali-browser.mjs`

Chromium headless locale già installato, viewport **1280×800 e 375×812**. Il runner avvia Vite su porta temporanea 127.0.0.1, senza caricare configurazione app, `.env` o sessioni reali; blocca la rete esterna. Prima delle azioni acquisisce DOM e screenshot dopo `networkidle`. Il dialogo e il calcolo sono reali; hook, archivio CAS e server sono sintetici. L’editor completo lazy del computo non aperto è escluso e non viene dichiarato collaudato. Verifica Controllo iniziale, fonteD7, rettifica55, selezione esplicita, salvataggio proposte positive, footer in viewport e assenza di overflow orizzontale; simula poi un piano salvato diverso, controlla il blocco di Salva e risolve esplicitamente con la rettifica salvata mantenendo la selezione spenta. Entrambi i viewport PASS, zero chiamate AI e zero richieste esterne.

Artefatti: `.tmp/computo-browser/report.json`, `1280-initial.png`, `375-initial.png`, `1280-materials.png`, `375-materials.png`, DOM iniziali, `1280-conflict.png`, `375-conflict.png` e misure dei contenuti. Il report contiene hash dei sorgenti e browser effettivamente utilizzato. Un primo collaudo ha riprodotto il footer mobile oltre il viewport; la correzione è stata provata nei due viewport. Un avvio a cache fredda ha superato il timeout: riportato nei log, senza attribuirgli valore di benchmark del gestionale.

## Limiti e rilascio

- I test UI non dimostrano RLS, concorrenza PostgreSQL reale, autenticazione reale o funzionamento live: questi richiedono le prove native e di integrazione del coordinatore. Nessun dispositivo mobile fisico collaudato.
- Non viene dichiarata accuratezza OCR, quantità tecniche o resa della ricetta come certificata: i riscontri restano evidenze e le incompletezze richiedono verifica.
- Per chiavi condivise, una bozza locale in conflitto con il piano salvato blocca Salva e mostra entrambi i candidati, confrontando quantità, sfrido, fornitura, motivazione e fonte tecnica. L’utente sceglie esplicitamente «Usa rettifica salvata» o «Usa bozza locale»; la selezione viene azzerata. Bozza e conflitto si ricostruiscono anche dopo chiusura/riapertura. Il CAS continua a proteggere le revisioni cambiate durante l’operazione; la UI non dichiara una risoluzione automatica del conflitto.
- Non è stato eseguito il collaudo dell’intera applicazione, dei fornitori AI o di database aziendali. Non vengono creati ordini, carichi, DDT, fatture o registrazioni contabili da questi test.
- Il rilascio deve integrare i moduli puri del coordinatore e la proiezione delle provenienze dell’agente importazione. Non applicare le proposte SQL o pubblicare da questo sottoagente.
- Per rollback della UI, ripristinare insieme componenti, deposito e relative traduzioni; conservare i metadati JSON di rettifica già salvati. Nessuna cancellazione di documenti o piani è necessaria.

Ultimo raccordo del coordinatore: dopo la propagazione dei campi `warnings` reali del DB, gruppo Genera **30/30 PASS** e browser desktop/mobile **PASS** ripetuti. Il report browser include gli hash del core `generaDistinta.ts` e `collegaArticoli.ts`, oltre ai componenti e al modulo di rettifica; tutti coincidono con i sorgenti correnti. Log `/tmp/computo-ui-rootwarning.log`, `/tmp/computo-browser-rootwarning.log`.
