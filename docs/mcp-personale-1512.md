# Assistenti personali e preventivi per intervento

Vedi [collaudo, consegna PDF e attività residue](mcp-collaudo-1512.md).

## Rapportini e computi di commessa

Usare una sessione personale aziendale. Le scritture richiedono modalità operativa e conferma esplicita sul riepilogo. Riutilizzare la revisione e gli stessi valori mostrati in anteprima. A parità di operazione conservare il request_id anche dopo un’interruzione.

- Partire da `rapportini_commessa` e verificare data e commessa. `storico_rapportino` restituisce motivi e nomi dei campi, senza le copie integrali. `voci_rapportino` richiede visibilità di costi e importi.
- Per correggere una descrizione o le ore, usare `anteprima_rettifica_rapportino` e poi `rettifica_rapportino`. Con presenze registrate, le ore si correggono dal gestionale. Per una voce libera usare `anteprima_rettifica_voce_rapportino` e `rettifica_voce_rapportino`. Escludere viaggi. Indicare il motivo e solo i valori da cambiare. Verificare lo stato di approvazione dopo il salvataggio e rigenerare il PDF se necessario.
- Cercare il documento in `computi_commessa` e leggere `voci_computo_commessa` seguendo prossimo_offset. Per un computo contrattuale, usare `anteprima_variante_computo` e `crea_variante_computo` con titolo e motivo. La copia è una bozza. Proseguire con il nuovo computo_id.
- Per una voce ordinaria in bozza, usare `anteprima_voce_computo` e `salva_voce_computo`. Specificare aggiungi oppure modifica, con voce_id solo per la modifica. Riportare descrizione, unità, quantità, prezzo unitario e motivo. L’importo di riga è arrotondato ai centesimi. Restano conservati misure, legami con le piante e totali di estrazione. Verificare il riepilogo nel gestionale prima di approvare. Sono esclusi computi ripartiti e modifiche di righe a corpo, detrazioni, sicurezza o voci escluse.

Per questi strumenti occorrono visibilità estesa delle commesse, accesso al giornale per i rapportini, costi e importi per computi e voci economiche. Le anteprime delle modifiche richiedono anche i permessi di modifica. I controlli delle procedure e delle righe restano attivi.

## Simulazione di margine

Usare simula_margine_preventivo con il costo complessivo confermato, il margine obiettivo sul ricavo e, se noto, il prezzo finale già scontato. Usare euro al netto dell’IVA e al massimo due decimali. Servono visibilità di preventivi, costi, margini e importi.

Con costi di 56.000 € e ricavi di 80.000 € il margine lordo è 24.000 €, pari al 30% dei ricavi. Il ricarico sul costo è il 42,86%. Con un obiettivo del 30% non è possibile concedere ulteriori sconti a parità di costi. Per un costo di 100 € il prezzo minimo viene arrotondato a 142,86 €. Controllare obiettivo_raggiunto, perché una percentuale arrotondata può nascondere uno scarto di un centesimo.

La simulazione usa solo i valori forniti. Prima di applicare un prezzo verificare il costo complessivo, le quantità e la versione del preventivo. Il comando non salva le modifiche.

## Acquisti e consegne da DDT

1. Per l’ufficio acquisti, materiali_validati_acquisti elenca fino a 25 materiali per pagina, filtrati dal gestionale sulle commesse accessibili. Mostra il fabbisogno lordo. Per decidere quanto ordinare serve il calcolo del residuo.
2. Con accesso a costi, acquisti e commesse, chiedere fabbisogno_acquisti_commessa. Esempio con 12 metri previsti, 2 coperti dal magazzino, 3 in bozza e 3 già ordinati. Restano 4 metri ordinabili. Il metro già ricevuto fa parte dei 3 ordinati e non viene sottratto una seconda volta.
3. Per creare una bozza confermare il fornitore, le quantità, i costi e l’IVA. Usare crea_bozza_ordine_materiali con la revisione appena letta. È possibile ordinare una parte del residuo, salvo distinte per posizione. Se cambiano prezzi o coperture ripetere la verifica. La bozza resta interna. Per inviarla usare il gestionale.
4. Su un ordine emesso leggere dettaglio_ordine_acquisto. Per la merce attesa usare registra_preavviso_ddt. Il preavviso non modifica le giacenze.
5. Quando la merce arriva, usare verifica_righe_ddt e anteprima_ingresso_ddt con identificativi della bolla, della riga e quantità realmente consegnata. Confermare articolo, magazzino, quantità ed eventuale costo di commessa. Solo dopo conferma usare conferma_ingresso_ddt con la stessa revisione. Ricontrollare i movimenti e il residuo dell’ordine. Per una consegna successiva ripartire dall’anteprima.
6. In caso di interruzione verificare stato_lavoro e la scheda del DDT o dell’ordine. Per ripetere la stessa richiesta conservare request_id e tutti i parametri. Non creare un nuovo tentativo per aggirare un esito incerto.

