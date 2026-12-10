# POS: allineamento e criteri del rilascio

Rilascio autorizzato il 2 dicembre 2026. La versione integra le fasi locali del POS, la semplificazione desktop senza barre duplicate, l’autosalvataggio protetto, le fonti integrali e gli accorpamenti espliciti, l’esportazione PDF/DOCX e l’uso dei modelli aziendali. L’applicazione continua a richiedere i controlli tecnici e le conferme previste; i file demo esportati sono bozze con dati mancanti.

## Allineamento

Main di riferimento: `90a09b6b2b32854c21da0ff0c59f26f4b492bfac`. Conservate tutte le modifiche già pubblicate, compresi i nove file Ri.Ba. aggiunti durante il collaudo. Gli otto conflitti delle traduzioni sono stati risolti conservando entrambe le serie: nessuna chiave duplicata o errore di sintassi rilevato dal parser TypeScript.

Sedici migrazioni già applicate in produzione sono state ricostruite byte per byte dal registro delle rispettive versioni. Non vanno rieseguite. I file locali divergenti delle altre sessioni sono stati lasciati intatti. Una variante non pubblicata contiene tre alias SQL aggiuntivi: nel rilascio si conserva la cronologia realmente eseguita, senza applicare tale variante.

Le sole nuove migrazioni autorizzate sono `20290802100000_pos_modelli_documento.sql` e `20290802110000_pos_fonti_integrali_guardia.sql`. La prima estende i modelli esistenti con un tipo aggiuntivo e una colonna nullable senza default o backfill. La seconda aggiunge una protezione del formato JSON ai documenti e ai modelli: un client precedente non può eliminare involontariamente le nuove fonti. Il client attuale mantiene un marcatore anche dopo rimozioni deliberate; riuso ed emissione verificano le capacità prima di trasformare o caricare contenuti. Le funzioni SQL operano come invocante; l’helper legge solo il JSON ricevuto. RLS e autorizzazioni sui record restano invariate.

## Verifiche prima della pubblicazione

| Area | Risultato |
|---|---|
| POS sul candidato integrato | 850/850 test, 86 file |
| Gate della route di anteprima | 3/3 test aggiuntivi |
| Funzioni server POS | 119/119 test distinti: 117 nella suite iniziale e 2 prove di carico ripetute con i necessari permessi sui file temporanei/processi locali |
| TypeScript del percorso integrato | Superato |
| Lint frontend del perimetro | Zero errori; otto avvisi Fast Refresh non bloccanti |
| Verifica dei dizionari integrati | Otto lingue, zero duplicati e zero errori di sintassi |
| Revisione indipendente | Nessun difetto bloccante o grave concreto individuato |
| Demo reale | Navigazione, guida, menu ed esportazioni provati con le scritture aziendali bloccate |

Il controllo completo delle migrazioni e la build completa di produzione sono demandati ai gate della CI prima del deploy. Docker non è presente nella macchina locale; la CI esegue il replay in un Postgres isolato, con rete e cron disabilitati. Non si dichiara tale replay eseguito localmente. Il rilascio frontend dipende dall’esito positivo di tutti i controlli, dal backend e dall’artefatto generato nello stesso run/commit.

## Tempi misurati sul candidato

Bozza Demo Azienda 2 di 9 pagine, senza nuove registrazioni: apertura PDF e completamento del disegno in 1,953 / 1,372 / 1,391 secondi, mediana 1,391 secondi. Download Word: 0,124 / 0,045 / 0,036 secondi; la prima apertura include il caricamento dei moduli nella pagina e le successive li riusano. Sono tre campioni su questa macchina, non una garanzia per tutti i documenti o dispositivi.

La prova isolata di carico ha completato un documento sintetico di 401 pagine e il relativo pacchetto. I 991 ms riportati dal test rappresentano il lavoro del percorso server a freddo con archivio simulato, **non** il tempo totale di costruzione di quel PDF: il test complessivo ha richiesto circa 26 secondi.

Il tempo di una persona per produrre e controllare il POS non è misurato da questi test. Dipende da anagrafiche, PSC, nomine, lavorazioni, documenti della formazione e valutazioni tecniche disponibili. Eventuali stime operative devono essere presentate separatamente dalla durata di generazione del file.

## Verifiche dopo il rilascio e ripristino

Confrontare schema e cronologia, rileggere il layout del servizio POS, verificare commit remoto, CI e disponibilità del frontend distribuito. Rileggere i documenti demo e le impronte delle tabelle POS/modelli prima e dopo, senza creare o approvare record di prova in produzione. Ripetere le misure sulla versione distribuita e registrare i risultati nel rapporto finale del collaudo.

Ripristino per correzione in avanti o build precedente compatibile: mantenere colonna nullable, tipo aggiuntivo e guardia sui formati già utilizzati. Non eliminare mappature, documenti, fonti o storia delle migrazioni. Non tornare a un client che rimuove il marcatore dalle fonti già aggiornate. Le nuove funzioni vanno distribuite prima del frontend; le migrazioni di struttura devono essere già disponibili prima di attivare i comandi che le utilizzano.

## Correzioni emerse dal collaudo CI completo

Il primo run di rilascio ha completato la build frontend, ma ha fermato la distribuzione prima del deploy. Il controllo lingua ha individuato l’etichetta `PDF approvato` priva di traduzione: aggiunta nelle otto lingue, con 56 test lingua superati.

Il controllo globale dei conflitti ha individuato l’uso di SQLSTATE40001 nella nuova guardia: il gateway può ritentare quel codice. Poiché la migrazione era già applicata, il suo file resta immutato e protetto dall’impronta esatta. La migrazione successiva `20290802121337_pos_fonti_integrali_guardia_no_retry.sql` sostituisce soltanto i due conflitti applicativi con PT409, mantenendo la stessa funzione, gli stessi trigger, ACL, autorizzazioni e dati. I test applicano prima la versione storica e poi la correzione, verificano il passaggio da40001 aPT409 e l’idempotenza:19 test mirati superati. Non si maschera un errore aggiornando la cronologia già eseguita.

Il replay offline ha eseguito le migrazioni, poi il controllo dei riferimenti ha scambiato il testo di un HINT `private.commercial_rls_rpc_*` per una funzione mancante. Il filtro del collaudo viene corretto esclusivamente per quel riferimento wildcard dentro un HINT letterale; i riferimenti e le chiamate effettive a funzioni mancanti restano errori, coperti da prove negative. Le sedici migrazioni recuperate restano identiche alla produzione.

Durante il collaudo sono stati recuperati altri due archivi già online: `20290801170600_commenti_importi_commessa_allineati.sql` (soli commenti) e `20290802120000_risorsa_commerciale_veloce_e_tollerante.sql`. Anche questi sono copie esatte del registro, senza riesecuzione in produzione. La seconda versione coincideva con il nome inizialmente riservato al forward POS: il dry run e l’asserzione sull’elenco pendente hanno fermato l’applicazione. È stato rinominato esclusivamente il forward POS non ancora eseguito, in `20290802121337_pos_fonti_integrali_guardia_no_retry.sql`; il corpo SQL e le migrazioni già applicate sono rimasti intatti. Il retest finale dei controlli di conflitto, database e riferimenti ha superato35 test. L’allineamento complessivo conserva18 archivi esistenti in produzione.
