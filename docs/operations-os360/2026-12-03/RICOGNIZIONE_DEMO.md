# Demo Azienda 2 — ricognizione ufficiale del 3 dicembre 2026

Consultazione autenticata con l’account disponibile, indicato Admin. Inizialmente era presente la pagina login; al controllo successivo la sessione risultava autenticata nella Demo. Questa evidenza aggiorna il precedente blocco login nei tre audit. Nessun dato personale copiato in questo rapporto.

| Percorso osservato | Riscontro | Limite |
|---|---|---|
| /azienda/attivita | Le mie attività, filtri, 20 righe per pagina, agenda e priorità team | Paginazione visiva non prova query server limitata |
| /azienda/attivita?tab=regia | Lista/kanban/calendario/agenda/statistiche, filtri e viste salvate; 231 attive su 1119 totali al momento della lettura | Lettura Admin, non prova isolamento o permessi negativi |
| /azienda/ordini?tab=programmazione | Giornata/settimana/periodo/tutti/riepilogo; domani 4 dicembre, 16 interventi, persone/mezzi/squadre; piano già pubblicato visibile | Non premuto pubblica/assegna/riempi buchi; nessuna modifica piano |
| Programmazione → Altre viste → Mappa dei cantieri | Pin e giri, alcune posizioni mancanti dichiarate, stime distinte dalle strade; attribuzione Leaflet/OpenFreeMap | Nessuna raccolta GPS nuova o richiesta di tracking; normale caricamento mappa può usare servizi/telemetria già previsti dall’app |
| Una commessa Demo esistente | Cinque macroaree, avanzamento/date, prossima attività, documenti; Cantiere con lavorazioni/attività/ore/rapportini/sicurezza | Nessun incasso, firma, upload, approvazione o modifica |
| Cantiere → Rapportini | URL vista_cantiere=diario; rapportini/rendiconti, foto e aggiornamenti WhatsApp esistenti | Zero rapportini per la commessa scelta non prova assenza del modulo |
| Articoli e Materiali | Articoli/misure, RDO, ODA, DDT e magazzino/seriali già integrati | Nessun ordine, ricezione o movimento creato |
| /azienda/automazioni | Due flussi in bozza, nessuna iscrizione/esecuzione dichiarata dal riepilogo delle 24h | Nessun flusso aperto nell’editor o attivato; non prova sei modalità tenant |
| /azienda/whatsapp-locale | Pagina distinta da API Meta; conversazioni storiche presenti; stato intestazione Da collegare | Non aperte chat, non inviati messaggi, non collegata sessione |
| /azienda/whatsapp-locale?tab=invii | Stato finale: «Impossibile leggere gli invii in coda. Riprova.» | Anomalia osservata; causa API/configurazione/ACL non diagnosticata. B30 richiede riproduzione locale, nessuna nuova automazione Locale |

Ulteriore avviso nella commessa: «Il piano rate è da verificare: gli importi non coincidono con le fatture collegate oppure non è stato possibile verificarli.» Non chiamarlo bug contabile senza distinguere incoerenza dei dati Demo da errore di lettura. Nessuna rata/fattura modificata.

Questa è ricognizione dei percorsi, non collaudo end-to-end o prova di performance. Nessun invio/creazione/modifica business richiesto dall’agente; rimangono possibili gli ordinari log tecnici e caricamenti dell’app. L’utente ha successivamente confermato **Meta / WhatsApp Business API** per bot e nuove automazioni OS: la pagina Locale è solo una fonte osservata, esclusa dal nuovo pilot.
