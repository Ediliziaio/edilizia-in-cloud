# Simulazioni locali delle automazioni operative

Tutto qui gira sul Mac, senza toccare il database online e senza spedire niente.

## 1. Eventi del database (bozza `20291219100000_automazioni_eventi_operativi.sql`)

`simula-eventi-operativi.mjs` carica la bozza in un Postgres di prova (PGlite, in
memoria) con uno schema ridotto e fa 53 prove: ferie, appuntamenti senza contatto,
rapportini, varianti, misure, collaudo, mezzi, lavorazioni in ritardo, più la prova
che un errore nell'evento non blocca il salvataggio.

```bash
mkdir -p /tmp/sim-pg && cd /tmp/sim-pg && bun add @electric-sql/pglite
```

```bash
PGLITE_DIR=/tmp/sim-pg bun docs/automazioni/simulazioni/simula-eventi-operativi.mjs
```

Esito del 18/12/2026: 53 riuscite, 0 fallite.

**Cosa prova:** che le funzioni compilano e si possono riapplicare; quando l'evento
parte e quando no; cosa c'è nel dato (niente costi, niente importi, niente malattia);
che le funzioni nuove non sono chiamabili dal browser.

**Cosa NON prova:** lo schema vero (qui ci sono solo le colonne che la bozza legge,
copiate da `src/integrations/supabase/types.ts`); i trigger già presenti sulle stesse
tabelle; le regole di accesso; il motore che consuma gli eventi. Prima di applicare
la bozza va provata sul database vero dentro una transazione annullata.

## 2. Catalogo, filtri ed eventi delle scadenze

```bash
node_modules/.bin/vitest run src/test/logic/automationEventiOperativi.test.ts
```

```bash
node_modules/.bin/vitest run src/test/logic/automationCatalog.test.ts
```

Il primo (17 prove) controlla gli eventi delle scadenze di azienda, sicurezza e
mezzi, i filtri, e che bozza SQL, mappa e voci di catalogo in attesa si incastrino.
Il secondo è la guardia già esistente «niente trigger di cartone».
