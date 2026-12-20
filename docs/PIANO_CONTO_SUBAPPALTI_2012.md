# Conto di cantiere e singoli subappalti

20 dicembre 2026 · base locale 5239f1d04 · ramo codex/ce-subappalti-2012

**Decisione di rilascio sospesa.** Lavoro in una copia Git dedicata, con dati sintetici. Nessuna pubblicazione, migrazione remota o modifica di dati aziendali. Gli importi delle simulazioni non sono perdite misurate.

## Percorso e prova di lettura

In commessa aprire Fatture e costi → Subappaltatori → Confronta sul contratto interessato. Il confronto usa l'identificativo dell'affidamento, anche quando la ditta si ripete. Prima si vedevano prevalentemente totali e pagamenti. Ora si possono aprire i riferimenti economici, i documenti e i rilievi della singola lavorazione.

| Ristrutturazione simulata | Riscontro |
|---|---|
| Demolizioni, elettrico, idraulico, cartongesso, finiture e posa | Sei contratti, 50.000 € complessivi, 5.400 € approvati e 44.600 € ancora da approvare. Solo la posa ha il ciclo documentale articolato in questa prova. |
| Posa | Budget interno 16.500 €, offerta della ditta 17.200 €, contratto iniziale 17.500 €, variante +500 €, attuale 18.000 €. Scostamenti +1.500 € sul budget e +800 € sull'offerta. |
| Misure | 1.000 m² a 18 €. Dichiarati 320, riconosciuti 300. La differenza di 20 m² vale 360 € al prezzo pattuito. Va verificata prima di riconoscerla. |
| Avanzamento | 30% approvato. Restano 700 m² rispetto al riconosciuto, pari a 12.600 €. Il residuo può includere lavori già eseguiti in attesa di approvazione. |
| Documenti | 5.400 € di SAL approvato, 4.000 € fatturati netti, 1.400 € maturati da fatturare, 2.000 € registrati come pagati sui SAL. Il costo approvato resta 5.400 €. |

La dichiarazione della ditta e il riconoscimento del responsabile sono evidenze distinte. Il software non certifica l'esecuzione fisica. Budget e offerta sono riferimenti manuali per contratto con motivo, data e autore. La finestra legge le ultime 50 versioni. Il prezzo iniziale è ricostruito dalla prima variante disponibile, altrimenti coincide con l'attuale. I confronti storici richiedono fonti complete. Le misure annullate sono escluse e quelle di altri quadri sono segnalate separatamente. Le rettifiche del riferimento aggiungono versioni senza scrivere su SAL, contratto, fatture o pagamenti.

## Interventi ed evidenze locali

- **Subappalti.** ConfrontoSubappalto, SubappaltatoriCommessa, useConfrontoSubappalto e confrontoCommessa riusano i riepiloghi di contratto e misure. Letture parallele all'apertura del dettaglio, paginazione delle serie lunghe. Nessuna misura di latenza su carichi reali.
- **D1 e D3.** quoteCostoCommessa, useCostiDirettiPerTipo, filtroDettaglioConto, DettaglioCostiVoceDialog e dossierEconomico condividono la lettura delle quote. Le fatture miste interessate sono richieste a gruppi di 100. Il caso da 700 € materiali su A e 300 € trasporto su B prima assegnava a B anche 210 € di materiali. Ora la prova SQL restituisce le parti corrette. Fonti ambigue restano da classificare. Conservati 10.000,01 € e 19.999,99 € su 30.000 €. Provati anche resti di un centesimo con entrambi i segni.
- **D4 e D7.** strutturaCommessa, OrderEconomicsSummary, PrevisioneFineLavori e previsioneAFinire separano struttura futura e budget. Simulazione temporanea del ritardo fino a 12 mesi. Su 120.000 € un mese da 3.000 € porta il margine da 11.000 € a 8.000 € (6,67%). Il ripristino riporta a 11.000 €. Una struttura incompleta impedisce di considerare definitiva la stima.
- **D5.** quadroPagamenti distingue il residuo economico netto da quello finanziario. Nel caso di prova 6.000 € netti restano tali con aliquote diverse e inversione contabile. A 22% il valore finanziario di 7.320 € non entra per intero nel costo.
- **D8–D11 e D13.** contoEconomicoCommessa e useStimeAFinire rendono visibili differenze da classificare, mantengono gli zeri espliciti, distinguono costi del personale e fatture, ordinano per identificativo a parità di data e rendono espliciti gli errori di lettura. Copertura parziale dei percorsi storici.