Le scritture richiedono OAuth aziendale operativo e i permessi di modifica. La bozza richiede modifica commesse, gestione acquisti e visibilità dei costi. Il carico richiede modifica di commesse e magazzino. Gli utenti limitati alle assegnazioni possono usare solo la lettura dei materiali validati se abilitati agli acquisti. Per i profili limitati a un singolo magazzino usare il gestionale.

Il carico ordinario da DDT in chat copre una riga per volta, per articolo già censito, ordinario, con unità coincidenti e unico magazzino attivo. Per garanzie speciali, ripartizioni, resi su bolle diverse, danni, eccedenze, nuovi articoli, misure speciali e consegne dirette in cantiere usare la scheda DDT.

## Resi, matricole e fatture fornitore

Per ogni scrittura usare la sessione operativa personale, mostrare l’effetto e attendere la conferma. Mantenere lo stesso `request_id` quando si ripete la medesima richiesta. Se i dati cambiano, ripartire dalla lettura e ottenere una nuova conferma. Le operazioni di magazzino qui descritte sono nascoste ai profili limitati alle proprie assegnazioni o al proprio magazzino.

| Richiesta in chat | Procedura |
|---|---|
| «Cosa posso riportare dal cantiere?» | `materiali_restituibili_commessa` sottrae posa e rientri. Per un rientro fisico usare `registra_rientro_commessa` con il candidato e la revisione appena letti. Indicare le matricole esatte per gli articoli serializzati. Per il materiale sfuso passare una lista vuota. |
| «Dove si trova la matricola QA1?» | `cerca_matricola` restituisce le corrispondenze esatte con stato, articolo, magazzino e scadenza della garanzia. Se ci sono più corrispondenze verificare l’articolo. |
| «Sono arrivate due unità senza DDT» | Leggere `dettaglio_ordine_acquisto`, poi `anteprima_matricole_oda`. Su una singola riga serializzata con articolo censito, magazzino attivo e nessuna bolla abbinata, confermare i numeri letti sulle unità, la data effettiva e l’assenza del DDT. Usare `ricevi_matricole_oda` per un massimo di 100 unità alla volta. |
| «Adesso ho ricevuto la bolla» | `ddt_per_ricezioni_oda` confronta riga, fornitore, unità e quantità. Con `collega_ddt_ricezione` documentare solo le unità già caricate, entro entrambi i residui. Ricontrollare `residuo_ddt` in `verifica_righe_ddt`. |
| «Abbiamo restituito al fornitore tre pezzi» | Da `verifica_righe_ddt` selezionare l’ingresso originale. Usare `anteprima_reso_fornitore` e poi `conferma_reso_fornitore` sulla stessa riga. Vale per scorte ordinarie senza matricole o garanzie speciali. L’operazione registra l’uscita e aggiorna l’ordine. Non emette una nota di credito. |
| «Abbina la fattura alle consegne ricevute senza bolla» | In `righe_fattura_fornitore` cercare il numero esatto e scegliere il documento per fornitore e data. In `ricezioni_per_fattura` confrontare numero linea, articolo, prezzo e residui. Confermare che l’articolo coincide e usare `collega_fattura_ricezione`. La quota incide sul costo. Non registra pagamenti o nuovi carichi. |
| «Correggi l’abbinamento della fattura» | Leggere le quote di `ricezioni_per_fattura`. Per errore materiale scegliere `errore` con la revisione della ricezione. Per una nota già ricevuta, scegliere la riga da `note_credito_per_ricezione` e usare la sua revisione con `nota_credito`. Specificare quantità e motivo in `rettifica_quota_ricezione`. Ricontrollare il residuo. |

## Carico con matricole e gestione dei lotti

