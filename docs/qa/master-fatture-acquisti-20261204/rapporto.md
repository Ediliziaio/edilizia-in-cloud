# Fatture, pagamenti e ordini — rapporto del candidato

Stato: candidato implementato e verificato in ambiente isolato. La pubblicazione effettiva è attestata separatamente da commit, CI, ledger e asset online; la sola presenza del codice non costituisce un rilascio. Nessuna bonifica dei dati storici è stata eseguita.

## Architettura e cause

Il gestionale possiede già documenti fiscali nativi, importazioni XML/FIC, prima nota, rate, banca, acquisti e motore di matching. I problemi attraversavano confini diversi: flag storici di pagamento interpretati come denaro, incassi FIC locali non riflessi nell'header, stato calcolato separatamente dal dettaglio, cache non invalidata, writer dello scadenzario separato dal ledger delle fatture e formule ODA limitate allo sconto percentuale di riga.

Sono stati estesi i moduli esistenti. Non sono stati aggiunti un secondo gestionale, un servizio OCR parallelo o un agente AI obbligatorio. Le nuove ricevute private conservano l'identità delle operazioni che il modello precedente non poteva rappresentare.

## Correzioni finanziarie

- Calcolo condiviso di pagato, residuo, percentuale ed eccedenza, distinto da scadenza, SDI e riconciliazione. Elenco e dettaglio delle ricevute leggono lo stesso saldo autorevole.
- Per le ricevute, un segno manuale «pagata» privo di prova non viene convertito in un versamento. Note di credito e quota esigibile sono considerate una sola volta.
- Per le importate, il totale dei movimenti locali e l'importo esterno si confrontano senza sommare due rappresentazioni dello stesso incasso. Una divergenza FIC viene segnalata; la ricevuta locale non certifica l'aggiornamento del provider.
- Richiesta idempotente, recupero dell'esito incerto e protezione dopo l'annullo. Uno stesso identificativo con dati diversi viene respinto.
- Accessi verificati prima di acquisire i lock: una richiesta priva di autorizzazione non attende sulla fattura bloccata di un’altra azienda o di un ambito riservato. Budget comune per incasso manuale e bancario, sotto lock della fattura. I movimenti bancari verificano riconciliazione, azienda, documento e importo effettivi. Una provenienza esterna ambigua non autorizza nuovo denaro.
- Scadenze e previsionale leggono i pagamenti canonici senza duplicare gli incassi sulle rate. Le note di credito parziali riducono prima le quote ancora da incassare; il denaro già ricevuto rimane distinguibile anche in caso di eccedenza. Se il piano non copre il lordo originale, il sistema espone un solo residuo senza data e chiede verifica, senza attribuirgli scadenze arbitrarie. Una nota di credito totale certa annulla la proiezione delle rate senza inventare un rimborso.
- I saldi dello scadenzario sono leggibili anche da chi ha il solo permesso Scadenzario, compresa la sola lettura, mediante una proiezione minima autorizzata. Questo non apre testate, XML, prima nota o movimenti bancari riservati. Le letture complete lavorano in lotti da 200. Il dettaglio usa una RPC circoscritta a un solo ID; per le altre rate legge prima al massimo 24 ID sotto RLS e ne richiede i saldi insieme. Non ricalcola tutte le scadenze dell’azienda e nasconde le azioni non consentite.
- Verificata nel replay integrale: convergenza del comando scadenzario sullo stesso ledger, annullo e ordine uniforme dei lock; facade minime per leggere saldi autorizzati senza aprire accesso a prima nota, banca o costi riservati. Il lock finanziario dedicato evita di richiedere il permesso generale di modifica della fattura a chi possiede già quello di incasso.
- Corretto il raccordo prospettico alla Prima nota per pagamenti misti. La prova nativa con tre richieste separate (300 manuali, 200 bancari, 500 manuali) ricostruiva incassi per 1.000 ma soltanto 300 in Prima nota. Le nuove registrazioni con richiesta o quota bancaria verificata devono ora essere rappresentate una sola volta; dopo lo scollegamento della quota da 200 il totale torna a 800. I callback riusano soltanto registrazioni equivalenti dimostrate, oppure creano la riga del nuovo fatto; una PN manuale ambigua ferma l’operazione e ne annulla gli effetti.
- Le fonti opzionali del calendario vengono interrogate soltanto se il loro dispatcher ammette il chiamante. Un servizio senza attore sulle aziende governate non fa fallire le scadenze importate già autorizzate; i costi dipendenti da quote bancarie non leggibili vengono omessi, senza trasformare la quota in zero. I permessi e i getter originari rimangono invariati.
- Invalidazione mirata delle query collegate. Corretto l'autosalvataggio delle note: un flush vuoto non avvia refetch; una scrittura già accettata viene pubblicata anche se quella successiva fallisce.

