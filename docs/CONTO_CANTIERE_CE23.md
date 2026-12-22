# Conto del cantiere · verifica locale del 20 dicembre 2026

Base f25fd0b99, ramo codex/ce-subappalti-2012. La prova integra il collaudo CE22. Tutti gli importi e i documenti appartengono alla simulazione.

## Come leggere la schermata

La demo offline aggrega i budget dei sei subappalti. Il contratto cliente di 85.000 € meno i 50.000 € dei sei lotti lascia 35.000 € prima della struttura, pari al 41,18%. Applicando 8.500 € di struttura, ipotesi modificabile, si arriva a 26.500 €. Non ci sono SAL attivi nella prova. Il margine esposto nella demo è contrattuale, non un ricavo maturato o incassato. La demo non registra pagamenti né rettifiche.

Nella commessa dell'applicazione OrderEconomicsSummary usa il preventivo aziendale già registrato, il SAL cliente confermato e la quota di struttura esistente. Per evitare un confronto disomogeneo il nuovo riquadro sospende il margine quando manca la base SAL o ci sono impegni da separare. Composizione dei costi, impegni e cassa restano espandibili. La previsione salvata rimane quella di PrevisioneFineLavori. Il simulatore è temporaneo. Le curve simulano un ricavo proporzionale all'avanzamento e consentono di anticipare o posticipare i costi senza cambiare il totale. I tre profili del punto 9 sono esclusi.

## Tracciabilità

| Area | Percorso e controllo |
|---|---|
| Riepilogo | QuadroCantiere riusa ContoEconomico. La struttura entra solo dopo il margine diretto. I valori sconosciuti sono distinti da zero. |
| Confronto | LottiCommessa richiede le autorizzazioni per costi, ricavi, margini, subappalti, amministrazione e debiti. Viene caricato all'apertura. leggiLotti limita le richieste a gruppi di 60 contratti, con letture paginate e filtri aziendali. Query per azienda, ordine e utente. |
| Origine importi | contratti_subappalto, sal_subappaltatori, fatture_ricevute, ritenute_garanzia e subappalto_confronti alimentano riepilogoContratto. La versione più recente è selezionata per contratto. Nessuna somma fra SAL, fatture e pagamenti. |
| Anomalie | company_costs consente di segnalare la classificazione sospetta di una fattura di subappalto nei materiali senza fornitore né conto generale e senza ripartizione. Il collegamento apre il riepilogo fattura nell'app. Occorre confermare il conto corretto. Nessuna riclassificazione automatica o modifica storica. |
| Dettaglio | ConfrontoSubappalto usa un pannello espandibile con collegamenti a sintesi, storico, documenti, misure e varianti. Il salvataggio aggiorna anche la tabella comparativa. |
| Esportazione | Colonne selezionate e totali filtrati. ExcelJS si carica al clic nel gestionale. Solo preferenze delle colonne sul dispositivo per utente e azienda. |

## Riscontri

- Budget 47.800 €, offerta 48.850 €, contratto, approvato, fatturato e pagato 50.000 € ciascuno, residuo nullo. Differenza sul budget +2.200 €. La posa da sola pesa per +1.500 €. Quattro superamenti e due risparmi. I 20 m² esclusi sulla posa valgono 360 €.
- PostgreSQL locale con GoTrue e PostgREST, sei confronti aperti in Chromium, sei seconde versioni salvate, duplicati rifiutati. Riprodotta una fattura di posa nei materiali nel clone da eliminare. Una sola segnalazione corrispondente e costo totale invariato di 50.000 €.
- Chromium, WebKit e Firefox Linux isolato a 375, 820 e 1.440 px. Nove prove della pagina offline. Ricerca e ordinamento, filtro delle anomalie, colonne, 6 aperture per prova, chiusura, controlli larghezza e simulazione. Quantità 1.000, prezzo 42 €, costi unitari 25 + 5 + 2 €, margine 23,81%. Con 1.000 € di struttura e incremento costi dell'1% rimangono 8.680 €. Verificato ripristino. Riletti i totali dei file Excel Chromium e WebKit. PDF Chromium di una pagina con sei righe e totali.
- Le prove di regressione sono una selezione relativa al conto, ai costi, alla tesoreria e ai subappalti. La verifica TypeScript riguarda gli otto file passati al controllo mirato, inclusi test e setup. La prova globale precedente appartiene a CE22.
- Nessuna migrazione, chiamata alla produzione o pubblicazione. Per ripristinare il frontend locale si può annullare il commit CE23 conservando il lavoro precedente. I file prodotti nella cartella work sono esclusi dal commit.

## Riproduzione

Con il laboratorio CE22 già predisposto e i CSS della build locale disponibili, dalla cartella del progetto

```sh
CE_ANTEPRIMA=1 node scripts/ce-subappalti/api.mjs eic-history-d6080f21c5
node scripts/ce-subappalti/anteprima.mjs
node scripts/ce-subappalti/collauda-anteprima.mjs
bash scripts/ce-subappalti/firefox-anteprima.sh
```

## Verifiche ancora aperte

La demo monta i componenti con una fotografia del clone e un'intestazione dedicata. L'accesso completo dal menu, la rettifica tramite il modulo fattura e i permessi di ogni ruolo non sono stati collaudati da browser nell'app intera. Il simulatore non ricostruisce uno storico temporale mancante. Restano le prove CE22 su fatture miste ripartite per singola riga, rettifiche selettive, vera concorrenza, anticipi e ritenute non nulli nello stesso ciclo, oltre al flusso cliente completo. Mancano Lighthouse, Safari nativo, Firefox nativo Mac e audit npm aggiornato. L'audit npm offline richiede un lockfile npm assente nel progetto. Nessun via libera alla produzione.

## Registro finale

Vitest ha superato 1.041 test in 115 file nella ripetizione finale (160,25 secondi). Build locale con endpoint di loopback superata, 12.365 moduli trasformati e avvisi del bundler sugli import misti. TypeScript mirato su otto file senza diagnostiche. ESLint sui file TypeScript e JavaScript interessati senza errori o avvisi dopo la rimozione di un parametro inutilizzato. Controllo git delle modifiche superato.
