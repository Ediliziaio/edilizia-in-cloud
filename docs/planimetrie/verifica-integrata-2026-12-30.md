# Planimetrie, computi e preventivi · seconda verifica

30 dicembre 2026 · ramo locale audit/planimetrie-computi-3012

**Valutazione tecnica locale 8,6/10.** La prima verifica aveva portato la media da 6,6 a 8,2 su 20 funzioni. Qui si mantengono i criteri e i pesi del [primo rapporto](audit-computi-preventivi-2026-12-30.md). Il voto è un giudizio sul codice e sulle prove locali. La copertura dell'intero gestionale e il comportamento in produzione restano da accertare.

| Funzione | Dopo il primo intervento | Ora | Prova o limite |
|---|---:|---:|---|
| Disegno, locali e piani | 8 | 8 | Esempi sintetici del repository |
| Scelta locali | 8 | 9 | Il bagno già misurato resta visibile e disabilitato. La cucina si può ancora aggiungere. |
| Unità | 9 | 9 | Controllo anche sul server. L'inserimento diretto richiede m, m², m³ o pezzi e relative varianti di scrittura. |
| Misure e detrazioni | 8 | 9 | Il database rilegge segno, valore e unità sulla versione salvata. |
| Confronto varianti | 8 | 8 | Restano distinti progetto e modifiche manuali del computo. |
| Duplicati | 9 | 9 | Controllo anche sulle misure già registrate nella stessa voce. |
| Preventivo da variante | 8 | 9 | Si possono includere o escludere gruppi di lavori per ambiente. |
| Prezzi e stime | 8 | 8 | Restano da verificare i listini reali. |
| Imponibile dalla pianta | 9 | 9 | Calcolo per riga utilizzato anche nella vista di verifica. |
| Quantità dal preventivo | 9 | 9 | Zero preservato. |
| Voci percentuali | 9 | 9 | Verifica del ricalcolo dopo una variazione. |
| Documenti lunghi | 9 | 9 | Oltre mille righe. Resta il caso di modifica durante la paginazione. |
| Sconti e differenze | 8 | 8 | Esclusa IVA. Resta la prova su sconti globali reali. |
| Bozze dal computo | 9 | 9 | La prima migrazione va installata insieme alla seconda. |
| Revisione degli inviati | 8 | 8 | Copia e aggiornamento rimangono due operazioni. |
| Errori e recupero | 8 | 9 | Due tentativi con lo stesso identificativo producono una sola bozza. |
| Esportazione | 8 | 8 | Aggiunto foglio Excel. Nessuna prova di stampa fisica. |
| Collegamento pianta e offerta | 7 | 9 | Testata, righe e collegamento nella stessa transazione. Una precedente associazione resta intatta. |
| Nuove misure in commessa | 7 | 9 | Misure, voce e totale insieme. Rollback se una misura non corrisponde. |
| Simulazione margine | 7 | 7 | Nessun nuovo test con costi aziendali. |

## Percorso di prova

1. Aprire una pianta salvata e scegliere una variante con più ambienti. In **Controlla e crea offerta** aprire **Riepilogo per ambiente**. Escludere un piano o una stanza selezionando i relativi gruppi. Le opere comuni rimangono in gruppi separati. Controllare l'imponibile e le voci ancora da quotare.
2. Creare la bozza. Se la risposta si interrompe, usare **Riprova salvataggio** nella stessa sessione. Il recupero riapre la bozza già creata e invita a verificarne le voci. L'identificativo resta in memoria nel componente. Dopo il ricaricamento completo della pagina controllare l'archivio prima di ricreare l'offerta.
3. In commessa usare **Prendi dalla pianta** su una voce a misura. Una chiave già collegata alla voce non si può aggiungere una seconda volta. Per aggiornare una quantità usare il confronto tra versioni. Per le vecchie planimetrie prive della mappa delle quantità è necessario salvare una versione aggiornata.
4. Esportare il computo. Il quinto foglio **Per ambiente** separa livelli, locali, altri gruppi e opzioni. Chi non può vedere gli importi riceve sei colonne anziché otto. Nell'esempio allegato 25 m² di posa a 15 € e 27,5 m² di parquet a 35 € danno 1.337,50 € prima dell'IVA. Il battiscopa di 20 m è la terza voce, ancora da quotare.

## Verifiche e rilascio

- PostgreSQL 17 locale con due connessioni indipendenti e uno schema ridotto. Due richieste concorrenti di creazione con lo stesso identificativo hanno prodotto una testata e un solo insieme di righe. Due richieste di aggiunta misura con la stessa quantità iniziale hanno prodotto una misura e un solo incremento. La seconda ha ricevuto un conflitto. Le funzioni ausiliarie di autorizzazione, numerazione e scrittura righe sono simulate.
- Dialogo React montato in Chromium e WebKit a 375 e 1.280 pixel, con dati sintetici e risposta del server simulata. Nessuna eccedenza orizzontale del dialogo e tre righe inviate su sei dopo la deselezione di un ambiente. WebKit locale non sostituisce una verifica su iPhone.
- Supabase consultato in sola lettura per schema, firme delle funzioni, permessi di tabella e stato dei rami. Nessuna modifica remota. Il ramo non principale disponibile è destinato al personale e ha migrazioni fallite. Non è stato usato per pubblicare questa modifica.
- Per il collaudo integrato occorre un ambiente di staging allineato. Applicare in ordine le migrazioni 20300202110000 e 20300202111000 prima del frontend, secondo le istruzioni del repository. Ripetere i test con almeno due aziende e ruoli di sola lettura e modifica. Verificare anche la numerazione effettiva, i trigger dei totali e il PDF dopo riapertura. Il frontend precedente può essere ripristinato senza eliminare dati. Le nuove funzioni sono aggiuntive.

## Soluzioni open source esaminate

| Progetto | Impiego valutato | Criterio di accettazione |
|---|---|---|
| [That Open web-ifc](https://github.com/ThatOpen/engine_web-ifc) | Lettura IFC nel browser | Raffrontare area, volume, unità e identificativi con un modello di riferimento e ricontrollare le licenze prima della distribuzione. |
| [LibreCAD](https://github.com/LibreCAD/LibreCAD) | Controllo indipendente del DXF | Riapertura di un disegno con due piani e verifica di scala, aperture, quote e livelli. |
| [Yjs](https://github.com/yjs/yjs) | Modifica collaborativa del disegno | Due progettisti spostano lo stesso muro. La proposta di modifica economica richiede ancora una conferma. |
| [SheetJS](https://github.com/SheetJS/sheetjs) | Interoperabilità dei fogli di calcolo | Il nuovo riepilogo è già realizzabile con ExcelJS presente nel progetto. Nessuna seconda libreria aggiunta. |

Nessuna di queste quattro librerie è stata integrata in questo ciclo. Importazione BIM completa, modifica simultanea e certificazione della compatibilità CAD restano obiettivi separati. Prima di assegnare 10/10 servono anche prove di regressione autenticate e una verifica degli avvisi sulle dipendenze documentati nel primo rapporto.

## Esito del secondo ciclo

274 prove superate su 274 in 26 file con i campioni bilocale e trilocale. TypeScript mirato con tipi Node e Vitest ed ESLint superati sui 23 file di logica, interfaccia e test. Compilazione del bundle con Rolldown riuscita su 13.688 moduli dopo un primo arresto per lo spazio disco disponibile. Il prerender delle pagine pubbliche era già stato verificato nel primo ciclo.
