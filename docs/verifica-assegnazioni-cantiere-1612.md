# Cantiere · verifica del 16 dicembre 2026

Ambito locale della commessa di simulazione DEMO2-0073. Per questa verifica i moduli sono stati aperti e compilati senza confermare nuove assegnazioni, richieste o prenotazioni. Nessun invio alle ditte.

## Ultimo ciclo locale

629 test superati in 61 file (44,97 s). ESLint e TypeScript mirati senza errori, git diff --check pulito. Bundle Rolldown con configurazione fittizia compilato in 39,28 s. Nessuna scrittura nei database delle aziende.

- Il riepilogo calcola il costo aggiuntivo dei nuovi incarichi diretti sulle ore effettivamente assegnate. Il test di 3,5 ore a 25,35 €/h produce 88,73 € previsti e zero consuntivati.
- In PGlite con schema ridotto, autorizzazioni e tariffa simulate si verificano il blocco in sola lettura, il ripristino di date e incarichi dopo errore, la doppia conferma di persona e squadra sulla sottofase e il rifiuto di date obsolete.
- Il salvataggio congiunto è predisposto nella migrazione locale 20291216120000. In assenza della funzione, la procedura a passaggi richiede conferma esplicita. La migrazione è stata caricata esclusivamente su database temporanei con dati sintetici.
- Il test dei viaggi multi-cantiere ora usa la funzione miei_hr_profili già inclusa nello schema di prova. Il ciclo mezzi copre prenotazione, presenza, rientro, mancata autorizzazione, spostamento su altra commessa e annullamento per errore. Affidamento, contratto, varianti, SAL e pagamenti sono verificati con prove distinte, senza invii o pagamenti reali.
- PostgreSQL 17 locale ha ripreso a funzionare dopo aver liberato due segmenti SysV vuoti di 56 byte del proprio utente, con creatori terminati e nessun processo collegato. Limiti invariati. Nessuna pulizia automatica.
- Per ripetere la prova dalla radice eseguire `python3 scripts/test-concorrenza-incarichi.py`. Il programma avvia un cluster temporaneo su socket privato senza TCP e controlla la sovrapposizione delle due sessioni con pg_blocking_pids. Le identità sono simulate con il ruolo authenticated. Lo schema è ridotto, con controlli di accesso simulati e policy di inserimento della sottofase estratta dalla migrazione.
- Doppia conferma simultanea riuscita con una sola riga da 88,73 €. Date incompatibili respinte alla seconda conferma. Revoca e riassegnazione della sottofase senza costo aggiuntivo. Dopo rollback della prima sessione la seconda completa il piano. A fine prova tre persone distinte, 266,19 € previsti e 0 € consuntivati. Negato anche il collegamento a un dipendente di altra azienda.
- Le assenze approvate incidono sulla disponibilità. Il controllo dei mezzi per quantità considera il picco di sovrapposizione visibile e segnala eventuali dati incompleti.
- Il listino propone costi solo con codice univoco e unità compatibile, con conferma manuale. Nel subappalto si evita il doppio conteggio delle quantità e si separano gli eccessi pagati dai residui su altri SAL.

## 📊 Prima verifica
| Metrica | Prima | Dopo |
|---|---|---|
| Ripartizione da Smontaggi | 29 voci passate al dialogo | 4 voci verificate a video |
| Verifica disponibilità in Chi lavora | Solo nel previsionale | Anche prima di assegnare |
| Errori TypeScript | 0 al comando radice | Controllo dedicato sui file modificati |
| Bundle locale | Non misurato | 1 min 29 s, alcuni file superano 1500 kB dopo la compressione del codice |
| Vulnerabilità npm | Audit senza lockfile compatibile | Non determinate |
| File rimossi | — | 0 |

## 🗑️ Rimosso
Nessun file o dato aziendale eliminato.

## 🔒 Sicurezza e dati
| Problema | Priorità | Intervento |
|---|---|---|
| Risorse visibili fuori dal contesto previsto | P3 | Scheda mezzi e mezzi delle persone subordinati alla visibilità del parco |
| Rimozione di un incarico | P3 | Il filtro sulla commessa si aggiunge a quello sull’incarico |
| Doppia assegnazione | P2 | Risoluzione dei profili HR in dipendenti quando consentita e controllo della squadra attiva |

