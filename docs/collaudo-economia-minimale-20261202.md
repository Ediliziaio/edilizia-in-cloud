# Economia del preventivo: semplificazione locale

Intervento del 2 dicembre 2026 sul branch `codex/collaudo-preventivi-locale-20261201`. Solo localhost, nessuna preview, pubblicazione o push. Modifiche precedenti conservate.

**Verdetto: collaudo superato per il perimetro di presentazione Economia.**

## Risultato

Riepilogo compatto di imponibile, IVA e totale, con importi parziali espliciti. Se nessuna lavorazione ha un prezzo valido compaiono trattini; il prezzo zero esplicitamente confermato rimane zero. Dettagli capitoli, sconto/IVA, ritenute, condizioni e flusso di cassa sono richiudibili. Azioni dirette per completare prezzi e aprire l’analisi autorizzata. Calcoli, conferma della sostituzione delle rate e isolamento dei costi privati preservati.

## Copertura

| Flusso | Ambiente e ruolo | Prova | Esito |
|---|---|---|---|
| Due lavorazioni senza prezzo | Locale Demo Azienda 2, admin | Browser: riepilogo con trattini, avviso e collegamento al Computo | Superato |
| Analisi costi diretta | Locale Demo Azienda 2, admin | Browser: apre analisi delle due lavorazioni corrette | Superato |
| Dettaglio capitoli | Locale Demo Azienda 2, admin | Browser: apertura mostra importo mancante come trattino | Superato |
| Bagno completo | Locale, dati inventati, 8 voci | Browser e audit persistito: ricavo 6890, costi 4360, margine 2530, IVA 1515.80, totale 8405.80 | Superato |
| Pagamenti bagno | Locale, dati inventati | Browser: piano 30/40/30, rate 2521.74 + 3362.32 + 2521.74 = 8405.80 | Superato |
| Appartamento completo | Locale, dati inventati, 10 voci | Audit persistito: ricavo 23340, costi 14490, margine 8850, IVA 5134.80, totale 28474.80 | Superato |
| Missing, zero esplicito, parziale, IVA invalida, permessi, rate personalizzate | Test componenti e revisione indipendente | Cinque nuovi test e suite finanziaria esistente | Superato |

## Problemi e correzioni

| Gravità | Difetto | Causa | Correzione e retest |
|---|---|---|---|
| Media | Spazio inutilizzato centrale | Colonna capitoli affiancata a impostazioni più alte | Layout verticale compatto, dettagli chiusi; browser verificato |
| Media | Zero ripetuto quando tutti i prezzi mancano | Riepilogo IVA e banner generico senza distinzione missing/zero | Unico riepilogo progressivo e test espliciti |
| Bassa | Errore IVA nascosto se mancano anche prezzi | Precedenza del testo missing e impostazioni chiuse | Entrambi gli avvisi nello stesso riepilogo; test e seconda revisione |

## Performance

| Flusso | Prima | Dopo | Condizioni |
|---|---|---|---|
| Computo → Economia | 457, 457, 409 ms; mediana 457 | 384, 380, 373 ms; mediana 380 | Tre campioni browser, stessa bozza23, cache calda, include automazione e lettura AX. Non misura il solo rendering né prova una causa prestazionale |

Primo caricamento dopo riavvio Vite bloccato dal bootstrap locale durante i controlli; recuperato con ricaricamento senza cancellare autenticazione. Verifica finale e dettagli dei controlli registrati a conclusione.

## Revisione

Un agente esecutore e un revisore indipendente, entrambi con modello ereditato dalla sessione (nessun override), come richiesto dal documento di coordinamento. Revisione statica dei tre componenti, calcoli delegati al modello esistente, hook privato montato solo nel ramo autorizzato. Rilievo IVA corretto e riesaminato. Token e costi non esposti dagli strumenti.

Prezzi e clienti di collaudo sono inventati; questo intervento verifica presentazione e calcoli, non certifica prezzi di mercato né disponibilità dello storico completo nel database QA.

## Controlli finali

- Browser finale: bozza23 senza prezzi, bagno96 completo con piano30/40/30 salvato, appartamento97 completo con margini14490/8850 e37.9%.
- Mobile reale con override390×844: document.scrollWidth390, riepilogo342, nessun overflow orizzontale; override ripristinato.
- TypeScript: `tsc --noEmit -p work/preventivi-completamento-20261201/tsconfig-consegna-finale.json`, exit0; configurazione circoscritta a207file espliciti e loro dipendenze, non tutto il repository.
- Test: prima esecuzione268/270, due assert precedenti aggiornate per nuova presentazione; riesecuzione29/29 (24editor+5nuovi), più conferma singola IVA. Totale271casi unici coperti nelle esecuzioni combinate. Report in `work/preventivi-simulazioni-20261202/test-economia-minimale*.json`.
- Revisione indipendente: rilievo IVA chiuso dopo correzione; nessun difetto bloccante/alto aperto.
- Audit indipendente dei dati persistiti ripetuto a fine intervento, exit0, prezzi/costi privati separati.
- Nessuna nuova chiamata AI: scenari inventati già generati nel collaudo precedente e qui riutilizzati. Nessuna build completa ripetuta per il solo intervento UI.
