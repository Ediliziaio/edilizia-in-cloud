# Pagamenti concordati e fatture nello Scadenzario

## Richiesta e comportamento

Il computo consente rate percentuali, importi concordati in euro e condizioni libere, senza acconto alla firma obbligatorio. Il momento «Come concordato» conserva il testo dell'accordo anche nel PDF e nella descrizione della rata di commessa. Le condizioni sono sempre visibili; si può scegliere di non predisporre rate. Gli importi fissi non vengono corretti automaticamente per raggiungere il totale: le incoerenze sono segnalate.

Lo Scadenzario apre il riepilogo operativo delle ricevute e il dettaglio delle emesse, mantenendo l'elenco sottostante. La descrizione è accessibile da tastiera; pagamento e selezione restano azioni distinte. Le ricevute mantengono il proprio editor delle scadenze. Per emesse native/importate già emesse, le date operative concordate sono separate dal documento fiscale originale. L'RPC verifica azienda, autorizzazioni, stato e data precedente, evitando sovrascritture concorrenti. La data operativa è riportata anche sulla scadenza usata da promemoria, digest e previsioni; una sincronizzazione successiva della fattura non annulla l'accordo. I promemoria già inviati vengono ricalcolati per la nuova data, senza modificare importi o incassi.

## Cause risolte

- Il calcolo delle rate ricostruiva crediti documentali dell'intera azienda, anche quando servivano solo le commesse a misura. Ora limita l'ambito prima della proiezione.
- Sulle connessioni riutilizzate il piano generico della proiezione poteva superare il timeout. Il piano personalizzato conosce azienda e commesse; i controlli di visibilità rimangono invariati.
- La riga desktop mostrava il cursore interattivo senza gestire il clic; la vista mobile aveva invece il comando.
- Le fatture storiche senza provider esterno non devono invocare la riconciliazione riservata alle importazioni da un gestionale esterno. Conservano il collegamento alla commessa esistente.

## Verifiche locali e backend

- Demo Azienda 2, browser locale collegato al backend: elenco e riepiloghi caricati, cambio dicembre/gennaio e ritorno; apertura ricevuta, emessa importata/storica e nativa. Nessuna emissione, registrazione pagamento o modifica di un accordo cliente durante il collaudo.
- Query autenticata delle fonti Demo 2: 1.823 righe; riprodotto il timeout sulle connessioni PostgREST prima della correzione del piano.
- Test PostgreSQL isolati: ambito dei crediti, importi ordinari e a misura, saldi incassati/residui; migrazioni ripetibili; date concordate senza alterare la data originale, conflitti, altra azienda, sola lettura, rata pagata e anonimo.
- Test Economia: IVA 0/4/10/22%, rate fisse e miste, importi incoerenti, nessun acconto, condizioni libere, serializzazione della bozza, testo del PDF e interazioni sui campi.
- Regressioni su popup, riepilogo ricevute, fonti Scadenzario, colonne, traduzioni e flussi precedenti. Ultimi gruppi mirati: 28 e 38 test superati; ulteriori gruppi precedenti superati. I conteggi si sovrappongono.
- TypeScript: zero diagnostiche nei 14 file selezionati. ESLint dei file modificati e controllo whitespace superati.
- Aggiunte le nuove regressioni alla CI obbligatoria di main, prima della pubblicazione frontend.

## Migrazioni

`20290810005000`, `20290810006000`, `20290810007000`, `20290810101000`: applicate e registrate con i rispettivi identificativi canonici. Non cambiano importi contabili o documenti fiscali esistenti. Le date concordate si applicano solo a seguito di un salvataggio autorizzato dell'utente. Il test PostgreSQL verifica anche la data letta direttamente dai promemoria, la conservazione della data fiscale, gli importi e la resistenza alle risincronizzazioni.

La verifica di rilascio deve riportare separatamente il commit e l'esito della CI: le prove locali non dimostrano da sole l'avvenuta pubblicazione online.