La verifica riguarda l’interfaccia e le richieste del modulo. Non costituisce una certificazione delle policy del database.

## 🐛 Bug corretti
| Problema | File e riga indicativa | Causa | Correzione |
|---|---|---|---|
| Doppio conteggio possibile | OrderWorkPhases.tsx 746 | Confronto di identificativi HR e dipendente | Mappa dei componenti |
| Salvataggio anticipato | PianificaAssegnazione.tsx 107 | Attesa legata alle tariffe | Attesa esplicita e riprova |
| Elenco incarichi incompleto | useChiSottofasi.ts 25 | Lettura singola con limite | Pagine ordinate da 500 |
| Quantità esaurite ancora proposte | SubappaltoLavorazioni.tsx 330 | Bastava l’identificativo della voce | Verifica del residuo per le nuove richieste |
| Tutta la commessa nella ripartizione | SubappaltoLavorazioni.tsx 476 | La finestra riceveva tutte le misure | Filtri su voci e affidamenti pertinenti |
| Date incoerenti dei mezzi | PianoMezziCantiere.tsx 247 | Valore iniziale indipendente dalla fase | Periodo completo della fase, tutela delle date manuali |
| Ore presentate come libere con impegni incerti | DisponibilitaOperai.tsx 64 | Residuo calcolato con ore mancanti | Avviso di verifica |

## ♿ Accessibilità
Messaggi di stato per controlli in corso, date incomplete e quantità mancanti. Gli errori di lettura includono un comando per riprovare.

## ✨ Esperienza d’uso
Il 17 e il 18 dicembre la simulazione di un operaio per otto ore al giorno ha mostrato una stima di 16 ore e un altro impegno con ore da verificare. La scelta delle date per la stima è distinta dalla modifica delle date della lavorazione. La squadra demo di tre persone ha reso non selezionabili i tre singoli componenti già inclusi.

## ⚡ Prestazioni
Le pagine aggiuntive per gli incarichi vengono lette solo se la pagina precedente è piena. La disponibilità richiede un periodo valido e persone selezionate. Nessuna misura dei tempi in produzione.

## ✅ Checklist test finale
- 272 prove superate su 26 file in Vitest con due processi. Una ripetizione precedente con tre processi ha avuto cinque timeout e un processo non avviato.
- Prova locale dei pop-up eseguita senza conferma di scritture.
- Bundle locale Rolldown riuscito con configurazione fittizia. Pipeline completa, logout, test su Safari, Firefox, mobile, console e Lighthouse non verificati.
- Nessun rilascio o migrazione in questa fase.

## 🔴 Problemi non risolti
| Priorità | Limite | Intervento suggerito |
|---|---|---|
| P1 | Migrazione preparata, non installata | Verificare le policy complete in un ambiente separato con tutte le migrazioni |
| P2 | Impegni con ore mancanti o cantieri non visibili | Esplicitare chi deve completare le ore e permettere una verifica lato server prima della conferma |
| P2 | Avviso sui mezzi limitato alle prenotazioni visibili | Controllo trasversale alle commesse con quantità, noleggi e rientri parziali |
| P2 | Costo mancante su tutte le 29 voci demo | Verificare la copertura del listino e le voci affidate senza modificare i dati demo |
| P2 | Verifica operativa incompleta | Verificare il percorso in due browser con autenticazione reale su un ambiente separato |


## Verifica delle destinazioni e dei mezzi

- La scelta di una voce sostituisce la selezione della sua fase. Se si toglie la fase attiva, la destinazione passa a una fase rimasta selezionata. Una prova del modulo verifica il destinatario inviato alla funzione simulata per la ditta.
- Il riepilogo mostra risorse, nuovi incarichi, collegamenti già presenti e periodi sostituiti. Le operazioni avanzate richiedono una sola destinazione e il permesso di modifica della commessa.
- Su 29 sottofasi simulate, un operaio già presente su una voce e una squadra nuova producono due gruppi di 28 e 29 incarichi. Gli incarichi della stessa risorsa vengono inviati insieme. Nella modalità di compatibilità risorse diverse e modifiche alle date restano operazioni separate.
- Per il subappalto, voci di computo distinte che condividono una sottofase restano selezionabili separatamente.
- Per i mezzi singoli il controllo considera anche l’arrivo anticipato. La richiesta alle altre commesse della stessa azienda restituisce solo un conteggio e ignora prenotazioni annullate o rientrate. Il test simula la risposta. La verifica è informativa e non impedisce due prenotazioni simultanee.