## Ordini e costi

Motore economico condiviso con aritmetica decimale esatta: sconto percentuale/fisso di riga, sconto percentuale/fisso sull'ordine, sconti consecutivi, righe escluse, IVA miste e ripartizione al centesimo. Totali e risparmio si aggiornano durante la compilazione. Le spese sono righe distinte, escludibili dallo sconto.

Il netto canonico alimenta PDF, costo unitario di ricezione, valorizzazioni, suggerimenti di approvvigionamento, analisi acquisti e controllo prima del pagamento. Le righe già ricevute non possono subire una redistribuzione retroattiva dello sconto cambiando altre righe. Le quantità ordinate, ricevute e fatturate rimangono concetti distinti.

Il matching esistente tra fattura, DDT e ODA è stato preservato. I prezzi ODA vengono confrontati anche quando il DDT è senza prezzo; le unità incompatibili non vengono combinate per dedurre equivalenze non dimostrate.

## Importazione e interfaccia

- Parsing locale XLSX/XLSM, CSV/TSV e PDF tabellari nativi riconosciuti; OCR/AI esistenti per le eccezioni. Un file non riconosciuto non diventa un ordine confermato.
- Revisione modificabile, quadratura tra importi dichiarati e calcolati e conferma esplicita degli scarti. Quantità/prezzi assenti non sono inventati; un risultato oltre il limite di righe viene dichiarato incompleto.
- Creazione atomica di testata, righe e collegamento alla commessa. Identità della richiesta e hash del documento impediscono il retry come nuovo ordine. Il sigillo server verifica i dati reali, non un fingerprint arbitrario del browser.
- Riconoscimento fornitori e recupero dopo risposta persa, senza upsert che sovrascriva anagrafiche valide. Riutilizzata la memoria delle correzioni fornitore con conferma esplicita.
- Originale affiancato ai campi su desktop. PDF disegnato su canvas locale, una pagina per volta, con navigazione e cancellazione delle risorse; immagini locali con URL revocati alla chiusura. HTML/SVG camuffati non vengono incorporati come documenti attivi.
- Prova browser reale con file sintetico, pixel renderizzati, cambio pagina, versione obsoleta dell'ordine, sconto live, sola lettura e larghezza stretta. Nessuna richiesta a servizi esterni.

## Database e API

Il rilascio comprende le migrazioni del giorno `20290811`: 100000 incassi importati; 110000 economia ODA; 111000 costo netto ricezione; 120000 importazione atomica; 130000 saldi ricevute; 140000 lettori prezzi; 150000 proiezione importate; 160000 budget bancario; 170000 proiezione scadenze; 180000 raccordo writer scadenze; 190000 lettori finanziari finiti; 200000 lock annullo; 210000 lock finanziario con autorizzazione circoscritta; 220000 lettura minima dei saldi operativi; 230000 raccordo del calendario e del previsionale alla medesima proiezione autorizzata. La migrazione aggiuntiva `20290812000000` completa il raccordo contabile dei nuovi incassi importati.

Tabelle coinvolte: invoices, invoice_payments, prima_nota_entries, scadenze, purchase_orders, purchase_order_items, fatture_ricevute, rate_fornitori, company_costs e riconciliazioni esistenti. Le nuove ricevute sono private e circoscritte alle richieste. Nessuna migrazione di utenti, ruoli reali o permessi globali.

Nella DDL storica è stata individuata anche una vecchia policy permissiva `company_invoices`, assente nel catalogo online verificato in sola lettura. Il candidato ne prevede la rimozione soltanto se nome, relazione, comando, ruoli e impronte delle due espressioni coincidono esattamente con la DDL storica verificata; se è assente non interviene, se differisce si arresta. Questo riallineamento non assegna nuovi permessi e non riscrive dati. Questo raccordo ha superato la ricostruzione completa offline; il catalogo online precedente al rilascio conferma l’assenza di quella policy.

