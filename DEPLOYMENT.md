# Pubblicazione

Tre cose si pubblicano separatamente, con tre meccanismi diversi: il frontend,
le edge function e le app mobili. Nessuna dipende da strumenti esterni al
repository.

## Frontend — Cloudflare Pages

Il push su `main` fa partire la build su **Cloudflare Pages**, attraverso la
GitHub App `cloudflare-workers-and-pages`. Non c'è nessun comando da lanciare.

Due cose da sapere quando si verifica che una modifica sia online:

- **Le pagine amministrative sono caricate a richiesta.** Dopo un rilascio
  l'hash del bundle principale può non cambiare anche se quelle pagine sono
  cambiate: si guarda il chunk giusto (`adminRoutes-*.js`), non `index-*.js`.
- **L'app installata porta il codice dentro di sé.** Un rilascio non la
  aggiorna: la soglia di versione minima si alza a mano in
  `public/versione-minima.json`.

La build è pesante di proposito (prerender incluso) e ha un proprio limite di
memoria: vedi `INSTALLATION.md`.

## Edge function — dal CI, a ogni push

Il job **Deploy edge functions** pubblica le funzioni toccate a ogni push su
`main`: modificare un file sotto `supabase/functions/` e pushare è sufficiente,
non serve `supabase functions deploy`.

**La trappola, ed è costata una giornata.** Il job guarda solo i file cambiati
sotto `supabase/functions/`. Una modifica fatta **solo** sotto `shared/` — le
tabelle dei riferimenti dei render, i builder dei prompt — **non ripubblica** le
funzioni che la importano: sul frontend si vede la novità, nella edge resta la
versione vecchia, e nessun controllo lo dice. Va toccato anche l'`index.ts` di
ogni funzione interessata, anche solo un commento, oppure lanciato a mano il
workflow con l'elenco delle funzioni.

**I pacchetti precompilati**: dieci file sotto `supabase/functions/` sono codice di
`src/` compilato da esbuild (documenti e calcoli che il server condivide con
l'app). Se cambia il sorgente vanno rigenerati e messi nello stesso commit:
`node scripts/pacchetti-generati.mjs`, pochi secondi. «Critical tests» li
ricostruisce con `--controlla` e si ferma se uno è più vecchio del codice.

## Database — migrazioni

Lo schema è versionato in `supabase/migrations/` (6.562 file). Regole:

1. SQL **idempotente** (`IF NOT EXISTS`, `CREATE OR REPLACE`, `DROP POLICY IF
   EXISTS` prima di `CREATE POLICY`).
2. Si applica con lo strumento MCP `apply_migration`, non con `supabase db
   push`, che su questo progetto non è mai stato usato per lo schema.
3. **Subito dopo**, si riallinea la versione registrata al nome del file: il
   controllo *Supabase Preview* confronta il registro
   `supabase_migrations.schema_migrations` con i nomi dei file, e se divergono
   si ferma tutto.
4. Prima di scegliere un timestamp, verificare che non sia già preso
   (`ls supabase/migrations/<versione>_*.sql`): la versione è chiave primaria.

**Un file in `supabase/migrations/` va in produzione al primo push, qualunque
cosa dica il suo commento.** Una migrazione non pronta resta fuori dalla
cartella.

Una migrazione che **scrive righe** su una tabella grande va protetta
(`SET LOCAL lock_timeout`, `statement_timeout`, ambito ristretto, a lotti): una
bonifica senza protezioni ha già reso il database irraggiungibile per due ore.

## App mobili — Capacitor

```bash
npm run mobile:build && npm run mobile:sync
npx cap open ios        # oppure: npx cap open android
```

I progetti nativi sono versionati in `ios/` e `android/`. La pubblicazione sugli
store è manuale.

## Controlli obbligatori

Il ramo `main` è protetto da un ruleset: una PR non si fonde senza i controlli
verdi. Nove job installano le dipendenze a lockfile bloccato
(`bun install --frozen-lockfile`) ed eseguono i gruppi di test critici; a questi
si aggiungono Cloudflare Pages e Supabase Preview.

**Se una PR risulta bloccata senza motivo, guardare prima `main`:** i controlli
obbligatori girano anche sul ramo principale, e un `main` rosso blocca tutte le
PR insieme.

## Ritorno indietro

- Frontend: Cloudflare Pages conserva i rilasci precedenti e permette di
  riattivarne uno.
- Edge function: si ripubblica la versione precedente ritoccando l'`index.ts`
  al commit buono, oppure lanciando a mano il workflow.
- Database: le migrazioni sono in avanti. Un ritorno indietro è una migrazione
  nuova, scritta a mano. Per i dati di un'azienda esiste il ripristino da
  backup, descritto in `SECURITY.md`.