Per «Sono arrivati due inverter sulla bolla 42, matricole P1 e P2», partire da `verifica_righe_ddt`. Usare `anteprima_ricevi_matricole_ddt` con bolla, riga, data effettiva e numeri letti sulle unità. Controllare articolo, ordine, magazzino e quantità residue. Dopo conferma usare `ricevi_matricole_ddt` con la stessa revisione. Il sistema registra il carico, collega la bolla e salva il riferimento su ogni matricola in una transazione unica. Se la merce risulta già caricata senza documento, verificare `ddt_per_ricezioni_oda` prima di procedere.

- `cerca_matricola` restituisce anche l’identificativo del lotto. Per ricostruire i documenti usare `traccia_matricola` con l’identificativo della singola unità. Richiede anche accesso alle commesse. I documenti mancanti o non visibili restano vuoti.
- Per consultare scadenze e associazioni usare `lotti_magazzino` e `matricole_lotto`. Distinguere la quantità dichiarata dal numero delle matricole associate e dalla disponibilità fisica.
- Per creare un lotto usare `anteprima_crea_lotto_matricole` e `crea_lotto_matricole`. Fornire articolo, codice, numeri reali ed eventuale scadenza. La quantità iniziale corrisponde al numero di matricole.
- Per un lotto già censito usare `anteprima_assegna_matricole_lotto` e `assegna_matricole_lotto`. Servono matricole libere dello stesso articolo e deposito. Il sistema rifiuta il superamento della quantità dichiarata. Non sposta matricole da un altro lotto.

Limite di 100 matricole per chiamata. Il carico richiede accesso a ordini, acquisti e modifica del magazzino. Creazione e assegnazione dei lotti richiedono modifica del magazzino. I lotti di merce sfusa sono consultabili. Per modificarli usare la scheda del gestionale.

## Calendario dei cantieri

Per «che lavori ho questa settimana?» usare `calendario_cantieri_personale`. Usare `calendario_cantieri_squadra` solo per chi dispone della vista di squadra e può vedere tutte le commesse. Consultare fino a 31 giorni alla volta e ridurre il periodo oltre 200 interventi. Segnalare le bozze e le giornate modificate dopo la pubblicazione. Le due viste mostrano gli orari, gli interventi e il numero di persone. Non pubblicano il programma né inviano avvisi.

### Preparare un turno e pubblicare la giornata

1. Per «Prepara la squadra di domani dalle 8 alle 12 sulla commessa C15» leggere `calendario_cantieri_squadra` e `addetti_programmazione`. Risolvere eventuali omonimi prima di selezionare le persone.
2. Usare `anteprima_turno_cantiere` con data, orari, commessa e profili da aggiungere. Per una modifica specificare l’intervento esistente, le eventuali aggiunte e rimozioni e il responsabile. La squadra esistente è conservata se non si chiedono variazioni.
3. Controllare il confronto prima e dopo. Risolvere anche gli avvisi sulle assenze parziali. Con conferma e revisione usare `salva_turno_cantiere`. La giornata resta in bozza.
4. Per pubblicare, mostrare `anteprima_pubblicazione_cantieri` con tutti gli interventi e i destinatari. Spiegare che possono essere abilitati accessi ai cantieri e inviati avvisi sui canali configurati. Chiedere conferma esplicita separata per l’intera giornata. Soltanto allora usare `pubblica_programma_cantieri` con invii abilitati e `autorizza_avvisi=true`. Riportare gli avvisi registrati e gli addetti senza app. La consegna sul dispositivo va verificata separatamente.

Servono calendario di squadra, modifica commesse e visibilità degli operai. La prima pubblicazione richiede la programmazione operativa attiva. Le modifiche coprono turni nella stessa giornata da oggi in avanti, su bozze complete con soli interventi di commessa, fino a 100 interventi e 200 profili. Per giornate miste, già pubblicate, turni notturni e modifiche di mezzi o squadre esterne usare la programmazione nel gestionale.

## Dal contratto alla commessa

Per un preventivo classico accettato usare trasforma_preventivo_in_commessa. Per i dieci moduli specializzati occorrono il contratto firmato e il modello salvato con il progetto. Usare un collegamento personale aziendale con il modulo attivo, accesso alle opportunità e agli importi, e permessi di modifica di preventivi e commesse. Per salvare occorre la modalità operativa.

