# Dalla planimetria al preventivo e ritorno

30 dicembre 2026 · Edilizia in Cloud · base Git 6e7139b7c2

**Valutazione tecnica locale da 6,6 a 8,2 su 10.** Media aritmetica di 20 funzioni, con lo stesso peso per ciascuna e arrotondamento finale a un decimale. Il punteggio riflette il giudizio dell'autore sulla correttezza degli importi, la possibilità di recuperare dagli errori, la chiarezza e la copertura dei test. Non è una misura statistica di affidabilità. Un 5 indica un rischio concreto di dati incompleti o errati, un 7 un percorso ordinario funzionante con casi aperti, un 9 una protezione specifica verificata localmente. Nessun 10 prima di una verifica integrata con utenti e ruoli reali.

## Risultati per funzionalità

| Funzione | Prima | Dopo | Riscontro e limite |
|---|---:|---:|---|
| 1. Disegno, locali e piani | 8 | 8 | Prove con bilocale, trilocale e ambienti omonimi. Nessuna modifica al disegno. |
| 2. Scelta dei locali nel computo | 7 | 8 | Il cambio di selezione riusa le misure calcolate sullo stesso documento. |
| 3. Unità di misura | 7 | 9 | Riconosciuti anche mt., N°, metri quadrati e m^3. Le unità sconosciute restano da verificare. |
| 4. Misure e detrazioni dalla pianta | 7 | 8 | Prima dell'inserimento si ricontrollano chiave, valore e segno sulla versione salvata. |
| 5. Confronto tra varianti | 8 | 8 | Test sui cambiamenti di versione. La revisione contrattuale rimane separata. |
| 6. Duplicati nella selezione | 6 | 9 | Una misura ripetuta nel medesimo inserimento viene bloccata. Non si eliminano automaticamente inserimenti precedenti. |
| 7. Offerta da variante | 6 | 8 | Arrotondamento decimale di quantità e prezzo. Resta visibile la differenza rispetto al prezzo originario più preciso. |
| 8. Prezzi da listino e stime | 7 | 8 | Gli avvisi sulle voci senza misura impediscono di confermare una selezione incompleta. Le fonti dei prezzi restano distinte. |
| 9. Imponibile dalla pianta | 5 | 9 | La riga a video e il totale usano il prezzo arrotondato come in salvataggio. |
| 10. Importazione delle quantità dal preventivo | 6 | 9 | Zero resta zero anche in assenza del totale. La quantità assente continua ad avere il valore convenzionale 1. |
| 11. Voci percentuali | 6 | 9 | La conversione ricostruisce la base su cui l'editor applica la percentuale. |
| 12. Importazione di documenti lunghi | 5 | 9 | Pagine da 200 ordinate per posizione e ID, filtro aziendale, test con 1.001 righe e interruzione alla seconda pagina. |
| 13. Sconti e variazioni economiche | 6 | 8 | La differenza fra due importi netti arrotondati sostituisce l'arrotondamento della differenza. L'importo mostrato esclude l'IVA. |
| 14. Aggiornamento della bozza dal computo | 5 | 9 | Un'unica transazione confronta valori attesi, prezzi, sconti e righe duplicate. Se il confronto fallisce, annulla le scritture. |
| 15. Revisione di un documento inviato | 6 | 8 | Aggiorna la copia. Se l'aggiornamento fallisce, apre la nuova bozza e segnala il problema. Copia e aggiornamento restano due operazioni. |
| 16. Recupero da errori e avvisi | 7 | 8 | Riprova disponibile dopo errore di lettura. Avvisi nuovi tradotti in otto lingue. |
| 17. Esportazione e disegno nel PDF | 8 | 8 | Prove automatiche di esportazione. Nessuna validazione tipografica su stampante. |
| 18. Collegamento pianta e nuova offerta | 7 | 7 | Restano distinti creazione, scrittura righe e associazione. Una pianta già associata non viene sovrascritta. |
| 19. Inserimento di nuove misure in commessa | 7 | 7 | L'inserimento e il ricalcolo usano ancora due scritture con recupero applicativo. |
| 20. Simulazione del margine | 7 | 7 | Uniformato l'arrotondamento dei costi di riga. Manca una prova integrata con listini aziendali reali. |

## Casi riproducibili

Cinque prove nuove fallivano sulla base iniziale e ora passano nel file planimetriePassaggiImporti.test.ts.

| Dati | Prima | Dopo |
|---|---:|---:|
| 10 unità a 1,005 € per unità | 10,05 € in anteprima e 10,00 € nel payload | 10,10 € in entrambi |
| Riga con quantità −2 esclusa dal salvataggio | −2,01 € nell'anteprima | 0,00 € e avviso se selezionata |
| Quantità zero, prezzo 50 €, totale assente | 50 € | 0 € |
| Voce al 10% da 500 €, portata al 12% | 6 € | 600 € |
| Da 1 a 2 unità a 1,01 €, sconto 50% | +0,51 € | +0,50 € |

