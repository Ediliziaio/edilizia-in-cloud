# Consuntivi e prelievi · 13 dicembre 2026

**Rilascio sospeso.** La [matrice](matrice.csv) contiene 63 scenari superati per il risultato atteso indicato e 37 parziali. La [checklist](checklist.csv) registra 40 attività completate su 114 (35,1%), 50 in verifica, 7 in analisi, 16 da analizzare e una bloccata (72). Nessuna pubblicazione o modifica remota. [Estratti delle prove](evidenze-consuntivi.txt).

## Interventi rispetto a f58df56be

- RendicontoGiornalieroEditor distingue il rifiuto del salvataggio dal fallimento della conferma dopo il salvataggio. Nel primo caso mantiene la bozza locale, nel secondo rilegge il documento salvato. Blocca invii sovrapposti durante l'importazione. Un rapportino entrante aggiorna l'avviso senza sostituire i campi in corso.
- refreshRapportinoQueries e financialRefresh aggiornano le viste di commessa, azienda e prelievo interessate. La lettura del rendiconto distingue commessa e azienda.
- PrelievoRendiconto mostra il codice e segnala disponibilità insufficiente. La verifica finale rimane sul server. Nessuna nuova migrazione. Per tornare alla versione precedente usare la revisione indicata sopra in una copia separata.

## Prove ripetibili

La selezione automatizzata ha superato 2.705 test in 204 file. Build isolata con PWA completata. Lint e diagnostica TypeScript mirati ai sette file applicativi e di test modificati. Nessun dato di performance comparativa ricavato da questi tempi.

Sul laboratorio locale di [Demo Azienda 2](COPIA-DEMO2.md), eseguire dalla radice con Python 3 senza ottimizzazioni lo script scripts/magazzino-integrato/portale_demo2.py con --consuntivi. Richiede Docker, snapshot locale e Node con supporto TypeScript. I documenti iniziali e i rapportini approvati sono preparati in SQL. Le operazioni usano sessioni GoTrue e PostgREST. La prova del totale usa le funzioni applicative con assegnazioni di fase simulate. I 13 esiti aggiuntivi riguardano il perimetro seguente.

- 15, 65, 67. Ordine da 200 euro, consumo di 20 unità, fattura da 220 euro ripetuta. Totale delle fasi 220. Il lettore e l'utente esterno non ricevono i costi della proiezione.
- 17, 93, 87. Nota parziale da 80 a 60 euro e storno totale con riassociazione in due prove distinte. Un carico da 4 m. In periodo chiuso il costo resta 10 e la rivalutazione viene sospesa.
- 51, 52, 83, 94. Origini conservate in bozza, prelievo cliente respinto, 30 scaricati una volta, saldo 70. Rinomina e prezzo aggiornato senza riscrivere lo storico. Modifica obsoleta respinta.
- 28, 29, 41. Danno smaltito, perdita e recupero con causali distinte. Materiale fuori contratto per 2,75 m, una voce operativa e un movimento da 27,50 euro.

Ripetuto il [bimestre](COLLAUDO-POST-INTEGRAZIONE.md) su cartella temporanea separata. Sei cantieri, 178 DDT, 278 XML, 113 rapportini, 169 valorizzazioni per 16.522 euro. Dei 1.943 m consegnati, 1.717 utilizzati e 226 residui. Ripristino su database vuoto con 22 impronte invariate. La perdita di valore nella fusione è riprodotta sulla versione precedente. La nuova protezione respinge costi incompatibili. Restano da verificare gli alias.

## Limiti

Accesso al portale compilato e navigazione in Chromium riusciti. La relazione incompleta di campo_acquisti restituisce 400, alcune funzioni accessorie 404 e impostazioni protette 403. Verificato il conteggio protetto. Per il dettaglio serve lo schema completo con i permessi previsti. Le prove del componente a 360, 375 e 1280 pixel usano dati simulati. Il rientro di 15 è provato separatamente tramite API. Restano parziali 47 e 98.

Per il rilascio restano da chiudere anche riparti, conversioni, attrezzature, gestione degli extra, copertura e riordino per data, automazioni esterne, regressioni su dati storici e ciclo autenticato completo. La matrice specifica per ciascun caso il limite raggiunto. Nessuna prova sulla copia dimostra la disponibilità in produzione.
