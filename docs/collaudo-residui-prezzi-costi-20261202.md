# Prove aggiuntive locali: prezzi irrisolti e costi Silvio

Ambiente: interfaccia su 127.0.0.1:8080, Demo Azienda 2, scritture di collaudo nel PostgreSQL privato su 8084. Nessuna preview, pubblicazione o push. Il provider AI già configurato è stato usato per le risposte reali; le prove numeriche sono inventate e separate dal documento originale.

## Abbinamenti e popup

- Verifica aggiuntiva delle tariffe pubblicate Basilicata 2026 in sola lettura. La ricerca generica dei quadri non recuperava in prima pagina i 72 moduli: ora la query specifica precede quella generica. Le tariffe D3.04 vengono mostrate, ma dimensioni/unità dimensionali e numero di moduli vengono verificati separatamente. Una cassetta 40×70 non diventa automaticamente un quadro 60×60.
- Comando tapparella distinto da motore, rivelatore e telecomando. Prova AI reale: il solo comando, motore escluso, porta a una domanda su scatola/frutto rispetto al punto completo con tubazioni e cavi, senza cambiare il computo o richiedere nuovamente il listino.
- Confermata la distinzione tra sola posa corrugato e fornitura con posa del cavidotto. Unità composte ml/cm e unità assenti richiedono un chiarimento, senza conversioni automatiche.
- Popup: filtri Tutte/Da chiarire/Scelte, ricerca anche per capitolo, precedente/successiva, capitolo e numero della riga, titoli senza ripetere l'unità. Quando non c'è una proposta applicabile vengono spiegati il motivo e il prossimo dato necessario, con accesso a Silvio e alla ricerca nel listino sulla riga corretta.
- Ricerca reale sulle 63 righe: 53 voci con candidati, di cui 32 con proposte da verificare e 31 senza proposta applicabile. Non sono 53 equivalenze certificate né 31 prezzi originali mancanti. I prezzi originali restano conservati fino alla scelta e conferma.

## Analisi costi

- Nuovo completamento delle risorse direttamente nella scheda Silvio: quantità/ore, unità e costo; base totale o per unità e fattore/persone su richiesta. Il costo delle risorse si aggiorna prima del salvataggio, senza cambiare prezzi di vendita e quantità della lavorazione.
- «Completa un costo» rispetta la ricerca corrente e apre anche le composizioni già presenti ma incomplete.
- Errori di salvataggio della struttura: proposta e selezione restano disponibili per riprovare. Versioni superate e cambi di azienda/documento impediscono conferme sui dati precedenti.
- Mezzi e noli proposti dall'AI non vengono più preselezionati: richiedono una scelta esplicita. Miglioramento introdotto dopo che la prova del massetto aveva proposto betoniera/pompa senza specificarne la necessità.
- Un costo vuoto resta sconosciuto; zero esplicito, costo totale, costo unitario e fattori vengono distinti. I costi comuni restano nel riepilogo generale.

## Cinque simulazioni AI reali e verifica indipendente

Bozza esclusivamente locale: `a1000000-0000-4000-a000-000000000075`, titolo «COLLAUDO LOCALE · risorse e margini · scenari inventati».

| Lavoro inventato | Ricavo netto | Costo inserito per prova | Margine |
| --- | ---: | ---: | ---: |
| Punti luce completi | 700,00 € | 305,00 € | 395,00 € |
| Sola posa corrugato | 357,00 € | 162,00 € | 195,00 € |
| Sola posa pavimento bagno | 210,00 € | 245,00 € | −35,00 € |
| Tinteggiatura, supporto già preparato | 480,00 € | 300,00 € | 180,00 € |
| Massetto cementizio, senza demolizioni | 150,00 € | 130,00 € | 20,00 € |
| Totale | **1.897,00 €** | **1.142,00 €** | **755,00 €** |

Margine sul ricavo netto: 39,7996837%, visualizzato 39,8%. Gli importi sono stati inseriti manualmente solo per il collaudo; non provengono da stime AI, prezzario regionale o costi reali 2D. Silvio ha generato le risorse senza prezzi o quantità. Nelle sole pose ha escluso i materiali principali forniti dal cliente. Nel massetto il nolo proposto è stato escluso esplicitamente.

Salvati i costi e ricaricata la pagina: 5/5 costi completi e gli stessi valori. Calcolo indipendente con Decimal sui dati effettivamente persistiti nel database locale: ciascuna risorsa, ogni margine di riga e totale confermati. Risultato in `work/import-2d-20261202/simulazioni-risorse-verificate.json`.

Un primo tentativo AI sui punti luce ha restituito 502. La bozza è rimasta intatta e il secondo tentativo manuale è riuscito. Nessun retry automatico o salvataggio parziale della risposta fallita.

## Avvisi di doppioni

La prova reale mostrava come doppioni punti luce, comandi e prese distribuiti fra capitoli/zone diverse. La chat ora conserva un metadato locale del capitolo nativo, anche nella memoria, senza trasformarlo in una modifica commerciale.

Righe con titolo e unità uguali in capitoli distinti non vengono più raggruppate. Le 63 righe contengono ancora quattro gruppi di tracce/corrugati ripetuti nello stesso capitolo: restano da verificare e non vengono cancellati o sommati automaticamente. Un nuovo duplicato nella stessa zona continua a essere rilevato; un ambito ignoto resta prudenzialmente da controllare.

## Controlli

- 97 test su recupero dei prezzi, incompatibilità tecniche, popup e selezioni.
- 97 test su risorse, salvataggi, memoria, capitoli, duplicati e conversione del wizard.
- 60 test su fonte della chat e flussi AI/costi, rieseguiti dopo la correzione dei capitoli.
- 44 test su importazione dei file 2D e scenari di IVA/sconto/margine, rieseguiti dopo la correzione dei capitoli.
- Controllo tipi mirato, lint dei file modificati e diff senza errori.
- Confronto del payload e della revisione della bozza originale prima/dopo: invariati. Nessun costo inventato salvato nell'originale.

Verifica finale nel browser: il comando «Mostra doppioni» restituisce soltanto i quattro gruppi nello stesso ambito, con le righe commerciali invariate. Popup aggiornato lasciato aperto sulla fonte Basilicata 2026 con filtro «Da chiarire»; seconda scheda con le cinque simulazioni di costo già salvate nel database locale.

Le proposte tecniche richiedono ancora verifica di caratteristiche, inclusioni ed esclusioni. I margini economici reali del documento 2D non possono essere completati usando i soli prezzi di vendita.