Il prezzo unitario dell'offerta viene salvato con due decimali. Il computo di origine può mantenere più precisione. La differenza dichiarata rispetto all'origine è distinta da un errore fra anteprima e salvataggio. Le quantità negative del computo restano detrazioni. La regola della quantità positiva riguarda il dialogo di creazione dalla pianta.

## Riferimenti GitHub valutati

- [decimal.js](https://github.com/MikeMcl/decimal.js) offre aritmetica decimale a precisione arbitraria. Per questa modifica è stato riutilizzato arrotondaDecimale dell'editor. Prima di cambiare libreria conviene confrontare tutte le regole del gestionale con PostgreSQL, comprese le soglie di precisione.
- [polygon-clipping](https://github.com/mfogel/polygon-clipping) calcola unione, intersezione e differenza tra poligoni. Possibile prova separata su vani sovrapposti, cavedi e fori. Non sostituire i calcoli geometrici senza un confronto con rilievi noti.
- [IfcOpenShell](https://github.com/IfcOpenShell/IfcOpenShell) permette di elaborare modelli IFC. Prova proposta su un modello BIM con quantità certificate di riferimento per confrontare superfici lorde e nette.

Nessuna nuova dipendenza di produzione. Non sono stati caricati disegni o documenti aziendali su servizi esterni.

## Rilascio e verifiche residue

1. Applicare prima in staging la migrazione 20300202110000_quantita_preventivo_da_computo.sql. La funzione usa i permessi del chiamante, controlla azienda e stato della bozza, legge la quantità dal computo e rifiuta discrepanze. Il client richiede la funzione installata.
2. Provare due aziende distinte e utenti con sola lettura e con modifica, verificando le policy effettive e i trigger di ricalcolo. Confrontare righe, imponibile, eventuale sconto globale e IVA nel PDF e nel gestionale dopo riapertura. Il test locale usa uno schema ridotto.
3. Verificare su Safari e su schermo largo 375 pixel. Non sono stati misurati Lighthouse, accessibilità con lettore di schermo o tempi su cantieri reali.
4. Per il ripristino tornare prima alla precedente versione del client. La funzione aggiuntiva può restare inutilizzata. La modifica non riscrive retroattivamente i preventivi esistenti.
5. Priorità successive per l'integrità dei dati sono rendere atomici anche l'inserimento delle misure con il ricalcolo della voce e la creazione della nuova offerta con il collegamento alla pianta. Per i documenti modificati durante una lettura paginata serve una verifica della versione all'inizio e alla fine.

## Verifiche del 30 dicembre

| Controllo | Esito |
|---|---|
| Baseline mirata | 58 test esistenti superati. Cinque nuovi casi di calcolo falliti prima delle correzioni. |
| Suite estesa in lavorazione | 2.436 superati, un errore per tre traduzioni assenti e due prove senza campioni. Il controllo lingua è poi passato dopo l'aggiunta delle traduzioni. |
| Campioni aggiuntivi | Rieseguiti i due file con EIC_CAMPIONI sui due esempi JSON del repository. Tre test superati, incluse entrambe le prove in precedenza saltate. |
| Ultimo ciclo mirato | 242 su 242 in 19 file, inclusi test React, traduzioni e PostgreSQL locale con PGlite. I conteggi dei diversi cicli si sovrappongono. |
| TypeScript e lint | tsc --noEmit di base superato. Controllo tsgo mirato con tipi Node e Vitest ed ESLint sui 17 file di logica, UI e test superati. git diff --check pulito. |
| Compilazione | npm run build con EIC_BUILD_RUNTIME=rolldown completato, 266 pagine verificate e 8 avvisi sui metadati. I ritocchi finali a variante e margine sono stati ricompilati separatamente con esbuild e coperti dal ciclo mirato. Il primo tentativo con Bun aveva superato il timeout Tailwind. Nessun confronto attendibile del peso gzip. |
| Dipendenze | npm audit non applicabile in assenza del lockfile npm alla radice. bun audit sul lockfile invariato segnala 55 vulnerabilità complessive, 26 alte, 25 moderate e 4 basse. Non è stato verificato quali siano raggiungibili dai flussi in esame. Nessun aggiornamento massivo delle dipendenze. |
| Pulizia | 3.000 righe corrispondenti ai pattern generali della skill sia prima sia dopo. Nessun file rimosso. Risolto il rilievo React sul reset dei campi all'apertura. |
| Limiti | Nessuna pubblicazione, nessuna migrazione remota, nessun accesso a documenti clienti. Nessun test end-to-end autenticato né verifica di console sul gestionale reale. |

Per ripetere il ciclo mirato nella radice del progetto con le dipendenze di bun.lock installate

```sh
node_modules/.bin/vitest run --maxWorkers=3 quantitaPreventivoSql planimetriePassaggiImporti planimetrieComputo planimetrieQuantita planimetriePlanner computoPianta.test fasiDaComputo preventivoEComputo ufficioLingua planimetriePrimaEDopo preventivoDaAggiornare.test planimetrieStessoTotale
```
