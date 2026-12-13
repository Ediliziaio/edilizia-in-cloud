# WhatsApp, Campo e ufficio · 13 dicembre 2026

Collaudo locale con dati sintetici. Nessun invio al provider e nessuna modifica alle aziende.

## Percorso e correzioni

- WhatsApp usa campo_rapportini. Le aggiunte controllavano l’accesso al cantiere, ma ignoravano il limite di giorni e le modalità sola timbratura e sole ore personali. Ora rileggono whatsapp_contesto_rapportino anche alla conferma. La proposta con destinazione risolta conserva giorno di Roma, commessa, ID del rapporto e versione nel contenuto firmato. Una modifica concorrente richiede una nuova verifica. Il controllo si aggiunge al registro operazioni WhatsApp. Le proposte precedenti senza versione non hanno questa protezione aggiuntiva.
- Le ore aggiuntive dichiarate dopo l’invio restano una nota per l’ufficio. I materiali in testo libero entrano fra i materiali da regolarizzare dopo approvazione. Nessun prelievo implicito senza fonte certa.
- La creazione del rendiconto dal diario poteva lasciare gli elenchi precedenti. Il nuovo refreshRendicontoQueries collega le operazioni dall’ufficio ai lettori di commessa, ore, periodo, marginalità ed elenco aziendale. Il cambio di cache non registra una seconda presenza né un secondo costo. La rilettura di un editor già aperto non sostituisce le righe in corso di modifica.
- La migrazione 20291213203100 estende alla testata dei rendiconti il segnale commessa_campo_sync già usato per i rapportini. Il segnale raggiunge i lettori con sottoscrizione attiva. Non garantisce l’aggiornamento istantaneo di tutte le pagine indipendenti. La scrittura delle righe deve passare per la procedura che aggiorna la testata.

## Evidenze

Cinque prove inizialmente fallite nelle suite mirate. Dopo la correzione 66 prove superate, inclusa la conferma dopo mezzanotte. La suite estesa ha superato 2702 prove in 199 file con due processi. Il simulatore DOM segnala navigazioni tra documenti non implementate. Le verifiche separate su ore, costi e registro hanno superato 155 prove in tre file. Le suite si sovrappongono.

- scripts/operativo-2/segnale-rendiconti.mjs verifica due applicazioni della migrazione, segnali, rollback, cambio di commessa e coda dei materiali. Esegue SQL reale in PGlite su schema minimo con permessi simulati, senza pubblicazione di rete.
- scripts/check-whatsapp-rapportini-local.mjs verifica contesto, isolamento e revoca. Le prove locali operations e sessions verificano 8 e 5 casi SQL. scripts/test-rapportino-correzione-accesso.mjs supera 8 controlli.
- scripts/test-campo-labor-cost-sql.mjs usava la formula storica e un import non risolvibile da Node. Con le funzioni aggiornate, 10 tariffe e 50 prodotti monetari coincidono. Il controllo separato del trigger storico resta una regressione circoscritta.
- Controlli TypeScript mirati su 12 file, lint dei file modificati in src e Deno sui quattro file WhatsApp superati.

## Prima del rilascio

Applicare la migrazione in staging e verificare una conversazione reale con due dispositivi, incluse foto e voce, scadenza, ripetizione del messaggio, permessi, revisione dal gestionale, prelievo e storno con le configurazioni effettive. Verificare anche la consegna Realtime e la build completa. Nessuna prova sulla società Vulcano. Per il rollback ripristinare frontend e funzione precedenti e rimuovere soltanto il trigger commessa_campo_sync_rendiconto da public.rendiconti_giornalieri. Lasciare intatti dati, funzione e canale condiviso.
