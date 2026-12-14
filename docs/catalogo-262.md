# Catalogo e proposte combinate

In Nuovo preventivo si possono cercare 262 interventi in 30 aree. Le 15 nuove aree usano il preventivatore Ristrutturazioni e conservano nel preventivo il modello scelto. Le quattro righe di esempio servono solo per le anteprime. I prezzi, le durate e le aliquote delle simulazioni non sono un listino.

## Proposta combinata

Dalla libreria dei modelli si può preparare un confronto. Nel preventivo generico, al passo dei prodotti, si può anche aggiungere una soluzione al computo corrente. La funzione richiede accesso a costi, margini e modifica dei preventivi. La libreria richiede inoltre i permessi di modifica dei modelli. Sono proposte le aree attive e visibili.

1. Selezionare un intervento per inserire una voce modificabile. Per rappresentare più lavorazioni dello stesso modello, aggiungere più righe. Verificare sempre unità, categoria, prezzo, costo unitario e aliquota.
2. Assegnare ogni lavorazione al primo livello che la include. Comfort include Essential e Premium include entrambi. Gli optional si attivano a parte.
3. Inserire il numero di giorni per voce. La pianificazione somma i tempi in sequenza. La simulazione delle rate divide l’importo senza interessi e assegna i centesimi residui alle prime rate.
4. Salvare la bozza se serve riaprirla. È disponibile una sola bozza per utente e azienda in quel browser. Un nuovo salvataggio sostituisce la precedente.
5. Il PDF riepiloga i tre livelli. Il file HTML permette al destinatario di scegliere livello e optional sul suo dispositivo e stampare la selezione. Non raccoglie conferme, firme o pagamenti. Inserendo un indirizzo HTTPS si ottiene un QR nel PDF e un collegamento nel file interattivo.
6. Dal preventivatore generico si aggiungono soltanto le voci selezionate. Il cliente del preventivo rimane invariato. Controllare le eventuali sovrapposizioni e salvare con il normale flusso. Il confronto non avvia ordini o cantieri.

## Verifiche e rilascio

- Per le miniature dedicate eseguire `node scripts/build-quote-picker-thumbnails.mjs --settori`.
- Per le esportazioni complete usare `bun scripts/qa-all-module-exports.ts <cartella>/Controlli`. Per gli esempi di Demo Azienda 2 eseguire `bun scripts/qa-settori.tsx <cartella>/Simulazioni` e `bun scripts/qa-proposta-combinata.ts <cartella>/Confronto.pdf`. Generare l’indice con `bun scripts/indice-preventivi.ts <cartella>`. Sono necessari Bun e Poppler.
- Ciascuno dei 262 modelli ha una copertina distinta. Le copertine generate non documentano lavori effettivi. Le foto di referenze vanno fornite dall’impresa.
- I controlli automatici non equivalgono a una revisione visiva pagina per pagina. Per le sette offerte fotovoltaiche, eseguire anche `node scripts/qa-fv-browser.mjs <cartella>/Controlli/fotovoltaico/<id>` per ciascun modello prima di ricreare l’indice. In assenza della stampa PDF il catalogo apre la versione HTML.
- Prima della pubblicazione, riallineare il ramo con le migrazioni più recenti e confrontare il vincolo RST. Provare in staging le migrazioni Sport e Settori in ordine cronologico, la riapertura di bozze precedenti, i permessi e la sincronizzazione fra dispositivi. Nessun aggiornamento remoto è incluso nella simulazione locale.

## Controlli prima del rilascio

La patch è preparata per la revisione `6048e4296` di main. Include le migrazioni locali Sport `20291213120000` e Settori `20291213121000`. Verificare che gli identificativi siano ancora liberi prima di applicarle in un ambiente condiviso.

I cinque modelli fotovoltaici residenziali conservano l’ordine delle pagine della loro edizione. Il noleggio operativo ha una foto di serie dedicata. Le personalizzazioni aziendali già salvate restano separate dalle copertine di serie.

Il test `sincroniaSettori.test.ts` usa PostgreSQL in memoria con le policy e il trigger della libreria. Simula identità e permessi. La prova non include il trasporto attraverso la rete né l’autenticazione di due dispositivi reali.

## Ripetere il collaudo

Usare una cartella di prova dedicata. Le simulazioni non salvano dati aziendali remoti.

