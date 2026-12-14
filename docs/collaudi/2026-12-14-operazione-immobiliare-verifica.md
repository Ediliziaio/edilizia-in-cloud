# Gestire un’operazione immobiliare dal piano all’incasso

Verifica locale del 14 dicembre 2026. Segue il [primo audit](2026-12-14-sviluppo-immobiliare.md). Il riferimento iniziale è il commit 914e44073.

## Decisioni che ora si possono verificare

| Dove | Domanda | Come leggere il dato |
|---|---|---|
| Panoramica, dettaglio dei numeri | Quanto margine resta rispetto al piano? | Il confronto usa la stima finale del piano meno il margine previsto. La scheda distingue la bozza e richiede di completare le stime mancanti. Il collegamento riapre le voci del piano. |
| Piano e Unità | Come vengono attribuite le spese comuni? | Vale il criterio scelto, se applicabile. In automatico si usano in ordine millesimi, m² commerciali, prezzi completi e infine parti uguali. Il centesimo residuo segue un ordine stabile. Il riparto in lettura non modifica le registrazioni. |
| Unità, Simula il prezzo minimo | Fino a che prezzo posso scendere? | Inserire anche le spese residue stimate, con zero esplicito quando non ne restano. Il prezzo totale minimo, incluse varianti, è il costo finale diviso per la frazione di ricavi che copre i costi, arrotondato per eccesso al centesimo. Per 170.000 € di costi e il 15% di margine sui ricavi servono 200.000 €. |
| Cassa, 13 settimane | Quando rischio di rimanere senza liquidità? | Si parte dal saldo simulato, inizialmente zero, e si sommano le entrate meno le uscite di ogni giorno per 91 giorni inclusa la data corrente. Si evidenzia il saldo di fine giornata più negativo. Gli arretrati partono da oggi, il ritardo selezionato sposta gli incassi. |

## Casi che possono trarre in inganno

- Se una scheda unità esiste ma i suoi prezzi sono stati cancellati, il riparto immobiliare ignora l’importo storico della commessa. Per chi può vedere gli importi si leggono i tre prezzi nella richiesta già prevista, con precedenza rogito, trattato, listino. Le chiavi della cache distinguono la richiesta con prezzi da quella senza. Il criterio ripartisce una base che può includere in Unità anche permute e costi senza destinazione. Prima di confrontare le quote controllare la base.
- La soglia mantiene fisse le quote comuni e le provvigioni correnti. Se cambiano in funzione del prezzo, occorre ricalcolarle. Inserire nei residui solo costi non già imputati. La soglia è una simulazione locale e si azzera il campo dei costi al cambio di unità.
- La proiezione usa solo le scadenze operative. Non riconcilia la banca, le tranche dei soci o i finanziamenti. Deduplica per identificativo ed esclude sospetti duplicati e date inutilizzabili. Un avviso o un’esclusione rendono parziale la previsione. Non misura lo scoperto intragiornaliero.
- La disponibilità del criterio può mancare per problemi di lettura. Il comportamento preesistente può ripiegare sul criterio automatico. Controllare il criterio indicato prima di usare i risultati.

## Collaudo e limiti

Per sviluppo e compravendita i test simulano in memoria la fattibilità, la generazione delle unità, il piano, la prenotazione, il compromesso e il rogito. Il totale incassato tra caparre e saldi deve coincidere con il venduto e il residuo finale deve essere zero. Gli stati sono assegnati nel test. Resta da provare il salvataggio e la riapertura di ogni passaggio con account distinti in un ambiente di collaudo.

Su WebKit locale a 360, 768 e 1.440 px, con i due componenti montati su dati sintetici, verificati il prezzo di 200.000 €, l’azzeramento al cambio unità e lo scoperto di 100.000 € prima di un incasso successivo nello stesso mese. Immettendo 100.000 € di saldo iniziale lo scoperto si annulla. Nessun allargamento della pagina oltre la finestra nelle tre prove.

Prima del rilascio verificare in un ambiente isolato anche due operatori sulla stessa vendita, permessi tra aziende, aggiornamento del listino dopo ricarica, storni, varianti, permute, erogazioni e rimborsi. Per la chiusura confrontare il rendiconto finale con scadenzario, banca e contabilità. Nessun dato aziendale modificato. Questo intervento non aggiunge migrazioni. Per ripristinare il comportamento precedente basta ripristinare il codice del modulo alla versione di partenza.

## Esiti tecnici

- Vitest esteso con 1.464 test superati in 91 file in 149,88 secondi. JSDOM ha segnalato limiti nella navigazione tra documenti. Dopo l’aggiunta di due controlli sulla panoramica è stato rieseguito il solo file commesseGenerali.test.tsx, con 36 test superati incluso il controllo di accesso al confronto in bozza. Le due esecuzioni si sovrappongono.
- TypeScript mirato ed ESLint sui sorgenti modificati superati. Build locale con configurazione di produzione Rolldown riuscita, 12.020 moduli e service worker generato. Aumentato temporaneamente il timeout Tailwind e ripristinato dopo la prova.
- Controllo in sola lettura dei privilegi di colonna sui tre prezzi. Nessuna pubblicazione o modifica delle autorizzazioni.