Per il raccordo PN è necessario un registro tecnico privato di provenienza, distinto dal ledger monetario: una ricevuta può riferirsi anche a un pagamento già esistente e non dimostra da sola un nuovo inserimento. Due attestazioni append-only, prima e dopo l’INSERT reale, impediscono che un conflitto o una modifica di un vecchio pagamento crei questa prova. Il registro conserva l’identità anche dopo la cancellazione del pagamento, non è accessibile ai client e non copia lo storico. Lo snapshot limitato dei candidati PN impedisce di scambiare un vecchio movimento autocollegato dall’euristica per una nuova registrazione. I lock aggiunti sono non bloccanti e rispettano prima la fattura, poi l’azienda.

Le migrazioni usano guardie di firma/hash/owner/ACL. Gli OID dei cloni commerciali sono risolti nell'ambiente. Il grant tecnico della piattaforma viene accettato soltanto quando il catalogo dimostra il medesimo owner privilegiato e la provenienza esatta dai default ACL; non vengono ampliati i grant per far passare il replay.

## Storico e dati delle aziende

L'audit aggregato READ ONLY ha trovato 298 fatture importate storicamente «paid» senza dettaglio locale, 48 importi sopra il lordo, 7 differenze fra header e movimenti (3 con note di credito), 5 date discordanti. Questi conteggi non dimostrano da soli un errore contabile: richiedono provenienza e confronto analitico. Nessuno di questi casi è stato cancellato, trasformato in nuovo debito o rettificato automaticamente. SQL e risultati sono in `audit-storico.md` e `audit-aggregato-readonly.sql`.

## Verifiche e misure

La matrice aggiornata è in `validazione.md`. Il file `file-modificati.txt` elenca le differenze del candidato rispetto al main integrato. Sono obbligatori replay integrale della storia con Auth/Storage/RLS/trigger reali, fixture contabili con utenti sintetici, prove concorrenti PostgreSQL, unit/UI, TypeScript, lint e build sull'esatto candidato integrato. Una fixture ridotta con PN simulata non viene presentata come prova della catena completa.

Benchmark sintetico locale: ricalcolo sconto su 200 righe 362 ms nel primo campione, 238 ms in una ripetizione; un campione CI ha impiegato 416 ms. Non sono misure di produzione né un confronto prima/dopo su carico reale. Nessun test di carico è stato lanciato sulle aziende.

## Limiti da mantenere espliciti

- XLS binario storico richiede conversione in XLSX o CSV; il parser non finge di supportare BIFF senza lettore.
- PDF non tabellari, scansioni e foto complesse dipendono dai servizi OCR configurati; gli scenari di errore/timeout sono simulati, senza consumo di crediti o chiamate a pagamento.
- La memoria delle correzioni riguarda testi/codici/unità confermati, non un template geometrico completo dei layout di ogni fornitore. Il confronto storico di tutti gli articoli non costituisce un nuovo motore universale di catalogazione.
- Fornitori con identità ambigua richiedono conferma. Il recupero del retry protegge l'operazione corrente; non crea una nuova garanzia globale di unicità della partita IVA in tutti i vecchi canali di inserimento.
- Gli importi esterni ambigui e gli stati storici privi di prove richiedono verifica; nessuna correzione automatica senza evidenza. La banca non genera pagamenti esterni reali dai test.
- Le rate importate vengono coperte in ordine di scadenza. La scelta libera di saltare una rata non è simulata con paid_amount artificiali.
- La pagina acquisti e il sistema di associazioni preesistenti restano utilizzati; non si dichiara completato un nuovo cruscotto universale con ogni indicatore ipotizzato dal master o il matching automatico di ogni eccezione documentale.

## Rilascio e recupero

Procedura dettagliata in `rilascio-e-rollback.md`. L'ultimo stato di main, CI, ledger e sito dovrà essere aggiunto solo dopo verifica effettiva. Un workflow di solo replay accelera la diagnostica su tag separati e non contiene deploy o credenziali; non sostituisce la CI completa. Un errore in un controllo critico impedisce il rilascio del candidato.
