# Prove indipendenti del conto economico

Portate nel progetto dall'audit del 21/12/2026 (P02 e P03). Gli importi sono inventati e gli
attesi non vengono dalle funzioni provate: sono scritti a mano, oppure ricalcolati giorno per
giorno dentro lo script. Non serve nessun database.

```bash
npm run test:conto
```

```bash
npm run test:conto -- --json docs/prove-conto-esito.json
```

Il primo elenca le 29 prove con il loro esito; il secondo salva anche il risultato.
`docs/prove-conto-esito.json` è quello del 22/12/2026.

## Come si legge

| Esito | Significato |
|---|---|
| OK | Il calcolo coincide con l'atteso |
| DICHIARATA | Difetto noto, con anomalia e lotto. Non blocca il comando |
| DA TOGLIERE | Era dichiarata e ora passa: si cancella la riga da `DICHIARATE`, nello script |
| KO | Difetto nuovo, oppure una dichiarata che sbaglia in modo diverso. Il comando esce con 1 |

## Dichiarate al 22/12/2026

| Prova | Cosa succede | Anomalia | Lotto |
|---|---|---|---|
| `STR-singola-spesa` | 18 spese su 180 con più di 1 centesimo di scarto; i totali quadrano | A09 | 5 |
| `STR-variabile`, `STR-una-tantum` | Costi generali esclusi dalla struttura senza dirlo | A07 | 5 |
| `STR-storno` | Uno storno sull'affitto vale zero | A08 | 5 |
| `PREV-budget-esaurito` | Budget finito al 20% dei lavori: la stima risulta completa | A05 | 1 |
| `FASI-contratto-zero` | Nessun avviso se il contratto è a zero | A11 | 2 |
| `QUOTE-oltre-100` | La formula accetta 60% + 60%. Il database no: `costo_ripartizione_valida` rifiuta la riga | – | – |

## Prove nel database

Servono un Postgres locale con lo schema del progetto e i dati fittizi del laboratorio
(utente `ce22-admin@example.invalid`). Mai in produzione.

| File in `scripts/ce-subappalti/` | Cosa fa |
|---|---|
| `fattura-due-strade.sql` | TD08 come TD04, stessa fattura contata una volta, `anon` senza privilegi. Annulla tutto alla fine |
| `ritorno-20291231150700.sql` | Rimette le definizioni e i permessi di prima della migrazione |

Le stesse regole girano nella CI, su PGlite, con `src/test/logic/fatturaDueStradeSql.test.ts`.

## Test del lotto dentro `test:critical`

```bash
npx vitest run --maxWorkers=1 src/test/logic/faseVendutoSoloConImporti.test.ts src/test/logic/salSoloConPermesso.test.ts src/test/ui/orderSalSeparation.test.tsx src/test/ui/settingsFornitoriPulita.test.tsx src/test/ui/orderDemoUsability.test.tsx src/test/logic/impegniFatturaDueStrade.test.tsx src/test/logic/fatturaDueStradeSql.test.ts
```

Per conservare il risultato: `--reporter=json --outputFile=<file>`.
