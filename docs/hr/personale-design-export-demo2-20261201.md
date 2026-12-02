# Personale — design ed esportazioni, collaudo Demo Azienda 2

## Perimetro e stato

Intervento locale sul worktree `/Users/andriciuc/worktrees/hr-integrato-20261201`, base `dd47babf7a98756b983b49b2c1013d6b4471d134`. È il seguito del collaudo HR documentato in `personale-collaudo-20261201.md`. Le modifiche precedenti sono conservate. Nessun commit, push, deploy o migrazione in produzione in questa fase.

L'app completa è stata aperta su `http://127.0.0.1:49514` con accesso eseguito dall'utente nella finestra Chrome dedicata al collaudo. Il contesto autenticato risulta `company_admin` di Demo Azienda 2. Le letture di riferimento sono state limitate a questa azienda. Le scritture di prova sono state confinate al database locale; non sono state modificate registrazioni HR, contabili, finanziarie o di magazzino online. Una lettura finale ha confermato che la giornata rettificata nella copia conserva il valore originale in produzione.

## Cosa creava confusione

- Calendario HR e prospetto mensile presentavano due griglie molto simili, senza rendere evidente il rapporto con le timbrature originali.
- Comandi, selettori del mese e riquadri ripetuti sottraevano spazio ai dati. La griglia richiedeva molto scorrimento orizzontale.
- Ore di presenza e lavoro attribuito ai cantieri provengono da registri distinti. Sommarli produrrebbe un doppio conteggio, mentre una differenza può richiedere verifica senza essere necessariamente un errore.
- Il confronto browser ha individuato due definizioni diverse dei KPI: Cantieri escludeva dai suoi indicatori le ore ancora senza nominativo, mentre Mensile le includeva. Ora entrambi usano lo stesso calcolo, con evidenza della quota da attribuire.
- Durante la revisione sono emersi casi di cache dopo revoca dei permessi, filtri su profili storici che includevano ore di un altro rapporto e controlli mensili incompleti che potevano produrre esportazioni filtrate parziali.

## Interfacce implementate

| Vista | Comportamento |
| --- | --- |
| Giornate HR | Tabella con una riga per persona e giorno, ore, causale, fonte e dettaglio. Filtri combinabili, paginazione e collegamento alle timbrature di quella persona e giornata. |
| Prospetto mensile | Griglia compatta con giorno della settimana, weekend, persona e totale fissi, fonti distinte e dettaglio della cella. Su telefono mostra sette giorni per volta con navigazione e schede personali. |
| Ore per cantiere | Tabella per data, persona e cantiere; fonte, approvazione e costo secondo i permessi. Registrazione individuale e inserimento di squadra separati, filtri richiudibili su telefono, quote senza attribuzione esplicite. |

Una sola barra gestisce mese e vista. Il controllo mensile compatto apre il prospetto per verifica e chiusura. I salvataggi, le rettifiche, le attribuzioni, gli originali, la concorrenza e le protezioni sui documenti consolidati restano affidati alle operazioni native precedentemente sviluppate.

Gli indicatori Cantieri includono le quote anonime una sola volta: nel campione 3.296 h approvate, di cui 16 senza attribuzione, e 15 h in attesa, tutte senza attribuzione. Il costo complessivo resta da completare se esistono quote approvate non valorizzabili; l'importo noto è presentato come parziale.

## Excel e PDF generati dal gestionale

Il comando **Esporta Excel / PDF** è disponibile nelle tre viste. L'utente sceglie destinatario e, facoltativamente, persona; può includere anche i profili inattivi non presenti nella selezione ordinaria. Il perimetro del documento è dichiarato nel dialogo e indipendente dai filtri usati per consultare la tabella.