## Collaudo aggiuntivo con Chromium e WebKit

Esecuzione locale con `python3 scripts/test-concorrenza-incarichi.py --browser`. Due browser indipendenti, PostgreSQL 17 su socket privato e credenziali SCRAM temporanee. Playwright intercetta tutte le richieste delle pagine e gestisce le sessioni nel laboratorio. Si caricano il componente PianificaAssegnazione e le funzioni del progetto per costruire il piano. I dati di tariffa, le risorse e i profili sono sintetici. Il salvataggio passa direttamente alla funzione SQL della migrazione locale. Le regole di visibilità delle commesse e dei profili sono ridotte per la prova.

- Due invii contemporanei della fase e della sottofase, con attesa verificata tramite pg_blocking_pids. Una sola assegnazione per livello, 88,73 € previsti e 0 € consuntivati.
- Due date diverse a partire dalla stessa versione producono un successo e un conflitto visibile. Entrambi leggono la stessa data dal database.
- Password errata, sessione chiusa, tentativi di modifica da sola lettura e da altra azienda respinti. Nessuna lettura diretta delle tabelle dei costi per i due profili limitati. L'altra sessione resta attiva.
- Firefox non ha completato l'avvio. WebKit ha completato il percorso come secondo browser.
- Restano da verificare il login Supabase Auth, PostgREST, il rinnovo delle sessioni e le policy complete con l'intera applicazione in un'installazione isolata. La prova a due browser copre le assegnazioni. Mezzi e subappalto hanno prove separate.

## Supabase Auth e PostgREST in isolamento

Prova separata in scripts/qa-cantiere-auth.mjs, con Docker Colima locale attivo, DOCKER_HOST sul socket locale di Colima e DOCKER_CONTEXT non impostato. Quattro account temporanei, PostgreSQL 17 senza rete, GoTrue 2.197.0 e PostgREST 14.5. Le chiamate del client Supabase da Chromium e WebKit sono inoltrate al solo loopback del laboratorio. Container eliminati a fine prova.

Superati login simultaneo, rifiuto password errata, refresh, logout indipendente, lettura anonima negata, sola lettura e isolamento fra aziende sullo schema sintetico. Le cinque transizioni del subappalto usano un aggiornamento condizionato allo stato precedente. Entrambi i browser confermano 570 € per il mezzo, 1.300 € per il contratto, 1.000 € di SAL lordo e 950 € netti pagati nella simulazione. Nessun movimento reale.

Limite di copertura: le transizioni e le policy delle tabelle prove e ruoli sono specifiche del laboratorio. Sono state eseguite le funzioni applicative di costo e stato tramite il client nel browser. Mancano il percorso grafico integrale, le RPC operative dei moduli con GoTrue e la matrice delle policy originali su un clone sintetico completo. Il test delle assegnazioni precedente resta separato.

## Replica integrale dalle migrazioni del checkout

PostgreSQL 17 in Docker senza rete, cron disabilitati. 7.133 migrazioni applicative e 74 di base storage completate. Configurati nella sola replica i checkpoint Auth, la proprietà delle tabelle di GoTrue e la lettura dei claim JWT del PostgREST locale. Nessuna copia della produzione. Le funzioni esterne sono disattivate. Il conteggio di 6.190 policy rappresenta l'inventario, non la copertura dei test.

Sono state eseguite sette verifiche SQL per ciascuna delle nove identità con sessioni GoTrue, usando il ruolo authenticated e annullando le scritture. Sì indica una riga visibile o una modifica accettata nella prima azienda, salvo la colonna della seconda commessa.

