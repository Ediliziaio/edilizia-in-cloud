# Edilizia in Cloud

Gestionale cloud per imprese edili italiane.

**Stack:** React 18 · TypeScript · Vite · Supabase · Tailwind · shadcn/ui · Capacitor (iOS/Android)

## Documentazione

| Documento | Cosa contiene |
|---|---|
| `ARCHITECTURE.md` | stack, routing, database, edge function, moduli |
| `INSTALLATION.md` | installazione e build da zero, con i tempi misurati |
| `DEPLOYMENT.md` | come si pubblica frontend, edge function, migrazioni e app |
| `LICENSE` | titolarità: software proprietario, tutti i diritti riservati, nessuna licenza concessa |
| `SECURITY.md` | segreti, RLS, permessi per colonna, guardiani, backup |
| `THIRD_PARTY_NOTICES.md` | licenze dei 1.239 componenti npm e dei 46 non npm, coi tredici casi non banali |
| `docs/sbom.json` | distinta dei componenti (CycloneDX 1.5), rigenerabile con `node scripts/genera-sbom.mjs` |
| `docs/integrazioni-esterne.md` | i ventidue servizi esterni e quanto pesano |
| `docs/provenienza-del-codice.md` | storia, autori, strumenti usati e dismessi |
| `.mailmap` | le quattordici identità Git dell'autore ricondotte a una, senza riscrivere la storia |
| `docs/distacco-overthemol.md` | l'indirizzo della vecchia società: dov'è attaccato, cosa si rompe, in che ordine staccarlo |
| `docs/perizia/dichiarazione-domus-group.md` | la dichiarazione della società che non ha diritti sul software, in bozza |
| `docs/riferimenti-domus-group.md` | Domus Group S.r.l. nei documenti pubblici: dove compare, cosa dichiara, cosa comporta per il deposito |
| `docs/runner-self-hosted.md` | il runner CI proprio: cosa pretende, cosa non ci gira, in che ordine si accende |
| `docs/perizia-documenti-richiesti.md` | i documenti per la perizia di conferimento, punto per punto, con gli allegati misurati in `docs/perizia/` |
| `CLAUDE.md` | note operative: le trappole già pagate una volta |

## Sviluppo locale

```bash
bun install --frozen-lockfile   # il lockfile è bun.lock, non package-lock.json
cp .env.example .env            # popolare le tre chiavi VITE_SUPABASE_*
npm run dev                     # http://localhost:5173
```

Procedura completa, build compresa, in `INSTALLATION.md`.

## Test

```bash
npm run test            # vitest
npm run test:e2e        # playwright
npx tsc --noEmit        # type check
```

## Deploy

Frontend deployato su Cloudflare Pages. Edge functions Supabase deploy via:

```bash
npx supabase functions deploy <nome> --project-ref rsbrguhkodgnqfomrevo
```

Mobile build (Capacitor):

```bash
npm run mobile:build && npm run mobile:sync
npx cap open ios       # o android
```

## Struttura

- `src/pages/azienda/*`       — area aziendale
- `src/pages/admin/*`         — pannello SuperAdmin
- `src/pages/campo/*`         — portale operai/cantiere
- `src/pages/tecnico/*`       — portale tecnici di servizio
- `src/pages/cliente/*`       — portale cliente finale
- `src/pages/partner/*`       — portale referral partner
- `src/pages/venditore/*`     — portale venditori
- `supabase/functions/*`      — edge functions Deno
- `supabase/migrations/*`     — DDL versionato

## Convenzioni

- Zero TypeScript `any`
- Mai `select('*')`
- RLS obbligatoria su ogni tabella
- UX in italiano (toast, errori, empty states)
- Skeleton loaders su tutte le query

## Licenza

© 2026 Andriciuc Florin Ovidiu. Software proprietario, tutti i diritti
riservati. Il testo della licenza è in [`LICENSE`](LICENSE).
