# Assistenza WhatsApp · guida di rilascio

## Perimetro

Il gestore risponde ai numeri Meta con scopo Assistenza. Il pannello è in **WhatsApp → Assistenza clienti**. Su telefono appare anche nella pagina principale di WhatsApp. Le impostazioni per linea sono in **Numeri → dettaglio**. La modalità Spento disattiva l’assistente, mentre il webhook conserva gli ingressi e gestisce STOP. L’ufficio continua a rispondere dal CRM.

Lead, campagne, automazioni, promemoria e OpenWA hanno percorsi propri. Il controllo STOP di questa versione si applica agli invii tramite la funzione comune `whatsapp-send` per tutta l’azienda e per il destinatario interessato, anche quando si usa un altro numero. Non presume di coprire integrazioni dirette che saltano tale funzione. Inventariare queste integrazioni nel pilota e verificare che una sola automazione risponda allo stesso evento.

## Prima della distribuzione

1. Integrare sul ramo di rilascio, eseguire le prove in staging con configurazione pubblica dell’ambiente e controllare il piano delle migrazioni. Non distribuire le demo HTML né la build locale con endpoint fittizio.
2. Identificare tutte le linee già abilitate, le automazioni collegate e chi risponde. Un valore storico bot_enabled=true senza care_mode mantiene le risposte controllate. Mettere su Spento le linee non incluse nel pilota prima di cambiare il server.
3. Applicare nell’ordine le migrazioni che mancano tra 20291213233000_whatsapp_assistenza_prudente, 20291213234000_whatsapp_presidio e 20291213235000_whatsapp_postazione. Le funzioni del centralino e del calendario già presenti nel progetto devono essere disponibili. Aggiornare la cache dello schema API. La vecchia RPC della coda amministrativa non è più accessibile dopo la terza migrazione.
4. Verificare che il job wa-care-recovery sia schedulato ogni minuto. Senza pg_cron la migrazione si installa, ma un gestore autorizzato deve programmare la chiamata a public.wa_care_recover() con ruolo di servizio. Prima del pilota verificare una registrazione di prova e controllare che il trigger veda il ruolo service_role.
5. Distribuire insieme whatsapp-send, assistenza-ai-processor e whatsapp-webhook, incluse le dipendenze condivise, quindi il frontend. Non pubblicare whatsapp-send prima del database. Se la verifica consenso non è disponibile, l’invio viene bloccato. Durante il passaggio dal vecchio schema, solo se mancano sia la funzione sia la tabella dei blocchi, le aziende senza alcuna linea di assistenza mantengono gli invii ordinari dopo il controllo delle revoche CRM. Gli invii automatici dell’assistenza restano esclusi da questa compatibilità. Verificare in staging anche un invio ordinario consentito su una linea non di assistenza.
6. Sul numero scelto salvare **Solo bozze**. Verificare che il vecchio flag di invio sia spento e provare da un contatto interno. Non passare alle risposte controllate finché non sono verificati isolamento, blocchi, consegna, copertura e soglie del pilota.

## Gestione dei casi

- Un ticket per contatto e numero finché resta aperto. Il pannello mostra la categoria prioritaria, il turno più recente, l’assegnazione e l’esito di invio. Una correzione è annotata per il turno corrente. Un successivo messaggio richiede una nuova valutazione.
- Gli amministratori assegnano o riassegnano. Gli addetti con ruolo company_staff e permessi WhatsApp e contatti vedono nella coda soltanto i casi assegnati a loro. La scheda CRM resta soggetta ai permessi esistenti. Dopo aver rimesso in coda una richiesta, un addetto non la vede più. Una riga in fase di invio può bloccare le modifiche per il primo minuto.
- La ricerca interessa nome cliente, operatore, motivo, categoria e identificativo. Si vedono 25 risultati per pagina. Le scadenze di 30 minuti e 24 ore sono obiettivi interni calcolati dalla creazione del ticket, inclusi festivi e fuori orario. Non sono impegni verso il cliente.
- La cronologia mostra i testi automatici preparati e gli esiti disponibili. Accettato non equivale a consegnato. In caso di esito incerto controllare la conversazione e Meta prima di rispondere. Il pannello mostra i casi aperti, gli eventi persistono dopo la chiusura. La frase di una bozza deriva dal catalogo in uso, il testo effettivo inviato dall’operatore resta nel CRM.
- Commessa e telefonata possono essere associate solo a un profilo cliente collegato dal CRM, con verifica manuale, titolarità aziendale e compatibilità della pratica. Il collegamento è un riferimento nella cronologia. Non cambia né fonde i record originari.
- L’agenda usa gli orari disponibili del calendario selezionato e li ricontrolla alla registrazione. La preferenza non riserva lo spazio e non invia conferme. Per prenotare, spostare o annullare, operare dal calendario e controllare di nuovo l’orario.
- Una frase aziendale ha sede, lingua, scadenza, autore, revisore e identificativo di versione. Richiede un amministratore diverso dall’autore per l’approvazione. Le frasi restano suggerimenti manuali. Ritirare la vecchia versione dopo la sostituzione. Riesaminare il catalogo ogni mese.
- Il modello riceve soltanto il messaggio ambiguo abbreviato, con mascheramento parziale. Può ancora contenere informazioni personali. Non inviare dati reali al simulatore. Audio, foto, video e documenti restano per verifica umana. Questa versione non li trascrive né li analizza.

## Interruzioni, consenso e ripristino

Lo STOP riconosciuto è bloccato per azienda e numero destinatario indipendentemente dal salvataggio delle preferenze CRM. Una nuova chat non lo revoca. Non cancellare il blocco come rimedio a un mancato invio. Questa versione non include un flusso di nuovo consenso. In caso di esplicita richiesta di riattivazione, mantenere il blocco fino a verifica e registrazione da parte di un incaricato autorizzato.

Il registro di recupero prende in carico ingressi senza turno dopo due minuti. Ogni esecuzione elabora al massimo 100 righe, riprova gli errori con un’attesa crescente fino a un’ora e non ripete invii o automazioni. Se manca il collegamento al contatto tenta una sola corrispondenza telefonica univoca. In caso di ambiguità resta in verifica. Le prime dieci anomalie sono mostrate agli amministratori. Se il salvataggio del messaggio fallisce ed è presente un ID Meta, il webhook richiede un nuovo tentativo al fornitore.

Per fermare il pilota, salvare Spento, verificare dal secondo dispositivo e sospendere separatamente eventuali automazioni parallele. Non rimuovere i blocchi e non cancellare i ticket. Per un rollback usare una versione compatibile con il controllo del consenso. Ripristinare il vecchio mittente senza quel controllo toglierebbe la protezione indipendente. Verificare i messaggi in transito e ripartire in Solo bozze dopo la correzione.