1. Richiedere anteprima_commessa_intervento con chiave e progetto_id. Nei moduli edili si può scegliere raggruppa_capitoli per avere una fase per capitolo. Per fotovoltaico e serramenti lasciarlo disattivato.
2. Leggere tutte le pagine usando prossimo_offset e la stessa revisione. Ricontrollare imponibile, IVA, totale, materiali proposti, esclusioni, fasi e rate. Per modificare manualmente la selezione dei materiali utilizzare il gestionale.
3. Chiedere conferma. Usare converti_commessa_intervento con le stesse opzioni, la revisione, confirmed e un request_id univoco. Se la revisione cambia, ripetere l’anteprima. Una copia dello stesso contratto già convertito richiede una variante.
4. Conservare commessa_id. Se avvio_confermato è falso la commessa esiste già. Controllare le fasi e le rate di partenza senza ripetere il salvataggio. I conteggi presentati provengono dall’anteprima, prima degli eventuali modelli di avvio.
5. Se la risposta si interrompe, verificare stato_lavoro e richiedere nuovamente l’anteprima. Con gia_convertito il server ha riletto la commessa esistente mediante l’identità dell’utente. Nessun nuovo ordine di acquisto viene inviato ai fornitori.

## Collegamento a una trattativa

Per i dieci moduli specializzati, leggere prima dettaglio_preventivo_intervento e lista_opportunita. Mostrare al titolare o al collaboratore il cliente, il numero della bozza, la trattativa e l’importo. Avvisare che il gestionale può aggiornare il valore dell’opportunità. Dopo conferma usare collega_preventivo_opportunita con la revisione della bozza, l’identificativo della trattativa, il suo updated_at e contact.id. Il comando richiede un collegamento personale operativo, i moduli attivi, la modifica di preventivi e opportunità e la visibilità di contatti e importi.

Una bozza già collegata non viene riassegnata. Se la scheda cliente o l’email non corrispondono, correggere i dati nel gestionale e ripetere la verifica. Dopo il collegamento rileggere il dettaglio prima del PDF e la trattativa prima del ricontatto. Il campo opportunita_id assente indica che il collegamento non è verificabile. Un valore esplicitamente nullo indica che la bozza non è collegata.

## Posta e attività commerciali

Per un preventivo specializzato, dopo la verifica della revisione si può chiedere di preparare una bozza dalla propria casella attiva. Confermare il destinatario, il testo e l'allegato. La bozza resta in Posta e non parte alcuna email. Le caselle degli altri utenti sono escluse. Questa funzione richiede accesso operativo personale, visibilità di Posta, opportunità e importi e facoltà di modificare i preventivi.

Per il ricontatto, indicare un'opportunità, un titolo e una scadenza. L'assistente verifica il contatto corrente, chiede conferma e crea un'attività assegnata all'utente collegato. Se l'opportunità è cambiata, ripetere la lettura prima di confermare. Servono visibilità di contatti e attività e permesso di modifica delle opportunità.

## Accesso

In Impostazioni → Integrazioni l’amministratore abilita i collegamenti del personale. Ogni utente interno abilitato apre Impostazioni → Mio profilo, copia l’indirizzo e collega il proprio account in ciascun client OAuth. Claude e ChatGPT possono coesistere. Una nuova autorizzazione dello stesso utente e client sostituisce il precedente ambito, anche se il client è usato su un’altra impresa. Le chiavi API restano amministrative.

Il profilo elenca solo i consensi dell’utente per l’impresa corrente. La gestione aziendale mostra gli intestatari nei limiti dei profili leggibili. La revoca chiude il collegamento in EIC e sul profilo personale tenta anche di rimuovere il consenso OAuth del client. Con personale disabilitato rimane il collegamento dell’amministratore.

Consulente legge. Proponi accoda le modifiche compatibili con l’esecuzione differita. Operativo abilita le azioni personali, nei limiti di ruolo, permessi, sola lettura, dati assegnati e piano. Alcuni strumenti rimangono riservati all’amministratore, inclusi gli invii reali. Con visibilità solo sui dati assegnati, le operazioni prive di filtro individuale sono indisponibili.

## Procedura di rilascio

