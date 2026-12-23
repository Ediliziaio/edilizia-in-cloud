# L'anteprima Cloudflare dei rami è rossa dal 01/12/2026 — causa e decisione

## Il sintomo

Dal 01/12/2026 il check «Cloudflare Pages» è **rosso su ogni PR** e **verde su
`main`**. Nessuno è stato bloccato, perché quel check non è fra i controlli
obbligatori del ruleset di `main` (28161884): PR #289 è stata unita rossa.

## Quando ha smesso di funzionare

| PR | check | nota |
|----|-------|------|
| #288 (`e8999385`) | **pass** | creata 01/12 19:20 UTC |
| #289 (`98c14c8c5`) | fail | unita comunque alle 22:22 UTC |
| #290, #291 | fail | rami nati da `main` dopo quel merge |

Primo deploy di anteprima rosso: `b1016f7f-fa77-4d70-ba38-604f52f0e04f`, commit
`b3695a70e`, 01/12 21:49 UTC.

La modifica che rompe è `46647d8ef` (01/12 17:58 UTC, ramo
`codex/whatsapp-locale-multitenant-20261201`): `npm run build` e
`npm run build:seo` non chiamano più `vite build`, ma
`npm run build:bundle` → `node scripts/build-memory/bundle.mjs`. È arrivata su
`main` col merge di #289, quindi da lì **ogni ramo** la eredita.

## La causa, dal log di build Cloudflare

Deploy `7a3072d4-9bdb-49c7-9bee-046588371220` (PR #291, 02/12 10:24 UTC):

```
Detected the following tools from environment: bun@1.4.4, nodejs@22.23.4
Executing user command: npm run build:seo
[build] Bun 1.4.4 --smol; Vite completo, nessuna route esclusa
[build] Limite RSS albero processi: 8192 MiB; riserva disco: 1536 MiB
…
[build] Limite memoria del processo di build superato: arresto controllato
        (RSS 8233/8192 MiB; disco 46025/1536 MiB)
Build non completata (codice 1: Limite memoria del processo di build superato)
Failed: build command exited with code: 1
```

Non è il runtime (bun 1.4.4 c'è) e non è il disco (46 GB liberi contro 1,5 GB
richiesti). È la **guardia di memoria del launcher nuovo**, che si ferma a
8192 MiB di RSS sommato sull'albero dei processi: superati di **41 MiB**, lo
0,5%, e per di più ancora in fase `transforming`, non al picco.

Il margine non c'è per costruzione: il collaudo del progetto
(`docs/whatsapp-locale-collaudo-finale-20261201.md`) registra un picco locale di
7,39 GiB «con margine fino a 8 GiB», e sul runner CI da 16 GB la stessa pipeline
ha dovuto passare a Node con heap 12 GiB e guardia 14 GiB (`98c14c8c5`), perché
«Bun Linux exceeded 12 GiB RSS». Su Pages girava con 8 GiB e Bun.

## Perché `main` è verde — non è la build che funziona

Dal log di `pages-stato` (run 46762192303):

- `automaticProductionDeploys: false`. L'autobuild di produzione è stato
  **spento** il 01/12 fra le 22:17 e le 22:27 UTC, dal workflow
  `pages-stato.yml` con `verified_publisher_only=true`.
- Il deploy di produzione `22110664…` (`0da643570`) ha `build=idle`,
  `deploy=success`: non è una build, è il **caricamento diretto** del job CI
  «Deploy verified frontend artifact» (`wrangler pages deploy dist`,
  `cb4f090ff`/`cb3034768`).
- Controprova: il deploy di produzione di `32bc99fbd` alle 21:58 UTC (`main`,
  ancora senza `build:bundle`) ha `build=success` su Cloudflare **nello stesso
  minuto** in cui l'anteprima del codice nuovo falliva.

Quindi su `main` Cloudflare non compila più niente: il verde è un upload.
L'anteprima dei rami è l'unico posto dove Cloudflare compila ancora.

## Decisione: le anteprime si spengono

L'anteprima è l'ultimo resto della vecchia strada, e non ha più un lavoro:

1. **Non prova ciò che va online.** Da #289 la produzione è l'artefatto
   verificato dalla CI. L'anteprima compila con un'altra catena (Bun `--smol`,
   Tailwind in un processo figlio) e perfino con un altro comando
   (`npm run build:seo` contro `npm run build`): anche verde, non direbbe nulla
   sul bundle pubblicato.
2. **Non si può alzare la guardia e stare tranquilli.** Cloudflare non
   documenta la RAM del container di build; il log dice solo che a 8233 MiB il
   kernel non aveva ancora ucciso nessuno. Alzare `BUILD_MAX_RSS_MB`
   dall'ambiente del progetto Pages significa tirare a indovinare contro un
   tetto invisibile, su una build che è già sopra la soglia a metà strada.
3. **Pubblicare le anteprime dalla CI costerebbe il principio.** Il job
   `deploy-frontend` è chiuso a `refs/heads/main` apposta: «No PR/tag or
   failed/skipped gate can publish». Un job gemello sulle PR rimetterebbe il
   token Cloudflare di account nelle mani di qualsiasi ramo.

Un controllo sempre rosso non protegge niente: o torna a dire qualcosa, o
sparisce. Qui sparisce.

**Da fare nella dashboard Cloudflare** (progetto Pages `edilizia-in-cloud` →
Settings → Builds & deployments → Branch control): mettere le *Preview branches*
su **None**. Da lì l'integrazione git non compila più nulla — produzione già
spenta il 01/12 — e il check «Cloudflare Pages» non compare più sulle PR.

Se un domani servisse di nuovo vedere un ramo online, la strada giusta non è
riaccendere la build di Cloudflare, ma caricare l'artefatto già verificato con
`wrangler pages deploy dist --branch <ramo>` da un workflow lanciato a mano su
`main` (`workflow_dispatch`), non da un trigger di PR.
