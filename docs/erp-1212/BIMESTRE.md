# Rendiconto e magazzino · collaudo del 13 dicembre 2026

## Come si usa

Nel rendiconto giornaliero aprire una riga manuale di materiale e scegliere **Scarica dal magazzino**. Cercare l'articolo e verificare deposito, unità e disponibilità. La ricerca legge al massimo 15 risultati per volta e non richiede prezzi di acquisto. È sempre possibile registrare la riga senza scegliere un deposito. Le righe da rapportino restano collegate alla loro origine.

La bozza non prenota. La conferma imputa alla commessa il consumo e scarica la quantità disponibile dal deposito scelto. Correggendo un confermato si registra la differenza. Tornando in bozza o rimuovendo il collegamento e salvando un confermato si restituisce la quantità netta. L'operatore deve poter modificare commessa e magazzino e avere accesso al deposito. Esclusi gli articoli con matricola. Le unità devono essere compatibili.

## Dati e metodo

La prova locale usa una ricostruzione parziale di Demo Azienda 2 da archivio del 18 novembre, in PostgreSQL 17 senza rete. Prima del lotto risultano 173 tabelle, 227 funzioni, 113 trigger e 121 regole di accesso nella ricostruzione iniziale. Il laboratorio aggiunge i prerequisiti storici necessari. La prova copre il salvataggio pubblico storico. Nel database condiviso la procedura pubblica delega a una funzione privata. La migrazione controlla le versioni note prima di modificarle. La verifica del percorso privato su un clone aggiornato resta aperta.

Il [profilo](../../scripts/magazzino-integrato/profilo_bimestre.json) usa conteggi e distanze in giorni dal 1 ottobre 2026 fino al 30 novembre inclusi. Vulcano è un'azienda distinta. Nessuna copia di nominativi, identificativi di documenti, XML o prezzi reali. I sei ordini, le quantità, gli articoli e i prezzi sono sintetici. Le 195 fatture prive di abbinamento nel periodo sono modellate come servizi per verificare l'assenza di movimenti impliciti. Questa è una scelta di prova. I nove DDT senza fattura nel bimestre possono avere riferimenti fuori periodo.

Il [simulatore](../../scripts/magazzino-integrato/bimestre.py) prepara le righe nel database, ripete le conferme, la generazione dei rendiconti e la valorizzazione. I collegamenti fattura-DDT sono predisposti manualmente. Il test esegue per ogni cantiere prima le consegne, poi i rapportini e infine le fatture, con date documento distribuite nel bimestre. Non misura l'importazione automatica, il riconoscimento OCR, il caricamento duplicato dei file o il funzionamento del portale condiviso.

| Cantiere | Consegnati (m) | Consumati (m) | Residui (m) |
|---|---:|---:|---:|
| 1 | 458 | 424 | 34 |
| 2 | 286 | 248 | 38 |
| 3 | 352 | 306 | 46 |
| 4 | 352 | 310 | 42 |
| 5 | 203 | 173 | 30 |
| 6 | 292 | 256 | 36 |
| Totale | 1.943 | 1.717 | 226 |

Il primo ciclo ha verificato 178 consegne, 278 XML, 169 collegamenti a 83 fatture, 169 valorizzazioni per 16.522 euro simulati e 113 rapportini con altrettante righe materiali. Nessun movimento nel deposito centrale per le consegne dirette.

## Riproduzione

Dalla radice del progetto, con la cache privata del laboratorio e Docker disponibili, eseguire `python3 -Bu scripts/magazzino-integrato/laboratorio_docker.py --bimestre`. Il contenitore e i dati vengono rimossi a fine prova. Il [test del consumo diretto](../../scripts/magazzino-integrato/prova_rendiconto.py) usa una commessa separata. Il [lotto SQL](../../supabase/migrations/20291213153000_rendiconto_prelievi.sql) estende le righe e i movimenti esistenti. Nessuna nuova tabella di costi. Prima del rilascio verificare sul clone completo gli accessi per ruolo, le query del client, i periodi chiusi, il ripristino e l'integrazione con i totali della commessa.

## Risultati dell'ultima esecuzione

Il secondo bimestre con tutte e 13 le migrazioni ha riprodotto i totali della tabella. Verificati anche la seconda applicazione, l'annullamento della transazione e il ripristino del backup su database vuoto con 14 impronte invariate.

Sul materiale da 100 m a 10 euro al metro, due conferme da 20 m hanno lasciato 80 m. La rettifica a 15 m ha riportato la disponibilità a 85 m. Costo interno 150 euro, prezzo al cliente invariato a 25 euro al metro. Dei 20 m scaricati, 5 risultano restituiti e 15 usati. Ulteriore reso consentito pari a zero. Il primo confronto sul reso confrontava stringhe con precisioni diverse. La prova finale legge i quattro valori numerici. Due sessioni con la stessa versione hanno ottenuto un successo e un conflitto. Quantità insufficiente, unità errata e seconda origine da rapportino respinte. Riapertura e annullamento hanno lasciato 100 m.

Vitest ha eseguito 110 file mirati, con 1.512 test superati e due HTTP esclusi per credenziali assenti. Dopo aver introdotto una breve attesa nella ricerca sono stati ripetuti i 18 test dell'editor. ESLint e controllo TypeScript mirato sui quattro file modificati in src senza errori. Il controllo globale resta aperto. Il nuovo commit sui preventivi di main è arrivato durante le prove e richiede un ulteriore allineamento prima del rilascio.

Build locale Rolldown riuscita con 11.834 moduli in 3 minuti e 5 secondi. [Evidenze](evidenze-bimestre.txt).