1. Verificare in staging le definizioni delle RPC rispetto alle migrazioni del repository. Applicare prima i due file 20291216063000 e 20291216063001. Il secondo aggiorna i consensi per accettare Proponi senza riattivare consensi revocati. Applicare poi 20291216063002 e 20291216063003 per preavvisi DDT e stato delle proposte.
2. Applicare 20291216063004 per i moduli edili e i serramenti e 20291216063005 per le varianti FV. Quando cambiano gli editor eseguire `node scripts/build-mcp-modelli.mjs` e `node scripts/build-mcp-fv.mjs`. Verificare la parità con mcpCatalogoVendita e mcpModelliFv.
3. Applicare 20291216063006 e le successive migrazioni indicate nel collaudo, fino a 20291216063012_mcp_revoca_limitata. Verificare la mappa delle dipendenze in platform-mcp/import_map.json e pubblicare fv-genera-pdf e poi platform-mcp con modelliVendita.mjs, modelloFv.mjs e renderModelli.mjs, poi il frontend. Non attivare in blocco aziende esistenti. Verificare la disponibilità degli strumenti dopo una nuova sessione OAuth.
4. Su due imprese di test eseguire accesso con due utenti e due client. Revocare un client personale e verificare che gli altri funzionino. Togliere una pagina durante la sessione e verificare sia elenco sia chiamata diretta. Ripetere dopo approvazione differita e con un ruolo ristretto.
5. Provare in entrambi i client il percorso riportato sotto. Verificare che un cambio delle ipotesi o del modello avvenuto dopo il salvataggio non alteri il documento già creato.
6. In caso di regressione sospendere i collegamenti interessati, ripristinare server e client precedenti e conservare i documenti creati. Verificare lo stato delle richieste prima di ripetere una scrittura.

## Come scegliere il documento

Il catalogo specializzato usa SALES_AREAS e i costruttori del gestionale. La revisione del 15 dicembre contiene 602 interventi in dieci preventivatori, oltre alle offerte classiche attive di ciascuna impresa. Una ricerca restituisce solo le aree abilitate, venti risultati alla volta.

1. Cercare il modello per nome in `catalogo_modelli_vendita`. Controllare anche le offerte classiche in `modelli_preventivo`. Se più modelli corrispondono, far scegliere prima di creare. Un nome di intervento e un UUID di offerta classica non sono intercambiabili.
2. Verificare le misure e i prezzi. Per le lavorazioni, `modelli_computo` propone 133 modelli standard e le versioni aziendali. `voci_modello_computo` usa le formule del gestionale. Chiedere le misure effettive prima di calcolare e confermare inclusioni, quantità manuali e prezzi. Le due operazioni richiedono il modulo analisi costi e i permessi di lettura sui preventivi, sui costi e sui margini. Il modello di lavoro fornisce voci e quantità, quello di vendita definisce la veste del documento. Cercare gli articoli con `lista_listino` e usare `carica_voce_listino` per l’inserimento richiesto e autorizzato. Passare `famiglia_id` per conservare il collegamento. Il fotovoltaico usa il proprio catalogo tecnico.
3. Per esempio, per una trasformazione vasca in doccia, usare `crea_preventivo_intervento` con `bagni/vasca-doccia`. Confermare cliente, cantiere, IVA, quantità e prezzi netti. Gli otto computi edili partono senza detrazioni. I serramenti richiedono anche tipologia, pezzi interi, larghezza e altezza in millimetri. Per un intervento su impianto FV esistente indicare anche potenza e pannelli totali dopo i lavori. La manutenzione può contenere solo servizi.
4. Verificare il modello salvato e chiamare `pdf_preventivo_chat` con chiave e progetto_id. Il link alla scheda è distinto dal PDF. Per le bozze esistenti usare `cerca_preventivi_intervento` con la stessa chiave. Il link richiede accesso al gestionale. Controllare misure, condizioni e parti tecniche prima dell’esportazione. Le copie personalizzate rimaste solo nel browser non sono disponibili al server.
5. In staging provare una personalizzazione sincronizzata e una non valida. Nel secondo caso la creazione deve fermarsi. Riprovare dopo aver tolto il modulo, anche con lo stesso identificativo della richiesta precedente.

## Prove funzionali

