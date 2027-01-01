# Prova locale: più ditte sulla stessa lavorazione

Da questa checkout:

```sh
npx vite --config dev/multi-subappaltatori/vite.config.ts
```

Aprire http://127.0.0.1:5188/dev/multi-subappaltatori/index.html.

La pagina usa i componenti effettivi `AffidaVociDialog` e `LavorazioniAffidateDialog`. Le chiamate sono indirizzate solo al PostgreSQL locale (PGlite), persistito in `.database/`. Nessun dato aziendale e nessun invio di documenti. Le tre ditte e la voce Ponteggi sono inventate.

La fixture SQL riproduce le funzioni di affidamento, modifica, contratto e variante lette dallo schema corrente, con dati e autorizzazioni locali. Il test non sostituisce la verifica dei wrapper commerciali e dell'intero schema in staging prima di pubblicare. La bozza `schema.sql` modifica i corpi interni conservando firme, autorizzazioni e security mode; non sostituisce i wrapper pubblici. La versione idempotente è stata applicata con MCP e allineata al file `supabase/migrations/20290901560000_subappalto_attivita_distinte.sql`, seguendo `CLAUDE.md`.

```sh
node dev/multi-subappaltatori/database.test.mjs
NODE_OPTIONS=--max-old-space-size=6144 npx tsc --noEmit -p tsconfig.multi-subappaltatori.json
npx vitest run src/test/ui/affidaVociDialog.test.tsx src/test/ui/multiSubappaltatoriContratto.test.tsx src/test/ui/subappaltoRichieste.test.tsx src/test/ui/contrattiSubappaltoCommessa.test.tsx src/test/logic/multiSubappaltatori.test.ts src/test/logic/affidamentiCommessa.test.ts src/test/logic/contrattoDaAffidamenti.test.ts src/test/logic/affidaEContratto.test.ts src/test/logic/richiesteDaLavorazioni.test.ts --maxWorkers=2
```

Le quote con attività vuota mantengono la ripartizione storica per quantità. Le attività nominate possono sovrapporsi sulla stessa quantità della voce; all'interno di una stessa attività la somma delle quote non può superarla. La normalizzazione ignora maiuscole e spazi ripetuti. Il prezzo dell'intera voce a listino non viene attribuito automaticamente a una singola attività. L'importo acquisito resta unico; nessuna distribuzione automatica del ricavo o dei materiali tra attività.

Il controllo TypeScript globale (`tsconfig.app.json`) ha esaurito il limite di 12 GB durante questa sessione: non è un controllo superato. Per la verifica circoscritta usare la configurazione riportata sopra.

## Collaudo di assegnazioni e SAL

- `collaudo.html` — finestra «Assegna lavorazioni» (`?dati=grande`: 100 fasi e oltre 1.000 ditte).
  Con `?vista=voce` si apre «Organizza il lavoro» su una voce sola, con l'assegnazione dalla sua riga.
- `collaudo-sal.html` — la pagina vera della ditta con le funzioni SQL vere dei SAL (`?contratto=…`, `?senza=canViewCosts`).
- `node dev/multi-subappaltatori/affidaRighe.test.mjs` e `sal.test.mjs` — casi B–E, permessi, doppi invii (PGlite).
- `node dev/multi-subappaltatori/concorrenza.test.mjs` — caso F con più sessioni vere; serve PostgreSQL 17 (`PG_BIN` per un'altra cartella).

Dati sintetici in memoria: nessun collegamento a Supabase. Tabelle ridotte alle colonne usate; la contabilizzazione delle fatture è simulata.
