# DDT emessi e fatture cumulative — 3 dicembre 2026

## Richiesta precedente e situazione iniziale

La chat «Master prompt DDT fatture» del 1 dicembre conteneva la preparazione del prompt, non un rilascio del flusso cumulativo. Il gestionale aveva già DDT nativi, righe libere/catalogo, trasporto, PDF, duplicazione e conversione atomica di un singolo DDT. DDT ricevuti, ricezioni e riconciliazione acquisti restano un flusso distinto.

«Azzera filtri» e cambio tipo scrivevano due volte l'indirizzo nello stesso evento. La seconda scrittura ripartiva dai vecchi parametri e annullava la prima. Ora ogni azione aggiorna URL e memoria con una sola operazione. Gli otto nuovi casi UI fallivano prima della correzione; ora passano, compreso il rimontaggio con filtri ricordati.

## Uso

1. Fatturazione → Nuovo documento → DDT. Scegli cliente, destinazione, righe e causale. Puoi salvare una bozza incompleta; per emetterla completa le mancanze indicate.
2. Per altre consegne dello stesso cliente crea o duplica il DDT. La copia non eredita fatturazione, incassi o prenotazioni delle consegne originali.
3. Nell'elenco DDT seleziona le consegne → **Genera fattura dai DDT**. L'azione è disponibile anche dal dettaglio singolo e dal menu Nuovo documento.
4. Controlla intestazione, date, righe, prezzi, IVA e condizioni. Puoi escludere DDT, scegliere i dati cliente conservati nel documento e lasciare il pagamento da completare.
5. **Genera bozza fattura** crea una bozza modificabile. Emissione e invio a cliente/SDI sono azioni successive, separate.

## Controlli e calcoli

- L'RPC lavora sui documenti autorizzati della stessa azienda, blocca le righe DDT in ordine stabile e ricontrolla cliente, stato, causale vendita e disponibilità. Un errore annulla l'intera operazione.
- Doppio clic, risposta persa e richieste concorrenti recuperano la fattura già collegata. Una selezione mista libera/già impegnata viene rifiutata con un messaggio, senza fatturare di nuovo.
- La bozza prenota DDT interi; il flag «Fatturato» resta distinto e cambia con l'emissione. Eliminare la bozza libera le prenotazioni. Il ripristino fallisce se le consegne sono state nel frattempo impegnate altrove.
- Prezzi mancanti sono distinti da zero. Si completano nella bozza; i controlli condivisi con lo SDI e la guardia SQL impediscono l'emissione con prezzi ancora da definire.
- Sconti di riga e sconti globali dei DDT sono conservati. Quelli globali vengono ripartiti in centesimi sulle righe, senza cambiare il totale netto.
- L'IVA della fattura viene ricalcolata sull'imponibile per aliquota/natura, come nel motore esistente. Sommare gli importi IVA già arrotondati dei singoli DDT può dare un centesimo diverso.
- Ogni riga conserva ID e posizione del DDT, quantità di origine e commessa. L'XML contiene DatiDDT con numero, data e RiferimentoNumeroLinea ricalcolato dopo il riordino. I riferimenti storici senza ID continuano a funzionare.
- DDT di commesse diverse conservano collegamenti documentali separati. Non si assegna l'intera fattura alla prima commessa: le quote economiche si confermano nel modulo già esistente.
- La creazione della fattura non chiama movimenti di magazzino né invii. Non vengono migrati o ricalcolati movimenti storici.