- Classico. Selezionare un’offerta attiva da modelli_preventivo. Passare modello_id e gli eventuali famiglia_id in crea_preventivo. Verificare sul database sia il modello sia le righe. Generare il link con pdf_preventivo.
- Nuovo impianto FV. Richiedere i dati reali di consumo, costo energia, ore di sole, IVA e ubicazione. Leggere catalogo_fotovoltaico e inserire eventuali prodotti mancanti con crea_componente_fotovoltaico. Creare la bozza con crea_preventivo_fotovoltaico, poi usare documento_fotovoltaico. Alla prova con 12 pannelli da 500 W a 100 €, inverter a 900 € e posa a 600 €, l’imponibile è 2.700 €. Con IVA di prova del 22% il totale è 3.294 €. Nessuna emissione o firma implicita.
- Il modello personalizzato sincronizzato ha precedenza su quello editoriale. Controllare copertina, logo, descrizioni e totali dal documento in EIC. Per il cliente azienda è necessaria la conferma del prospetto economico nel wizard. Il modulo salva un documento HTML stampabile come PDF dal browser. Se il calcolo fallisce, riprendere la stessa bozza.
- Super admin. Rileggere la scheda prima di modifica_azienda. Provare un conflitto di versione, un ruolo non autorizzato e una modifica valida. Verificare audit e casella della piattaforma.
- Altri moduli. Provare ordini_acquisto, ddt_ricevuti e gare_in_archivio. Le gare restano limitate al pilota autorizzato. Queste tre operazioni sono di consultazione.

## Ripresa del lavoro e nuove operazioni

- **Proponi**. Interrogare `stato_proposta` sullo stesso collegamento OAuth. Provare due client dello stesso utente. Solo il primo vede la propria proposta. Lo stato approvata indica che si attende l’esecuzione. Verificare che un cambio dei permessi nasconda anche lo stato.
- **Fotovoltaico**. In una nuova chat usare `cerca_progetto_fotovoltaico` per numero, parte del nome o stato. Aprire il link interno per controllare modello e documento. Se il documento manca, usare `documento_fotovoltaico` sulla stessa bozza.
- **Acquisti e DDT**. Da `dettaglio_ordine_acquisto` prendere le versioni dell’ordine e delle righe, verificare i DDT attesi e confermare con l’utente prima di `registra_preavviso_ddt`. Solo consegna a magazzino unico, fino a 100 righe senza ripartizioni. Il preavviso non impegna il residuo. Al ricevimento confermare la consegna nel gestionale. Usare `verifica_righe_ddt` per distinguere ingressi della singola bolla e residuo dell’intero ordine. Resi, servizi e unità incompatibili richiedono verifica.
- **Gare**. Per l’azienda pilota e i ruoli abilitati, usare `fascicolo_gara` per controllare fonte, termine e lotti. Dopo conferma aprire la pratica interna con `apri_pratica_gara`. Rileggere il fascicolo per blocchi, documenti, requisiti e attività. Gli elenchi parziali sono segnalati. Nessun deposito presso l’ente.
- **Social**. Usare `anteprima_post_social` e `richiedi_revisione_post` sulla bozza. La revisione può generare avvisi interni. Rileggere la versione aggiornata. Solo un amministratore autorizzato alle approvazioni, con invii attivi, può usare `programma_post_social` per un testo Facebook in revisione. Confermare testo, varianti, hashtag, primo commento, pagina attiva e data con fuso almeno cinque minuti nel futuro. Il calendario effettua l’invio successivo. Prima della scadenza, per post senza tentativi di pubblicazione, l’amministratore può usare `annulla_programmazione_post`. In staging isolare il calendario dai canali reali.

## Verifiche locali

`node scripts/test-mcp-personale.mjs` usa PGlite isolato. Esegue le migrazioni, le RPC applicative di salvataggio e le prove di isolamento con identità, autorizzazioni e parte dello schema simulati. I test Vitest coprono protocollo, profilo, permessi, anteprime e controlli di approvazione. Non sostituiscono il collaudo con token di provider, RLS completa, dati di staging e servizi esterni.

## Lavoro residuo

La copertura integrale del piano richiede ancora il coordinamento persistente fra moduli, una revisione delle azioni disponibili per ogni ruolo e piano, la compilazione di tutte le sezioni tecniche e finanziarie dei singoli moduli, la produzione di allegati direttamente in chat, le eccezioni sulle consegne ripartite e sui resi, la revisione delle misure e la verifica dei totali, gli avanzamenti e la contabilità, gli altri canali e formati social, le fasi successive del fascicolo gare e le automazioni ricorrenti. La creazione di un articolo e quella della bozza sono operazioni separate. Un articolo salvato resta disponibile anche se la creazione della bozza si interrompe.
