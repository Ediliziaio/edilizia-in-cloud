# Scorte, acquisti e consumi del 13 dicembre 2026

Verifica su localhost con l’account amministrativo di Demo Azienda 2 S.r.l. Solo consultazione del portale ufficiale durante questa sessione. Nessuna migrazione o rettifica storica. Nessun ordine inviato.

## Anomalie

Su 1.123 righe il portale mostra 144 da ordinare, comprese 14 in ritardo e 130 senza data. Le 979 verifiche possono essere filtrate per stato del materiale e motivo prevalente. Le unità discordanti hanno precedenza nel conteggio. Le righe di commesse con stato consegnato o installato vengono dopo quelle in corso. Lo stato di una riga non implica la chiusura dell’intera commessa.

| Stato della riga | Unità diverse | Dati tecnici | Manodopera | Ordine | Bozza | Totale |
|---|---:|---:|---:|---:|---:|---:|
| In corso | 31 | 32 | 10 | 28 | 2 | 103 |
| Consegnata o installata | 876 | 0 | 0 | 0 | 0 | 876 |

Controllo aggregato tramite filtri del portale. Non è stato esaminato singolarmente ogni documento sorgente. Nessuna equivalenza di unità introdotta per far sparire le segnalazioni. Con larghezza di 390 pixel, il filtro per bozze in corso mostra due articoli di ORD-2026-032 e nessuno scorrimento orizzontale della pagina.

## Correzioni e limiti

- Nella commessa, una riga in bozza o ordinata con residuo aperto non viene più contata come coperta. I dati da controllare restano fuori dalle bozze automatiche.
- In Simula ripartizione sono selezionabili più scorte compatibili. Il piano preserva ogni soglia minima e mostra le fonti per commessa. Simulati 100 richiesti, 20 già ordinati, 40 e 30 prelevabili, 10 scoperti. La scelta delle scorte rimane esplicita, senza trasferire merce. Le eccedenze di altri cantieri non vengono rese automaticamente disponibili.
- Lista acquisti e riordino leggono la stessa anteprima. Con il protocollo aggiornato i quantitativi in bozza o in ordine coprono il deficit. Sul protocollo precedente restano i limiti dell’avviso sotto scorta. In demo il controtelaio ha 8 barre disponibili, minimo 10, altre 2 impegnate nell’acquisto. Il pulsante di nuovo riordino è disabilitato. La bozza non aumenta le giacenze.
- Le righe derivate rimandano alla fonte o al riordino. In precedenza Modifica apriva l'inserimento manuale e poteva duplicare l’acquisto. Le proposte omonime mostrano codice e deposito. La lista delle commesse supera il limite di 500 righe, esclude il cestino e distingue caricamento, assenza ed errore.
- Il riepilogo Da pagare riguarda la lista manuale, con arrotondamento del lordo e dell’acconto secondo il trigger esistente. Sommare gli importi degli ordini ai consumi o alle stime falserebbe il totale. Il riepilogo non certifica i saldi contabili.
- La scheda articolo distingue errori da quantità nulle, legge pagine successive ed esclude ripartizioni tra fasi dai prelievi. Simulati 501 scarichi di cui uno di ripartizione, un reso di 8 e un carico ordinario. Risultato 492. Le letture dei prezzi e le azioni economiche sono limitate nell’interfaccia. Il collaudo con ruoli simulati non dimostra l’isolamento del database.
- Consumi e autonomia si apre sugli articoli fungibili con unità e permessi di lettura di commesse e giornale lavori. Conteggia soltanto lo stesso ID di scorta dichiarato da magazzino nei rapportini approvati e attivi. La media usa i 30 giorni completi precedenti. Per evitare stime su un unico episodio sono necessari almeno tre giorni di consumo, uno negli ultimi sette e uno precedente, quantità e unità coerenti e disponibilità nota. La stima esprime giorni interi e non considera gli arrivi. Prova simulata con 24 pezzi e 6 al giorno, autonomia 4 giorni. Dopo la correzione del filtro JSONB la demo mostra zero consumi per il controtelaio e sospende la stima.

## Collaudo e rilascio

Durante lo sviluppo, 2.879 test superati e 2 saltati in 229 file. Le due prove HTTP in magazzinoTransazionale.test.ts richiedono un account di test configurato per scritture concorrenti e quantità non valide. La sessione amministrativa del browser non è stata trasferita nei test. Il simulatore DOM segnala navigazioni non implementate. Le prove successive mirate si sovrappongono a queste e non si sommano.

Controllo TypeScript mirato su 27 file, ESLint senza segnalazioni sui file di logica, interfaccia e test modificati. La matrice dei 100 scenari resta a 44 superati e 56 parziali. Nessun incremento per un semplice controllo di interfaccia. In attesa delle prove di integrazione e dell’allineamento a main. Per annullare queste modifiche si può ripristinare il codice del commit precedente senza intervenire sui dati. Nessuna procedura automatica di bonifica introdotta.

Ultima prova mirata dopo le modifiche, 300 test su 300 in 36 file. Build locale di produzione con Rolldown riuscita, inclusa generazione PWA. Restano gli avvisi del bundler sulle dimensioni dei pacchetti e sulle importazioni miste.