| Profilo | Commessa A | Commessa B | Legge mezzo | Legge ditta sicurezza | Assegna | Modifica mezzo | Modifica ditta sicurezza |
|---|---|---|---|---|---|---|---|
| Admin | sì | no | sì | sì | sì | sì | sì |
| Ufficio | sì | no | no | sì | sì | no | sì |
| Capocantiere | sì | no | no | sì | no | no | sì |
| Operaio | sì | no | no | sì | no | no | sì |
| Sola lettura | sì | no | no | sì | no | no | sì |
| Bloccato | no | no | no | no | no | no | no |
| Admin B | no | sì | no | no | no | no | no |
| Multi azienda | sì | no | no | sì | sì | no | sì |
| Operaio B | no | sì | no | no | no | no | no |

Conferma separata via PostgREST con rilettura della riga fittizia. Sola lettura e operaio hanno modificato la ragione sociale in subappaltatori_sicurezza. Il tentativo dall’altra azienda ha lasciato la riga invariata. Da correggere prima di un rilascio, dopo aver verificato le esigenze dei ruoli autorizzati.

Chromium admin e WebKit ufficio sul frontend locale. Visitate commessa, liste mezzi e subappaltatori, inventario, dettaglio mezzo e dettaglio ditta. L'ufficio è stato reindirizzato o ha visto accesso negato nelle aree riservate. Errore 42703 nella lettura del campo companies.brand_logo_dark_url. Le risposte 501 per manage-totp e track-user-session dipendono dal laboratorio.

Nel popup della fase, admin ha aperto Chi lavora, Mezzi, Subappalto, Economia e Previsionale. Ufficio ha aperto Chi lavora ed Economia, con elenco operai vuoto e senza le altre tre schede. Non provati tutti i dialoghi secondari, i passaggi di firma, invio, SAL e rientro dalla UI integrale. Replica locale conservata spenta nel container eic-history-08f7d745f4.

## Verifica dopo la migrazione locale 20291216130000

La matrice precedente descrive la situazione iniziale. Con la migrazione applicata alla sola replica, la lettura delle ditte sicurezza richiede la visibilità di subappaltatori, sicurezza cantiere o amministrazione subappaltatori. Le scritture richiedono visibilità subappaltatori e modifica commesse, con sola lettura esclusa. Le restrizioni precedenti restano attive. Tra i nove profili solo l’amministratore della prima azienda ha letto, creato, aggiornato e cancellato la ditta di prova. Il test scripts/qa-permessi-cantiere.mjs usa transazioni annullate. Confermata anche la mancata modifica tramite PostgREST con rilettura della riga.

La funzione commessa_operai_assegnabili ha restituito due nominativi per admin, staff e multi azienda, zero per gli altri sei e zero per una commessa con azienda incoerente. Chromium admin e WebKit ufficio hanno mostrato Capo Locale e Operaio Locale, entrambi hanno salvato lo stesso operaio sulla fase, una sola assegnazione persistita. Verificate le schede disponibili nei due ruoli. Aperte aggiunta mezzo e nuova richiesta di offerta da admin, senza invii. La lettura del logo non ha più dato 42703.

663 test automatici superati in 64 file e lint mirato pulito. La replica risponde 501 per le funzioni disabilitate track-user-session e manage-totp. Il controllo finanziario dell’ufficio riceve 403, coerente con i permessi. Non certificati tutti i ruoli personalizzati, le operazioni indirette via altre RPC o il ciclo UI integrale di noleggio, rientro, firma, SAL e pagamento.

## Collaudo grafico locale TEST-18

Chromium e WebKit, due sessioni del profilo admin sintetico, database e storage isolati. Noleggio Elevatore QA 18 con arrivo e rientro il 16/12/2026, costo previsto 570 €, storico Rientrato confermato nel secondo browser. Nessuna fattura di noleggio registrata.

Contratto TEST-18 da 1.200 € più 100 € di oneri. Per consentire il caricamento è stato ripristinato USAGE sullo schema storage per authenticated e service_role nella sola replica. Copia cartacea simulata SIMULAZIONE-TEST-18.pdf archiviata e firma registrata a video. Nessuna firma valida, OTP o consegna esterna.