Le fonti ufficiali verificate per i riferimenti strutturati sono le [specifiche FatturaPA](https://www.fatturapa.gov.it/export/documenti/Specifiche_tecniche_del_formato_FatturaPA_V1.3.1.pdf) e lo [schema/tabella ordinario 1.2.2](https://www.fatturapa.gov.it/export/documenti/fatturapa/v1.2.2/Rappresentazione_Tabellare_FattOrdinaria_V1.2.2.pdf). Gli XML di prova sono validati contro l'XSD ufficiale presente nel repository. Questo non equivale a una ricevuta di accettazione SDI né alla verifica del regime fiscale dell'azienda.

## Problemi ulteriori trovati durante la prova

Il test reale ha scoperto che l'aggiornamento di un DDT emesso richiamava, dal trigger definer, la RPC «fattura mai uscita», rifiutata dal confine di autorizzazione. Il trigger ora evita quel controllo per i soli DDT, mantenendo immutabilità, campi ammessi e audit. La prova PostgreSQL riproduce il rifiuto prima della patch e il successo dopo.

È stato inoltre rilevato un timeout della proiezione degli importi commesse. Il calcolo dei crediti è limitato alle commesse a misura e termina immediatamente per una selezione vuota. La migrazione riconosce sia la versione base sia l'ottimizzazione già presente sul database, preservando dispatcher e permessi.

Il campione PDF da 130 righe ha inoltre evidenziato una divergenza storica: l’anteprima DDT nascondeva i prezzi e mostrava il trasporto, mentre HTML server e allegato PDF usavano ancora la resa generica della fattura. Ora i tre percorsi condividono le informazioni di trasporto; il PDF/HTML DDT non stampano prezzi, IVA, totali o condizioni di pagamento. Le note interne restano escluse. Le righe di fattura con prezzo da definire mostrano «Da definire», distinto da zero.

## Evidenze di collaudo

- 44 controlli nel PostgreSQL nativo isolato: SQL della migrazione, RLS effettiva con provider Auth/permessi simulati, due sessioni e attesa reale sul lock, rollback, replay, restituzione prenotazioni, ripristino, clienti/aziende diversi, prezzi mancanti, aliquote miste, sconti e commesse.
- Suite UI/logica dopo riallineamento: 188 test passati, 2 opt-in non eseguiti. Ultima suite dopo la correzione PDF: 153 test passati in 7 file, inclusi traduzioni, filtri, pagamenti, XML/XSD e tre casi del PDF reale. Le suite si sovrappongono: i conteggi non sono sommati.
- Browser, Demo Azienda 2: creati ed emessi i DDT sintetici 2026-0007 e 2026-0008. Quantità 12,5 e prezzo 8,10 ciascuno; imponibile cumulativo 202,50, IVA 44,55 e totale 247,05. Generata la sola bozza `5d9a315a-2ccb-4159-b855-07db89074d10`, con due riferimenti strutturati, nessun invio o incasso.
- Build locale interrotta per rallentamento del computer: non dichiarata superata. Compilazione, TypeScript, replay delle migrazioni e pubblicazione sono verificati dalla pipeline del commit rilasciato; la ricevuta finale viene conservata separatamente per evitare un nuovo rilascio solo documentale.

## Matrice dei casi richiesti

«Superata» indica solo il livello di prova riportato, non una verifica universale in produzione.

| N. | Caso | Esito ed evidenza |
|---|---|---|
| 1 | DDT da zero | Superata — browser Demo 2 |
| 2 | Bozza incompleta | Superata — creazione browser, nessuna emissione automatica |
| 3 | Completa ed emetti DDT | Superata — due emissioni browser |
| 4 | Più articoli | Superata — SQL, sei righe e aliquote diverse |
| 5 | Articolo libero | Superata — browser |
| 6 | Quantità decimale | Superata — browser e SQL, 12,5 |
| 7 | Prezzo assente poi completato | Superata — input browser e guardia SQL |
| 8 | Destinazione alternativa | Superata — fixture SQL |
| 9 | Consegne in date diverse | Superata — fixture SQL, stesso mese |
| 10 | Fattura da un DDT | Superata — SQL |
| 11 | Fattura da più DDT | Superata — browser e SQL |
| 12 | Clienti diversi | Superata — selezione UI e rifiuto SQL |
| 13 | DDT già impegnato/fatturato | Superata — replay e selezioni miste SQL |
| 14 | Fatturazione parziale | Non eseguibile — funzione non supportata, quantità difformi bloccate all'emissione |
| 15 | Elimina/modifica/ripristina bozza | Superata — prenotazioni e conflitto ripristino SQL |
| 16 | Due utenti contemporanei | Superata — due sessioni PostgreSQL e lock reale |
| 17 | Aliquote diverse | Superata — SQL e calcoli UI |
| 18 | Prezzo da definire | Superata — bozza consentita, emissione bloccata SQL/controlli condivisi |
| 19 | Cantieri diversi, stesso cliente | Superata — fixture SQL |
| 20 | Pagamenti diversi | Superata — riepilogo UI/logica; nessuna scelta arbitraria |
| 21 | Dati fiscali incompleti | Superata limitatamente ai controlli condivisi esistenti; nessuna trasmissione |
| 22 | Modifica anagrafica dopo emissione | Non eseguita su anagrafiche reali; uso degli snapshot conservato |
| 23 | PDF con molte righe | Superata nel renderer effettivo condiviso: 130 righe, 6 pagine, estrazione di ogni voce e controllo visivo prima/intermedia/ultima pagina. Anteprima browser verificata; dialogo di stampa nativo IAB non completabile automaticamente. |
| 24 | Commessa collegata | Superata — SQL, due collegamenti senza attribuzione economica inventata |
| 25 | Merce da magazzino | Non eseguito nuovo scarico reale; integrazione storica non modificata |
| 26 | Nessun nuovo movimento dalla fattura | Superata limitatamente al percorso deterministico SQL; nessuna chiamata a magazzino |
| 27 | Reso/trasferimento | Superata — rifiuto SQL |
| 28 | Utente senza permesso | Superata — SQL con ruolo authenticated e permessi negati |
| 29 | Isolamento aziende | Superata — RLS SQL e selezione mista rifiutata |
| 30 | Mobile | Superata — browser a 390×844: selezione multipla, riepilogo, riapertura della stessa bozza; viewport poi ripristinato. |
| 31 | Rete/doppio clic | Superata — UI, replay SQL e rollback |
| 32 | Proforma/Note/DDT/Cestino | Superata — browser e test URL/memoria |
| 33 | Invio SDI | Non eseguibile senza trasmissione esplicita; validazione XML/XSD eseguita |
| 34 | Corrispondenza righe/quantità | Superata — SQL, guardia emissione e due origini nella bozza demo |

## Limiti espliciti

La fatturazione parziale per quantità, il raggruppamento di righe di DDT differenti e l'aggiunta a una fattura già compilata non sono introdotti. Si generano bozze dedicate da DDT interi, con righe separate. Lo stato di consegna non viene dedotto dalla sola emissione o dalla data prevista. Le causali non di vendita richiedono il processo amministrativo corretto e non vengono convertite automaticamente.

Gli advisor Supabase segnalavano già viste definer, comprese proiezioni protette e viste pubbliche intenzionali. Non sono state modificate indiscriminatamente: cambiare la sicurezza delle viste finanziarie o del personale richiede un audit dedicato. Le nuove funzioni esposte sono invoker; la guardia interna è nel namespace private e non è eseguibile dai ruoli client. Non si dichiara che l'intero gestionale sia privo di ogni criticità.
