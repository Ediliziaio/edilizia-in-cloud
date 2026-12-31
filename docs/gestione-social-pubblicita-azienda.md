# Gestione social e pubblicità per azienda

Analisi sul commit `d93b52725` di Edilizia in Cloud. Le verifiche riguardano il codice e i test locali. Nessun accesso ai conti reali, nessuna pubblicazione e nessuna modifica dei budget.

## Percorsi e interventi

| Percorso | Rischio osservato | Intervento |
| --- | --- | --- |
| Social → Crea post | In assenza delle tabelle, il browser poteva confermare una programmazione o una richiesta di approvazione invisibile al server. | Il salvataggio locale accetta solo bozze. Un avviso indica dove sono conservate. Se manca spazio il contenuto resta nell’editor. |
| Social → Calendario | Il tempo di caricamento di un allegato poteva far scattare l’invio immediato entro l’ultimo minuto. | L’invio immediato dall’editor richiede la scelta esplicita di «Pubblica ora». Le programmazioni passano allo scheduler. |
| Social → Importa da CSV | Righe errate, oltre il limite di 30 o rifiutate durante il salvataggio potevano essere conteggiate come importate. | Controllo di data, piattaforme, pagina univoca, limiti e immagini. Nuova verifica prima del salvataggio. Il riepilogo indica i numeri delle righe escluse. |
| Pubblicità → Modifica | Se la campagna era in caricamento o assente si poteva inizializzare una nuova bozza. | Attesa, errore con nuovo tentativo o campagna assente. I moduli si reinizializzano al cambio di azienda o bozza. |
| Pubblicità → Impostazioni | La pagina interrogava `integrations` e `google_ads_accounts`, scegliendo anche il primo conto disponibile. | Lettura di stato e codice cliente da `google_ads_connections`, come nel flusso OAuth. Gestione separata degli errori Google e della selezione incompleta. |

## Spesa e costo per contatto

La pagina Pubblicità usa l’azione di sola lettura `spesa` di `google-ads-sync-campaigns`. La funzione verifica l’accesso all’azienda e usa il cliente salvato in `google_ads_connections`. Non accetta il conto pubblicitario dal browser. Legge il catalogo e i costi per campagna e giorno, comprese le campagne in pausa o rimosse con spesa storica. Google omette i giorni con tutte le metriche a zero nei [report segmentati](https://developers.google.com/google-ads/api/docs/reporting/zero-metrics). Solo il catalogo letto con successo permette di riconoscere una campagna senza costi.

- Il riepilogo Google comprende anche le campagne del conto assenti dall’editor. Le righe di spesa di Google sostituiscono le importazioni manuali di Google per evitare doppioni. Se non è collegato un conto si conservano le letture storiche locali.
- Il costo aziendale è la somma delle spese Meta e Google del periodo divisa per il numero di contatti CRM distinti attribuiti. Le conversioni dichiarate da Google non entrano nel denominatore. Si arrotonda al centesimo solo alla fine.
- Se manca il codice campagna Google, la fonte Google Ads con un clic GCLID, GBRAID o WBRAID identifica un contatto aziendale Google. In caso di segnali Meta concorrenti il contatto resta nel totale Google una sola volta, senza assegnazione a campagne. Il calcolo presuppone che il conto selezionato copra tutta la pubblicità Google dell’azienda nel periodo. In assenza di copertura il costo aziendale resta indisponibile.
- Gli identificativi di campagna hanno precedenza sui nomi. I nomi ambigui e i riferimenti in conflitto non attribuiscono contatti alle singole campagne. Le bozze non ricevono contatti. Zero contatti o spesa incompleta producono un trattino al posto del costo.
- Se Google non risponde, i dati Meta disponibili restano consultabili. Il totale aziendale e il costo restano sospesi. Un conto in altra valuta non si somma agli euro e non si converte con un cambio stimato.
- Dal computer il collegamento al report mantiene il periodo. Il dettaglio Google ha una cache di 15 minuti e il riepilogo di 5 minuti. I giorni Google seguono il conto, i contatti CRM il fuso locale del browser. Verificare il fuso prima del confronto a cavallo della mezzanotte.
- I dati del report sono separati per azienda, cliente e intervallo. La lettura dei contatti CRM è paginata e non si interrompe più a 20.000 righe.

## Importazione CSV

Lo stesso post per azienda, destinazioni, data e ora, testo, hashtag e immagine riceve un identificativo stabile. La chiave primaria di `social_posts` impedisce un secondo inserimento anche se si perde la prima risposta. Nessuna sovrascrittura dei post esistenti. Dopo un errore controllare il calendario e recuperare le righe escluse. Questa protezione vale per le nuove importazioni, non riconosce le vecchie righe con identificativi casuali. Le bozze locali restano sul browser originale e non sono trasferite automaticamente quando il servizio torna disponibile.

## Rilascio e verifiche residue

Pubblicare prima la funzione `google-ads-sync-campaigns` con il modulo condiviso `googleAdsSpesa.ts`, poi il frontend. La versione precedente non riconosce l’azione `spesa` e potrebbe eseguire la sincronizzazione ordinaria. Non sono previste nuove tabelle o migrazioni. Verificare in ambiente di prova con un conto EUR, una seconda azienda priva di accesso e una connessione scaduta. Riconciliare la spesa con Google a parità di date, fuso, stato e valuta. La lettura non attiva né modifica campagne pubblicitarie. Il selettore del canale ricorda che le campagne Google si avviano e si fermano da Google Ads.

## Prova di riconciliazione proposta

In un ambiente di prova, creare due campagne Google con lo stesso nome e identificativi diversi. Assegnare alla prima 10 € lunedì e 15 € martedì, alla seconda 5 € martedì. Lasciare un contatto attribuito alla prima e due alla seconda. Se il periodo comprende entrambi i giorni, il risultato atteso è 30 € di spesa complessiva e 10 € per contatto. Il costo per contatto delle due campagne è rispettivamente 25 € e 2,50 €. Ripetere la sincronizzazione e controllare che le cifre restino identiche. Ripetere con la seconda azienda priva di campagne e verificare che nessuna delle tre righe sia visibile.

Per questa prova serve una riga per campagna e giorno. La serie giornaliera del conto e i valori per campagna dell’intero periodo non consentono di ricostruire da soli quella ripartizione. La [documentazione Google sulla segmentazione](https://developers.google.com/google-ads/api/docs/reporting/segmentation) descrive come richiedere la dimensione temporale nella query. Conservare il costo in unità native fino all’aggregazione e mostrare la valuta del conto.

## Riferimenti tecnici consultati

- [Mixpost](https://github.com/inovector/mixpost) e [Postiz](https://github.com/gitroomhq/postiz-app) sono riferimenti per confrontare pianificazione e pubblicazione multicanale. Per Edilizia in Cloud è utile confrontare soprattutto i passaggi tra bozza, calendario e destinazioni.
- [SDK ufficiale Meta per Node.js](https://github.com/meta/facebook-nodejs-business-sdk) come confronto per la struttura degli oggetti pubblicitari e le chiamate alla Marketing API.
- [Esempio ufficiale Google Ads per le campagne](https://github.com/googleads/google-ads-python/blob/main/examples/basic_operations/get_campaigns.py) come riferimento per verificare identificativi e nomi delle campagne sul conto selezionato.
- [React, conservazione e ripristino dello stato](https://react.dev/learn/preserving-and-resetting-state) per la separazione degli editor tramite chiavi.

Nessun codice esterno incorporato e nessuna nuova dipendenza.