SAL ricevuto in Chromium, approvato in WebKit. Lordo 1.000 €, garanzia 5% (50 €), netto 950 €. Primo versamento fittizio di 350 €. Chromium aveva mantenuto il dato precedente e il server ha rifiutato la richiesta obsoleta di 950 € (P0001). Dopo ricarica, saldo di 600 €. In entrambi i browser pagato 950 €, da pagare zero. Residuo lavori 300 €, avanzamento 77%. Resta la segnalazione contabile attesa per assenza di fattura. La ditta fittizia non ha DURC. Aggiornamento automatico tra browser non verificabile con WebSocket bloccati.

### Secondo SAL e aggiornamento tra sessioni

Replica isolata, utenti amministratori distinti, Chromium e WebKit. Sul contratto sintetico TEST-18 il SAL n. 2 da 100 euro con ritenuta di 5 euro è stato approvato da WebKit. Chromium ha ricevuto l’approvazione. Dopo il pagamento di 35 euro da Chromium la conferma da 95 euro in WebKit è stata disabilitata. Alla riapertura erano disponibili 60 euro. Saldo da WebKit, rilettura automatica in Chromium con 1.045 euro pagati sui due SAL e residuo zero.

Scadenza DURC senza file rilevata dall’altra sessione. Fattura QA19-001 inserita nella replica e rilevata da entrambi come da registrare. Nessuna associazione automatica per semplice corrispondenza di importo. Non provata la registrazione contabile della fattura.

Eseguire `node scripts/qa-firma-sub-locale.mjs` per provare la pagina pubblica con Edge Functions simulate in memoria su due browser. Copre OTP errato, conferma e riuso respinto dal simulatore. Non certifica la verifica OTP lato server, il recapito o la produzione del PDF firmato.

### Firma con backend e riconciliazione

Con la replica OS360 isolata e il bridge nativo sulla porta 8086, eseguire `node scripts/qa-firma-sub-backend-locale.mjs`. Crea un nuovo subappalto sintetico. Le funzioni FEA vengono caricate con esbuild ed eseguite su Node con client locale, intercettando le consegne. Chromium ha ricevuto il rifiuto del codice errato, WebKit ha completato la firma semplice. Verificati hash dell’originale e del PDF archiviato di due pagine. Riuso rifiutato con 409.

Applicate in replica le migrazioni 20291216140000 e 20291216141000. QA19-001 con imponibile di prova corretto a 95 euro collegata a TEST-18 SAL 2. Il pulsante Riconcilia versamenti ha associato le due uscite preesistenti di 35 e 60 euro al costo, saldo confermato in database. Secondo tentativo respinto. Per casi parziali o con più fatture serve verifica manuale.

Due sessioni dello stesso admin locale. In assenza del server Realtime, notifiche PostgreSQL temporanee tradotte in eventi websocket dal laboratorio Playwright. WebKit ha richiesto il dato dopo 172 ms dalla notifica e visualizzato il saldo 1,6 s dal clic Chromium. Tempi di una singola prova. Rimane da verificare il trasporto nativo Supabase Realtime. Trigger temporanei rimossi.

### Realtime nativo, quote e cronoprogramma

Supabase Realtime v2.34.47 in Docker nella rete isolata del database, con replica logica. WebSocket inoltrato tramite tunnel locale senza sintetizzare gli eventi. Due utenti GoTrue distinti della stessa azienda, il secondo temporaneamente company_admin e poi ripristinato company_staff. Due modifiche anagrafiche in senso opposto visibili dopo 730 e 766 ms dal clic. Tempi di due prove, non una garanzia.

SAL 1, fatture QA21-350 e QA21-600. Verifiche in transazione annullata di pagamento parziale 350 su 600 e rifiuto 600 su 350. Riconciliazione contemporanea dagli amministratori su due fatture diverse, saldate con le due uscite originarie per complessivi 950 euro. Una singola uscita può essere assegnata solo per intero.

Cronoprogramma della commessa sintetica OS360-LOCAL-A. Voce senza resa, durata provvisoria di un giorno da confermare. Impostando otto giorni dal 16/12/2026 la data finale è il 28/12/2026. Anteprima con partenza al giorno 2 e durata 7 verificata. Salvato il piano 16–28 dicembre, verificato sul grafico e nel database. Test della proiezione lineare con esclusione dei dati insufficienti. Suite mirata di 179 test superata.