1. Eseguire `node scripts/qa-demo-due.mjs <prove>` per provare il componente Proposta combinata con Playwright e Chromium. Il test usa un server temporaneo sul computer, simula il contesto italiano e raccoglie le righe in memoria dopo l’importazione. I due esempi per settore usano la prima e la seconda voce del selettore.
2. Eseguire `bun scripts/qa-righe-proposta.ts <prove>` per le prove con 1, 10, 50 e 100 righe.
3. Eseguire `python3 scripts/qa-catalogo-pagine.py <cartella> <prove>/Pagine.json` dopo la stampa di tutti i PDF. Il controllo usa Poppler per individuare pagine quasi vuote, parole oltre i margini e valori mancanti.
4. Generare l’indice dei casi con `python3 scripts/indice-collaudo.py <prove>`. Le tre larghezze sono simulate nel browser, senza dispositivi fisici.

## Studio preventivi

In Impostazioni apri Modelli preventivi e contratti. In Identità aziendale controlla il profilo e i collegamenti a logo e colori. Nei moduli di vendita puoi filtrare la libreria per preferiti o recenti. Le preferenze sono locali al browser.

Nel computo seleziona un formato e prova una delle sei collezioni. Cambiano carattere, colore e copertina. Testi e condizioni restano invariati. Per verificare la resa scegli il numero di voci e attiva le descrizioni lunghe. Confronta il riepilogo con il computo dettagliato prima di scegliere il formato per il cliente.

Negli editor con la barra Studio puoi regolare lo spazio dell’anteprima su desktop e uscire dallo schermo intero con Esc. Le frecce annullano e ripetono le modifiche della sessione. Se il browser consente la memorizzazione, puoi recuperare una bozza nella stessa scheda dopo un aggiornamento. Controllala prima di salvare, soprattutto se un collega ha modificato il modello. La cronologia non è condivisa. Usa Salva per aggiornare il modello aziendale.

### Demo separata per il Mac

Apri Studio.html in Chrome per provare il solo computo con dati fittizi. Il salvataggio della demo rimane nel browser e non aggiorna l’azienda. Caricamenti aziendali e contratti sono esclusi. Confronto.html mostra gli esempi esportati. Tieni i PDF accanto alla pagina.

## Demo Azienda 2 sulla copia locale

Apri in Chrome http://127.0.0.1:8120/azienda/impostazioni/template-preventivi?tab=computo e verifica il banner giallo. Per la libreria usa la scheda Moduli vendita. Il file Studio.html della prima demo rimane separato.

- Modifica pagine apre i blocchi di testo disponibili nel modello. Negli editor settoriali scegli anche una delle sei collezioni. I caratteri e gli elementi supportati variano con il motore PDF. I documenti semplificati ereditano il colore.
- Torna al PDF per controllare la resa reale. La modifica a blocchi non sposta liberamente gli elementi di un PDF già esportato.
- Salva modello aggiorna la copia locale personale. Nel computo il numero di voci e le descrizioni lunghe servono solo alla simulazione.
- Modifica pagine → Versioni → Salva versione archivia i testi e lo stile gestiti da questa finestra. Per ciascun modello il server conserva le 20 copie più recenti. Si possono confrontare con la bozza e riprendere con Applica alla bozza. Conferma con Salva modello solo dopo avere controllato il PDF.
- Le versioni esplicite sono leggibili dagli editor con il permesso di modifica dei modelli sulla stessa istanza locale di Demo Azienda 2. File, immagini, listini, calcoli e contratti collegati non vengono ripristinati. La configurazione online resta invariata.
- I dati di prova di questa funzione sono separati dal codice in ~/.eic-ufficio-locale/studio. La copia locale permette la lettura dei file di modello già autorizzati. Non carica file nello spazio online.

### Vista compatta e posizionamento

In Aspetto scegli il formato dal menu. Nel preventivo cliente la casella Prezzi e quantità sulla stessa riga della lavorazione compatta le voci semplici. Disattivala per riavere i riepiloghi di riga separati. Le misure articolate e le detrazioni mantengono il proprio totale. L’indice permette di selezionare un capitolo nei lettori PDF che supportano i collegamenti interni.

In Modifica pagine → Copertina usa lo schema per trascinare il titolo nei margini disponibili e allineare il logo a sinistra, al centro o a destra. Sono disponibili anche le frecce della tastiera. Il logo cambia allineamento anche nell’intestazione. Il titolo si adatta allo spazio disponibile. Torna al PDF per controllare i dati reali prima di salvare.