| Destinatario | Dati esportati |
| --- | --- |
| Consulente del lavoro | Nome, cognome, codice fiscale e matricola quando presenti; assunzione/cessazione, contratto, mansione, reparto, sede, CCNL/livello e ore contrattuali; riepilogo e giornate HR con causali e verifiche. |
| Commercialista | Dati HR e anagrafici, lavoro dei cantieri e costi disponibili, con i relativi permessi. |
| Responsabile di cantiere | Nominativi e mansioni, ore e attribuzioni di cantiere. Non comprende codice fiscale, CCNL, causali sanitarie e costi. |
| Anagrafica del personale | Anagrafica e organizzazione, senza richiedere i registri giornalieri HR o i rapportini. |

Il gestionale produce realmente i file tramite i renderer applicativi, non tramite documenti creati separatamente per il collaudo. Excel usa fogli, date e numeri nativi, intestazioni bloccate, filtri e formule con risultato memorizzato. Il PDF è A4 orizzontale, con intestazioni ripetute, numerazione delle pagine, colonne suddivise quando necessario e righe mantenute intere fra una pagina e l'altra. Per un periodo grande è un fascicolo dettagliato: selezionare una persona o la sola anagrafica riduce il documento.

I valori assenti restano vuoti; non diventano zero o «Non attivo». I totali incompleti sono segnalati. I file non costituiscono un calcolo di cedolino: maggiorazioni, qualificazione delle causali e dati contrattuali devono essere quelli verificati dall'azienda e dal consulente.

## Controlli e correzioni di integrità

- Letture paginate oltre 1.000 giornate; esportazione dell'intero mese, non soltanto della pagina visibile.
- Anagrafica estesa caricata su richiesta, a blocchi, con verifica di azienda e identificativi. Nessuna selezione di PIN, credenziali o IBAN.
- Fonti richieste in base al destinatario. Una fonte HR non pertinente in errore non impedisce un export anagrafico o di cantiere.
- Dati disabilitati ancora presenti in cache esclusi dalla selezione e dai controlli; revoca di permessi e cambio azienda/utente interrompono il documento in preparazione.
- Validazione di date reali, mese, azienda, profilo, duplicati e autorizzazioni prima di generare i file. Proiezione dei costi solo quando autorizzata; neutralizzazione delle formule nei testi XLSX.
- Ore dei profili storici attribuite alle effettive celle del rapporto selezionato. Nessuna fusione automatica di persone omonime.
- I controlli SQL riportano totale e fino a 250 dettagli: se il filtro «Solo da verificare» è parziale o la verifica non è disponibile, l'interfaccia lo dichiara e impedisce i CSV filtrati incompleti.

## Prova reale e limiti del clone

Il database locale PGlite carica 86 profili HR, 80 dipendenti, 215 commesse, 1.061 giornate di settembre, 2.220 timbrature, 220 rapportini, 22 tariffe storiche, squadre e collegamenti del campione Demo2. Le RPC HR eseguono il vero SQL della migrazione combinata. Non si tratta di un salvataggio simulato in memoria del frontend.

Il clone non equivale a un'istanza Supabase completa: l'identità SQL locale è una fixture amministrativa; autentica invece è la sessione dell'app. Nel campione non sono presenti richieste del periodo; lo storico delle chiusure e tutti i collegamenti ai documenti consolidati non sono riprodotti. Questi ultimi hanno prove sintetiche native nella precedente consegna, senza un collaudo end-to-end remoto in questa fase. La finestra Chrome di test intercetta le RPC verso il clone e blocca le altre scritture; questa protezione non è una modifica del comportamento di produzione.

Una rettifica della giornata di prova ha portato il totale della copia da 7.871,25 a 7.868,93 h. La lettura conclusiva online conserva 9,82 h e 1,82 di straordinario per la giornata originale; la copia ha 7,5 h e zero straordinario. I file dimostrativi descrivono questa copia rettificata.

Le 171 verifiche di chiusura nel campione comprendono calendari da completare, giornate mancanti, rapportini in attesa e attribuzioni: non rappresentano 171 errori accertati del gestionale. I campi fiscali mancanti nella demo sono segnalati, non inventati.