## Piano in ordine di priorità

| Priorità | Cosa manca | Condizione per chiudere |
|---|---|---|
| 1 | D2 e D3, una stessa riga divisa fra tre cantieri, blocco delle frazioni incoerenti al salvataggio | Somma delle quote al centesimo dopo salvataggio, riapertura, storno e nota di credito mirata (D17). |
| 1 | D5, D6 e D14, stati dei SAL a monte, ordini di servizi oggi trattabili come materiali e ricavo in assenza di SAL | Validare bozze, contestazioni, annullamenti, SAL cumulativi, fatture parziali e saldo con verifica del margine su ogni passaggio. |
| 1 | Collegare budget e offerta originali per voce, conservare versioni di preventivo e mappa contabile (D4 e D12) | Riapertura di un periodo chiuso invariata dopo modifica del listino. Distinguere il contratto iniziale ignoto da quello senza varianti. |
| 2 | D8–D11 e D13, percorsi precedenti, stime concorrenti e fonti incomplete | Due sessioni devono rilevare revisioni concorrenti. Mostrare chiaramente ogni dato indisponibile o non classificato. |
| 2 | D15–D16, fase, PDF, Excel e gestione da telefono | Totali e righe concordi con il dettaglio anche a 390 px, stesso perimetro di permessi. |
| 2 | D18, collaudo integrato della ristrutturazione | Ripetere il ciclo per tutte e sei le ditte in ambiente isolato, provare ruoli reali simulati e aziende diverse, verificare scadenziario, tesoreria, prima nota, prestazioni e regressione completa. |

## Verifiche e riproducibilità

- Build finale npm run build:local superata con configurazione locale. Restano avvisi del bundler sugli import misti statici e dinamici.
- Vitest, 25 file selezionati e 232 test superati. Inclusi ristrutturazioneEconomica, quoteCostoCommessa, confrontoCommessaSub e dettaglioCostiVoce. Le ripetizioni non si sommano.
- ESLint sui 20 file TypeScript modificati con zero avvisi. Diagnostica sintattica e semantica mirata tramite API TypeScript sugli stessi 20 file senza errori. Controllo globale non concluso per memoria e durata. Rieseguire in CI prima del via libera.
- node scripts/ce-subappalti/prova.mjs e node scripts/ce-subappalti/quote.mjs su PostgreSQL in memoria con PGlite. Tabelle minime e funzioni di permesso simulate. Verificati lettore, scrittura consentita, utente bloccato, altra azienda, duplicati e immutabilità. Il cluster PostgreSQL 17 nativo non si è avviato per il limite di memoria condivisa.
- Dopo build locale, node scripts/ce-subappalti/interfaccia.mjs apre il componente in Chromium offline con dati e salvataggio simulati. Verificati 1.440 e 390 px, importi, documenti, seconda versione, chiusura e larghezza del dialogo. Mancano accesso e persistenza da applicazione completa.

## Migrazioni e rientro

In un futuro ambiente isolato applicare prima 20291224110000_subappalto_confronti.sql e 20291224111000_quote_commessa_righe.sql. La prima introduce lo storico con RLS e chiave contratto/versione. La seconda introduce una funzione con i diritti del chiamante. Rigenerare i tipi Supabase e validare le policy effettive prima del frontend. Il client richiede entrambe le migrazioni. Per rientrare ripristinare il frontend precedente e disabilitare le nuove scritture conservando tabella e versioni. Nessun aggiornamento massivo dei documenti precedenti.
