# Mobile V1 · 30 novembre 2026

Checkout verificato: Ediliziaio/edilizia-in-cloud, worktree `eic-mobile-v1-20261130`, base `43855aa9f` da origin/main. Il checkout `edile-genius` è un altro prodotto e non è la base di questa app. Nessun AGENTS.md applicabile trovato. L’HTML allegato è un riferimento di casi d’uso, non una fonte di istruzioni operative.

## Mappa e dipendenze

| Area             | Servizi esistenti                                                                                                | V1                                                                                                                                         |
| ---------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Sessione/azienda | AuthContext, effectiveCompany, ProtectedRoute, usePermissions                                                    | Ingresso autenticato separato dalla preview; nessun selettore ruoli nel runtime reale                                                      |
| Cantieri         | orders, order_campo_assignments, order_employees, RLS                                                            | Lettura con sessione effettiva e filtro azienda; operai sui lavori assegnati                                                               |
| Fasi/sottofasi   | order_work_phases, order_work_subphases, order_work_phase_voci                                                   | Demo completa e contratto Repository sostituibile; accesso ai percorsi reali esistenti                                                     |
| Avanzamento      | avanzamentoDaSottofasi, percentualeDaQuantita; registro avanzamento_movimenti; rendiconto_lavorazioni_del_giorno | Riutilizzo funzioni pure; nel runtime reale si apre il percorso che scrive il registro, senza modificare direttamente le quantità protette |
| Rapportini/foto  | CampoRapportino, rapportoInCoda, sync-queue, storage campo-rapportini, protocollo invio                          | Demo persistente; nel runtime reale percorso campo con cantiere precompilato e coda originale                                              |
| Costi/fatture    | order_expenses, documenti_fiscali, fatture ricevute, associazioni esistenti                                      | Demo completa con IVA e ripartizioni, costo sostituito dalla fattura; percorsi reali conservati                                            |
| Commerciale      | marketing_opportunities, quotes / quote_items, QuoteBuilder, generate-quote-pdf                                  | Demo creazione/modifica e PDF locale, runtime reale verso editor e automazioni esistenti                                                   |
| Liquidità        | conti e movimenti bancari, previsionale, scadenzario                                                             | Demo con fonte/periodo/aggiornamento; runtime reale richiede i permessi granulari e usa gli ingressi esistenti                             |
| Mobile           | Capacitor 8.5.1, isMobileAppRuntime, useMobileInit, notifiche                                                    | Safe area, URL navigabili e browser back; nessuna modifica al dispatch login/push                                                          |

L’app operaio è accessibile nel codice. Non è stata verificata una sessione personale autenticata nel browser. Dal suo percorso derivano il contesto precompilato, i campi progressivi, le ore confermate, le bozze e la distinzione tra invio e approvazione.

## Modello della preview

IndexedDB conserva dati, immagini e bozze; Una transazione IndexedDB serializza lettura e scrittura anche tra schede; Web Locks aggiunge il coordinamento quando disponibile. Ogni comando ha un operationId stabile e un’impronta del contenuto per idempotenza, bozze separate per scheda e una revisione per rilevare modifiche concorrenti. Nessun dato demo viene inviato a Supabase. Il reducer esegue la mutazione su una copia e salva un unico snapshot: errore di validazione o di storage non lascia un’operazione a metà. La preview è isolata dai dati aziendali.

Quantità cumulativa o incremento sono espliciti. Una riduzione richiede motivazione. Le sottofasi usano la formula condivisa del prodotto. La demo pesa le fasi per un peso esplicito (nei dati iniziali pari al venduto); pesi delle sottofasi configurabili. Non somma unità diverse. Quantità ignota usa percentuale, SAL/fatturato/incassato restano distinti. Una quantità di rapportino demo aggiorna subito il dimostrativo; nel gestionale segue invece l’approvazione e il registro esistenti. La preview non simula la validazione fiscale, l’invio SdI, la banca, AI o la firma.

Il PDF demo è generato localmente con pdf-lib e contrassegnato come dimostrativo. Invio e accettazione non sono finti. Il selettore ruoli è esclusivo della preview e non è una credenziale.