## Verifiche e misure

- Suite finale: 77 file, 812 test superati, Node 24, due worker. Include SQL nativo, integrazioni, permessi, viste, proiezioni per destinatario e file binari.
- Revisione export indipendente: 39 test su modello, lettura, dialogo e renderer prima dell'ultimo test di impaginazione; ulteriori regressioni per KPI anonimi e righe PDF intere.
- Browser autenticato: filtri, dettaglio, ritorno del focus, rettifica tramite SQL locale e rilettura; CSV con 1.061 giornate. Otto file Excel/PDF scaricati dai pulsanti reali per i quattro destinatari, più due esportazioni con tutti gli 86 profili includendo gli inattivi; le 1.061 giornate e il loro totale non vengono duplicati. Controlli di navigazione e schermate finali a 1440 e 375 px; precedente misura anche a 768, 1280 e 1920 px, senza overflow dell'intero documento.
- Excel ricalcolato con LibreOffice headless: 220 formule, nessuna cella errore e totale HR coerente con la copia locale. Non è stato eseguito un collaudo in Microsoft Excel desktop.
- PDF finali controllati sul testo di tutte le pagine e visivamente su pagine campione: nessuna pagina vuota o testo fuori pagina. PDF dettagliati: consulente 75 pagine, commercialista 113, cantiere 31, anagrafica 4. Il volume riflette il dettaglio del campione, non documenti riassuntivi.
- Larghezza della griglia, stessa demo e viewport 1440 px: da 2.709 a 1.615 px, circa il 40% in meno; lo scorrimento resta confinato nella tabella. Non è una misura di velocità del backend.
- ESLint di design/export: zero errori e una segnalazione preesistente sull'esportazione di un hook nel file della griglia. Il lint diretto di tutti i file del precedente intervento HR conserva anche un errore preesistente in `AccettazioneRendiconto`; il precedente controllo globale ratchet è passato senza regressioni. Nessuna soglia è stata aumentata.
- Build completa finale superata (191.59 s), prerender 248/248; typecheck generale superato con zero errori e soglia invariata (562.5 s). Evidenze in `verifiche-finali.json` e relativi log della consegna. L'artefatto `dist` del collaudo utilizza un backend fittizio e non deve essere distribuito.

## Ulteriori miglioramenti utili

1. Identificazione assistita dei profili omonimi e completamento di matricola, dati contrattuali e calendari, con conferma dell'utente; nessuna cancellazione automatica delle anagrafiche.
2. Esportazione di una revisione storica immutabile del mese e confronto con la successiva, collegati alle chiusure native.
3. Riepilogo PDF breve opzionale, separato dal fascicolo giornaliero completo, e tracciati concordati con lo specifico consulente paghe.
4. Causali e maggiorazioni aziendali configurabili con valori verificati, senza ricavare una busta paga dalle sole timbrature.
5. Collaudo su un'istanza Supabase separata con Auth, RLS, Storage e collegamenti documentali completi, prima di un rilascio del precedente SQL HR.

## Rilascio e ripristino

Le modifiche restano locali. Prima di un futuro rilascio occorre riallineare il worktree con main e le altre sessioni, ripetere i controlli sulla versione risultante e verificare la migrazione HR preesistente in ambiente separato. Questa fase di design/export non introduce ulteriori tabelle, dipendenze o migrazioni. Non distribuire il `dist` di prova, il profilo del browser o i dati della demo insieme al codice.

Il ripristino di questa sola fase consiste nel riportare i file modificati alla precedente versione HR e rimuovere i nuovi moduli di design/export, dopo aver preservato le eventuali modifiche successive. Il manifest e la patch della consegna identificano le versioni; non eseguire un reset dell'intero worktree e non modificare dati aziendali per ripristinare il frontend.
