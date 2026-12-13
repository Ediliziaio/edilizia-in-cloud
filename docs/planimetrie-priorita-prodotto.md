# Dal rilievo alla consegna · 13 dicembre 2026

## Il risultato da misurare

Una persona che non ha mai usato l’editor deve riuscire a trasformare un rilievo in una proposta comprensibile e quotabile. Dopo l’approvazione, l’impresa deve poter spiegare l’origine di ogni quantità, recuperare le scelte del cliente e verificare quanto è costato eseguirle. Non è stata condotta una classifica di mercato.

## Confronto funzionale

| Riferimento pubblico | Cosa verificare in Edilizia in Cloud |
| --- | --- |
| [Planner 5D, importazione](https://support.planner5d.com/en/articles/14434484-how-to-upload-a-floor-plan) | Dal documento al modello modificabile. Mostrare quale quota confermare, dove intervenire e quale errore rimane dopo la correzione. |
| [Autodesk Forma, confronto tra proposte](https://www.autodesk.com/blogs/design-with-forma/compare-and-optimize-your-proposals-for-better-living-qualities/) | Confrontare due varianti con indicatori omogenei e la stessa inquadratura. Per un’impresa servono anche quantità, costi e voci escluse. |
| [magicplan, esempio di preventivo bagno](https://go.magicplan.app/hubfs/Anderson%E2%80%98s-Property%E2%80%93Bath-Remodelling-Plumbing-Job-Estimate.pdf#page=3) | Separare quantità, prezzo unitario e importo, conservando il collegamento al locale. Rendere esplicita la differenza tra bagno, piano e intero edificio. |

Confronto basato su documentazione ed esempi pubblici. Non ho eseguito prove comparative cronometrate nelle applicazioni concorrenti.

## Situazione prima del secondo intervento

La guida della scheda ora separa Progettare, Preventivare e Presentare. Il suggerimento tiene conto di disegno, controlli, versione, stato dei render AI e permessi. I comandi per stanza orientano 3D e riprese. La selezione di una stanza non riduce il computo della variante. Il confronto apre il piano interessato. I prezzi mancanti si possono completare nel preventivo anche quando il totale iniziale è zero.

| Priorità | Passaggio da completare o verificare | Prova di accettazione proposta |
| --- | --- | --- |
| 1 | Unificare le voci economiche. Oggi il confronto usa lavoriDaPianta per piano e il computo usa studioVariante. | Villa di due piani con due bagni omonimi. Selezionare un bagno, un piano, tutta la variante. A parità di voci e arrotondamento lo scarto tra computo e imponibile deve essere 0,00 €. Mostrare separatamente ogni esclusione e prezzo mancante. |
| 2 | Collegare le incertezze del rilievo direttamente alle correzioni e ai dati che dipendono da esse. | Scansione inclinata con scala sconosciuta. Evidenziare le quote incerte. Correggerne una e verificare 2D, 3D, quantità e documenti. Le modifiche manuali vanno conservate o segnalate come conflitto. |
| 3 | Confrontare le alternative e approvare singole scelte. Esistono già confronti arredi, prima e dopo e presentazione PDF. | Tre bagni con piastrelle diverse. Mostrare stessa camera e differenza di costo per materiale, posa e sfrido. Registrare scelta, autore e versione. Una modifica successiva richiede la riconferma delle scelte interessate. Il cliente non deve vedere i margini. |
| 4 | Chiudere il ciclo tra progetto, preventivo, commessa e acquisti. Verificare anche la ripetizione dopo interruzione. | Approvare una variante, riaprire il progetto, ripetere l’azione. Nessun doppione. Ricondurre il costo reale alla voce prevista e mostrare la differenza. |
| 5 | Verificare la fedeltà dei media e i tempi su dispositivi reali. Il video locale usa stacchi tra riprese. | Controllare aperture, proporzioni, sanitari, materiali e continuità tra immagini. Distinguere il video illustrativo dalla visita geometrica. Riprendere dopo un’interruzione senza doppio addebito. |
| 6 | Provare il prodotto con persone al primo accesso. | Cinque persone per profilo, tecnico e impresa. Obiettivo proposto di 4 su 5 che completano un bagno da misure note senza assistenza entro 10 minuti. Registrare primo errore, ritorni indietro e tempo fino alla prima proposta. |

## Riscontri e limiti della prova

103 test automatici mirati su percorsi, costi, computi, PDF, render e video. TypeScript mirato sui file interessati. In Chromium ho verificato la guida isolata con progetto di prova a larghezze di 360, 768 e 1280 pixel senza scorrimento orizzontale della pagina. Ho provato la scelta della variante e selezionato il bagno nella vista desktop. La prova non copre il dispositivo fisico, l’intero flusso autenticato, il salvataggio su produzione o un invio reale al cliente. Nessuna generazione AI a pagamento e nessuna modifica al database.


## Secondo intervento del 13 dicembre 2026

Nella scheda aprire **Preventivare**, scegliere la variante e l’eventuale ambiente. Selezionare stanza, piano o intera variante e aprire il dettaglio delle esclusioni prima di creare l’offerta. La stima del prima e dopo resta indicativa. Il nuovo percorso usa studioVariante, con importi parziali, scarto di arrotondamento e confronto delle varianti. Le modifiche manuali alla sola bozza cloud non vengono lette o sovrascritte. Le lavorazioni generiche sono classificate come opere e la fornitura del pavimento come prodotto. Rivedere le categorie prima dell’uso contabile.

La selezione per stanza considera il riferimento diretto al locale. Muri, aperture e reti comuni richiedono il controllo a livello di piano. Per la verifica della tavola è disponibile un collegamento al primo vano da controllare. Il trasferimento in commessa richiede elenco computi disponibile, utente e voci trasferibili. I riscontri scaduti richiedono una nuova misura.

Il video suggerisce un montaggio di massimo cinque scene sul piano con priorità all’ingresso, poi agli ambienti vicini. Le scene esistenti sono preservate, con annullamento dell’ultima modifica. Il PDF cliente di una variante con finiture esplicite permette di compilare preferenze e note per pavimento, pareti, soffitto e rivestimento. Le scelte restano nel file relativo alla versione indicata.

### Prove

144 test mirati superati in 20 suite, controllo TypeScript sui file modificati e prova Chromium isolata a 360, 768 e 1280 px con apertura e chiusura del dialogo di offerta. Verificate visivamente due pagine di esempio e controllati i 18 campi PDF, inclusi salvataggio e riapertura di una preferenza e della nota. La prova della scrittura del preventivo usa un client simulato.

Per le 18 prove supplementari sono state duplicate in memoria le proposte dei piani demo, applicando rovere, 10% di sfrido, 35 €/m² di fornitura e 15 €/m² di posa alle superfici utilizzabili. Riapertura da JSON e confronto tra somma degli imponibili dei piani e righe da inviare al gestionale. Questi importi di prova non sono prezzi aziendali. Lo scarto riguarda le sole righe valorizzate.

| Pianta | Superfici con prezzo di prova | Voci | Senza prezzo | Escluse | Scarto in centesimi |
|---|---:|---:|---:|---:|---:|
| 1 | 1 | 3 | 1 | 0 | 0 |
| 2 | 4 | 12 | 4 | 0 | 0 |
| 3 | 2 | 6 | 2 | 0 | 0 |
| 4 | 2 | 6 | 2 | 0 | 0 |
| 5 | 12 | 34 | 10 | 0 | 0 |
| 6 | 6 | 24 | 11 | 1 | 0 |
| 7 | 2 | 6 | 2 | 0 | 0 |
| 8 | 50 | 150 | 50 | 0 | 0 |
| 9 | 2 | 6 | 2 | 0 | 0 |
| 10 | 2 | 6 | 2 | 0 | 0 |
| 11 | 1 | 3 | 1 | 0 | 0 |
| 12 | 5 | 42 | 32 | 0 | 0 |
| 13 | 1 | 3 | 1 | 0 | 0 |
| 14 | 18 | 54 | 18 | 0 | 0 |
| 15 | 12 | 36 | 12 | 0 | 0 |
| 16 | 5 | 15 | 5 | 0 | 0 |
| 17 | 1 | 3 | 1 | 0 | 0 |
| 18 | 2 | 6 | 2 | 0 | 0 |

### Ancora aperto

Confronto visivo delle alternative con la stessa camera, approvazione autenticata per materiale e gestione delle revisioni, allineamento con le modifiche della bozza cloud, gestione dei conflitti, trasferimento verificato fino ad acquisti e consuntivo. Da provare anche Seedance sul provider reale, il flusso autenticato su dispositivi fisici e l’usabilità con nuovi utenti. Nessun aggiornamento del database, pubblicazione o consumo di crediti AI in questa fase.

## Terzo intervento del 13 dicembre 2026

### Dalla stanza alla scelta del materiale

In Nuova planimetria ci sono otto obiettivi e quattro origini del disegno. La scelta suggerisce un punto di partenza e mantiene titolo e commessa ricevuti. Per bagno, cucina e pavimenti è disponibile un percorso diretto da due misure. Le proposte opzionali usano fino a tre campioni del catalogo, una geometria comune e uno sfrido modificabile con valore iniziale del 10%. Lo stato di fatto resta separato. Porte, altezze, spessori e compatibilità dei materiali con l’ambiente richiedono riscontro.

In Preventivare si confrontano gli importi sullo stesso ambito e le viste 3D del piano attivo o del locale selezionato. La camera comune viene calcolata sui vertici delle varianti. La simulazione di budget è temporanea e separata per ambito. Il margine lordo considera solo i costi diretti inseriti per le righe incluse. Occorrono entrambi i permessi di lettura costi e margini. I dati della simulazione non vengono inviati al preventivo.

### Evidenze e limiti

- 153 test in 18 suite superati nella ripetizione. Nella prima esecuzione con video in rendering il test DWG non aveva trovato in tempo il comando di applicazione della pianta. Nessun errore TypeScript mirato sui file interessati.
- Chromium locale con componenti isolati a 360, 768 e 1280 px. Il salvataggio con commessa è stato provato con archivio simulato. Il confronto visivo ha prodotto tre viste per modalità, dall’alto e in spaccato.
- Bagno rettangolare di 10 m², fornitura di 11 m² e posa a 15 €/m². Tariffe dimostrative di 25, 35 e 45 €/m². Imponibili parziali di 425, 535 e 645 €, con battiscopa da quotare. Il terzo caso supera il limite di 550 € di 95 €.
- Su un bagno arredato del bilocale di esempio, esportazione locale WebM verificata con 120 fotogrammi a 24 fps, 1280 × 720, 5 secondi senza audio. La copia MP4 è una conversione esterna per la dimostrazione. Nessun invio al provider e nessuna spesa AI.

Restano da completare le proposte AI per la ristrutturazione integrale, l’integrazione video remota, il portale di approvazione e la continuità tra catalogo dei fornitori, acquisti e consuntivo. Da verificare prestazioni su dispositivi fisici e percorso completo autenticato. Nessuna migrazione o pubblicazione in questa fase.

## Quarto intervento · Dalla variante alla richiesta d’offerta

In Preventivare, il collegamento Materiali da comprare conserva l’ambiente scelto. La distinta separa finiture e formati, distingue i locali omonimi e rispetta i piani della variante. Le confezioni sono stime da verificare. Per una stanza selezionata i tramezzi, calcolati per la variante intera, partono esclusi.

Su una variante verificata e salvata con commessa, chi gestisce gli acquisti può rivedere descrizioni, codici e quantità, escludere righe e aprire una richiesta. La funzione planimetria_crea_rdo salva origine_planimetria su supplier_rfqs e le righe nella stessa transazione. Una selezione identica riapre la richiesta già creata, anche se nel frattempo è stata modificata. Nessun invito o ordine automatico.

### Prove locali

- 104 test in 13 suite, controllo TypeScript mirato senza errori. Verificate quantità decimali, esclusioni, recupero dopo errore e blocco della revisione superata.
- Chromium con finestra isolata per un bagno 2,50 × 4 m. Con il 10% di sfrido si richiedono 11 m² di gres. A 360, 768 e 1280 px la finestra non scorre in orizzontale.
- Migrazione provata in PGlite con schema ridotto e autorizzazioni simulate. Controllati azienda, versione, locali fuori variante, permessi, ripetizione con ordine diverso e annullamento integrale in caso di errore.
- Prima della pubblicazione applicare la migrazione in ambiente di prova, aggiornare i tipi e verificare il percorso autenticato, le policy RLS reali e due sessioni simultanee. Supabase locale non raggiungibile alla porta 54322. Nessun invio esterno e nessun credito AI consumato.
