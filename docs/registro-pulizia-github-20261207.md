# Registro della pulizia di GitHub — 07/12/2026

Blocco B del piano di conferimento (`docs/piano-conferimento-siae.md`). Questo
file esiste perché una cancellazione va documentata: ogni riga qui sotto porta
lo SHA del commit in cima al ramo, e un ramo si riporta in vita con

```bash
git push origin <sha>:refs/heads/<nome>
```

finché GitHub conserva l'oggetto (settimane, non per sempre). Se un ramo serve
davvero, si recupera subito.

## Prima e dopo

| | Prima | Dopo |
|---|---:|---:|
| Rami remoti | 328 | 114 |
| Tag | 151 | 12 |

Nessun ramo con una PR aperta è stato toccato (13), né `main`, né i due rami di
lavoro in corso. Restano 99 rami con commit che non sono in `main` e vanno
decisi uno per uno: non li ho cancellati.

## Come ho deciso cosa era sicuro

Due criteri, entrambi verificati ramo per ramo al momento della cancellazione:

1. **147 rami** erano antenati di `origin/main` (`git merge-base --is-ancestor`):
   il contenuto è in main per costruzione.
2. **67 rami** non lo erano, ma `git cherry origin/main <ramo>` non restituiva
   nessuna riga `+`: ogni loro commit ha già un equivalente in main per
   patch-id. È l'effetto dei rilasci a squash, e il solo criterio «merged»
   avrebbe tenuto in vita 67 rami inutili.

## Tag

Cancellati **139 tag `verify-*`**, prodotti dai collaudi automatici.

**Conservati i 12 tag veri**, che sono la storia delle versioni e servono alla
perizia: `v1.1.0` … `v1.9.0` (5–6 aprile 2026), `pre-p2-sprint` (23/04/2026),
`pre-admin-restructure` (09/05/2026), `gare-demo-2-collaudo-macos-20261124`.

## App Lovable revoccata

Il 07/12/2026 la connessione con Lovable è stata chiusa in due punti, perché
erano due:

1. **L'installazione** (`lovable.dev`, id 110830365, installata il 18/02/2026):
   aveva accesso **in scrittura a codice, amministrazione e workflow di tutti i
   41 repository dell'account**, non solo di questo. Disinstallata.
2. **L'autorizzazione OAuth** della stessa app («Verify your GitHub identity»,
   «Act on your behalf»), che sopravvive alla disinstallazione e che infatti
   risultava usata «entro le ultime 2 settimane». Revocata.

Verificato dopo: `lovable.dev` non compare né fra le app installate né fra
quelle autorizzate. Webhook e deploy key del repository erano già a zero.
Intatte le app che servono: Cloudflare Workers and Pages, Supabase, Codex,
Claude, Vercel, Xcode Cloud.

Conseguenza da sapere: la revoca valeva per l'account, quindi anche per gli
altri 40 repository. Se un sito editoriale si modifica ancora da Lovable, da
lì va riconnesso — si reinstalla in un clic e non si perde nulla.

## Scheda del repository

Compilati descrizione, sito (`https://www.ediliziaincloud.com`) e dieci
argomenti; disattivato Projects, che era acceso e vuoto. Wiki era già spento.

## Rami cancellati

- `boundary-non-nasconde-app` — `0b747bed657a1fa3759811084f4b425e008720c5` (squash)
- `caricamento-senza-purga-a-ogni-ricarica` — `5353c8a00343a7aed50fb0cd5d209a67f0fe5b8d` (squash)
- `chore/cleanup-readme-dipendente` — `9e8042edc65bb302560fb85487e64cd76e171250` (merged)
- `claude/importa-voci` — `62a753378964fdf44d6d276a90e436c7de347557` (squash)
- `claude/intelligent-goldberg-3u7s6d` — `2ab857f99764e6b1d4e5d2b010529ad3e8e8ad3d` (merged)
- `claude/silvio-chat-pulita` — `b12f76a2232a24a0cab4300755c91d9217b2ea12` (squash)
- `claude/tesoreria-bonifici-cassa` — `103c637202c74bbfd37b481380f70483188a25f5` (merged)
- `cloudflare-routes` — `bfdd740fb0610fb53e645f817a9836610293a63b` (squash)
- `codex/allinea-storico-supabase-20261106` — `ba5e0b904aee82ad574126cde5d33bafa94f00b8` (squash)
- `codex/allineamento-confronti-20261111` — `6c65d9965c1c95c9c631da483ca0119c896a5147` (merged)
- `codex/allineamento-logo-documenti-20261120` — `71e5d73ad5c48192e277b8cfaf9ca9aaf527e5ad` (merged)
- `codex/audit-caricamenti-20261203` — `3e98917f1154cf983ace5c3c491181ab9feb950c` (merged)
- `codex/audit-contabilita-storica-20261205` — `59591140ce9626f0d6954b23091210b2e13d9f57` (merged)
- `codex/automation-loading-context-20261111` — `bcdd2944761700d02b7e2e3bfa37e5b45efe88b3` (squash)
- `codex/avvisi-commesse-20261119` — `751b8a2eeddf6ac55716aa54c5749cd3d722a6aa` (squash)
- `codex/banche-cassa-20261119` — `a49f93d82d45d07e8defab722d367516d7ff1bb7` (squash)
- `codex/best-infissi-avvisi-catalogo` — `23dc7e39dc42cc1871b04f7441e36becf558010d` (squash)
- `codex/best-infissi-linee-prima` — `ed81bc4b271f78cd8b5ca5ccf8cf49accfca1a10` (merged)
- `codex/blocchi-demo2-20261203` — `a82c299f69bf1ed3dec2153df3145ed99a35f976` (merged)
- `codex/bozza-prelievo-persistente-operaio-20261121` — `29c318045752d4b5c45352eb97161e895697bc11` (squash)
- `codex/cassa-in-cloud-corrispettivi` — `1e4783b3ea4d3267d049f939fbeaa9f702153561` (squash)
- `codex/chat-commessa-android-20261119` — `c0d589ffeddefe56021645eca7b3c6c919a79de3` (squash)
- `codex/chat-salute-20261119` — `dda771269107b9938f3ffdf71bc5b1f1b8b65671` (merged)
- `codex/cinque-video-prova31-20261111` — `d5586517fbf856de9a2eeef84b7dd9fdc715f3e3` (squash)
- `codex/clienti-no-auth-release` — `c5260e1d19a6767f86fe5f4964ed72708aa251e0` (merged)
- `codex/collaudo-online-rifiniture-20261106` — `1b844d685daa38622ba5b1d9e6ad77a0cffffe85` (merged)
- `codex/commercial-release-20261202` — `8f23cb6203425af8c1117abbe9359984e29b532c` (merged)
- `codex/commessa-silvio-verifica` — `c3b7c715285e1c320dfb1258b22b0bdb7d258830` (merged)
- `codex/computo-copertine-20261120` — `014a6fce4851a214c95fa49b124e25ee02032c43` (merged)
- `codex/computo-logo-produzione-20261120` — `3b7ae7e2658551091d6608d6c4ca0700ccff6a21` (merged)
- `codex/conferme-documenti-acquisti-20261111` — `52d59163d64f2c2dd38dc787305b5e752a9ecea0` (merged)
- `codex/confronto-fatture-documenti-20261111` — `503b18773dc84793ad3a7af16f0f6604089b457f` (merged)
- `codex/conto-generale-fatture-20261205` — `f6134b57ce2ae0f54e5fd28a809d46b20b70ee5a` (merged)
- `codex/ddt-arrivi-riconciliazione-20261111` — `3fe80429ffeccc15fceede3b86dda8ec4a528453` (merged)
- `codex/ddt-documenti-persistenti` — `4139e4cd12301e96a9a6ef9709732b6795051dd8` (merged)
- `codex/ddt-righe-acquisti-20261111` — `60fbfcdc0d1b6baafb087fad49037823d56d83d0` (merged)
- `codex/duplica-commesse-preventivi-locale` — `a178e67486825d62d2e041dccbf0f8ea3e4425ad` (merged)
- `codex/elenchi-operativi-20261111` — `8341b9f46cc6378fe438673afd4ed5eafd273a5c` (merged)
- `codex/etichetta-iva-mista-commessa` — `942e3c9e85ead8c02526f50d88df1118f32adc84` (squash)
- `codex/fatture-ddt-commesse-20261120` — `be3328ad1007dfddfdca60009fafa0fdeb4b545c` (squash)
- `codex/fatture-emesse-lettura-permessi-20261112` — `3dc8af02e3d826136653c08f949df0f82f01cac9` (merged)
- `codex/fatture-emesse-tabella-20261112` — `2af5f573321c5414184862f6cc62742cc672a24f` (merged)
- `codex/fatture-lettura-apertura` — `9f763af3668b480a5a58e932e86479728b7b7aff` (merged)
- `codex/fatture-pdf-sintetico-20261127` — `a6a63916a6c219bc826a24323f74ffdc63a10158` (squash)
- `codex/fatture-ricevute-saldi-20261120` — `f95f00d6615fd47939244be28b98b59d7a18182b` (squash)
- `codex/filtri-semplici-mobile-20261122` — `8e18953d1c6c34adb4b89657f53a239cbc74d806` (squash)
- `codex/finanza-live-auth-context-20261119` — `6f2fcd58d6253434adef7851956ff56201f2f751` (merged)
- `codex/fish-centralino-production-20261111` — `7236670d12b6a8e2eb636b2d5bbba3a3ebd1d32f` (merged)
- `codex/fix-accessi-sessione-20261014` — `20ff02e439d3120e259013ea79e6d743afbcfc78` (squash)
- `codex/fix-cruscotto-ux` — `ff3d0a7f3024ae6af18982a3b69bb64afe335465` (merged)
- `codex/fornitori-rate-complete-20261106` — `6be9e11c652cd87d5dd410bdcbc8996a19afce1c` (merged)
- `codex/fotovoltaico-pdf-finale-20261111` — `f706da320a7e7ac4f5e8aad9ef563139a5dff77a` (squash)
- `codex/fv-affidabilita-bollette-finanza-20261122` — `fbc5ba10e4e4c46e7a41877a3edfde0d27744995` (squash)
- `codex/fv-google-dettaglio-resiliente-20261121` — `3c70193b34bcdd49a7c408b096bb387105bd4bf9` (squash)
- `codex/fv-ocr-scansioni-20261122` — `88b641ec9673b23e83b42a12311c0074663790fe` (squash)
- `codex/fv-pdf-google-precaricamento-20261121` — `9ebea3d458c5aca9f0a2e106721141c3848b5d8b` (squash)
- `codex/fv-pdf-tetto-visibile-20261121` — `c2a92f2f951a816fa19baea3c030817f64c3253f` (squash)
- `codex/fv-ripristino-lettura-grafici-20261122` — `c44b4c2f5249298fcbfb151d17960aae6d8bd5f3` (squash)
- `codex/fv-villa-materiali-realistici-20261121` — `d6d9b6e9e0a40e87b29643f5956a545817c7c43b` (squash)
- `codex/gare-pilota-demo-2` — `2dcdd232d842ac3cd4de4084496400b3ca9f5bcb` (squash)
- `codex/integrazioni-sblocco-20261119` — `806c4831a531fe1360858db8c95a6e61b61f8d16` (merged)
- `codex/interno6-finale-20261129` — `45b2345922497d168040a1748d98899a8e7e7f27` (merged)
- `codex/lavorazioni-materiali-locale` — `e2fda90716ff3b4efe6e39c212a45d1a3bd8c267` (merged)
- `codex/lint-commesse-20261119` — `89a760cca59dff46eecac1332ff5edabcb870d35` (squash)
- `codex/listino-contabilita-fornitori-20261119` — `ccd9702c94317818f9e622510344a43a3138424a` (merged)
- `codex/magazzino-multicantiere-ubicazioni-20261122` — `03e53bef9d1da329a3aba46f968eb4ca3ca6c19e` (squash)
- `codex/magazzino-spazi-mobile-20261122` — `2bcd65d1dcd6c65f9723f49ce14e7062769a56b6` (squash)
- `codex/magazzino-storico-furgone-mobile-20261122` — `dff07e4f1978b0bf6f26c486df41abdb6bd0f689` (squash)
- `codex/mezzi-costi-confermati` — `30eb6aa4d4d017e234c422aaa817f32596f28cd4` (merged)
- `codex/mezzi-costi-coperture-distinte` — `c0af18c364f825aaa58714f3591703f965eb93f2` (merged)
- `codex/mezzi-fatture-dettaglio-quote` — `8a1a41289aeb90e1f3c8a9a099bbb481d75f63be` (merged)
- `codex/mezzi-polizze-indipendenti` — `7aacc108ba38d1e27fdaa0454bf8231db5930bbd` (merged)
- `codex/mezzi-scadenze-indipendenti` — `575becb29d50187fc9865d53cda140e5c9683c50` (merged)
- `codex/mobile-operativo-20261122` — `d2583b45eb44305648a31121d04d48e613a429c7` (squash)
- `codex/moduli-lavorazioni-multiazienda` — `a819c3bc2492ce4c469c0785713aa4597c6910da` (merged)
- `codex/ocr-audit-20261130` — `79266f7f61a53bd87c42a352709d056f965279b6` (merged)
- `codex/office-area-tasks-20261112` — `b95543e7b45fd4781b5118d0a89c1f2554075ec5` (merged)
- `codex/operaio-bolle-rapportini-20261121` — `1daba32cc5a5ff78f30ed33f2c872a6a6c3dcdc7` (squash)
- `codex/operaio-rapportini-20261121` — `e9c08bab503595e162919291fa0d19bdd974118e` (squash)
- `codex/ore-azienda-verificata` — `5f316b72455c05102b7c494062f00c6d1ffd4feb` (merged)
- `codex/ore-personale-mobile` — `3e40c52c27257b4f61c50b04d9ed41e10c6979d6` (merged)
- `codex/pagine-app-mobile-tablet-20261122` — `445ad633a9902c06ddd27e847f36a2160fff08de` (squash)
- `codex/password-automatica-nuova-azienda-20261120` — `dc6a25b8d52ba54dd1b1c8ed5af9928969dfbce6` (squash)
- `codex/pdf-editoriale-interno6-20261129` — `59379c064c91a782efadc4424519020198ca6055` (merged)
- `codex/pdf-ricevute-sintetico-20261123` — `dee669c37b64cdcafc498013e9aee28f7f0d73b3` (squash)
- `codex/permissions-release-20261112` — `73c3ee7a3e64615035578e2069485f22e3e43a9f` (merged)
- `codex/pipeline-renova-condivise-20261119` — `a19c5a56199181c27bd3c4f3cc846a8965384ad5` (merged)
- `codex/pistilli-contract-workflow` — `ad2a4a9d8fbf06d933d09329520cdb378142fd89` (merged)
- `codex/pistilli-contratto-generale-20261120` — `05d01147e3dc13d066f1fcd88b51fe9e024dcf70` (merged)
- `codex/pistilli-cost-consolidation` — `256365b7a4836b4d36aa207c44f5ed482042189d` (merged)
- `codex/planimetrie-design-arredi-20261129` — `e5a42236ec3cf811a2789de80ec7517f785fa189` (merged)
- `codex/planimetrie-integrazione-20261128` — `d1491eaccf5d34acbf9d1a09e8bc2a509c304764` (merged)
- `codex/planimetrie-modelli-render-online-20261130` — `df1e8a4cf451cbd95cba3421d37b0b9a7e2173c9` (merged)
- `codex/planimetrie-opere-finiture-prospetti-20261129` — `e9e22138111e0d39792b1942ade0bf494f57ee81` (merged)
- `codex/prelievo-bozza-rapido-operaio-20261121` — `a803784f2f9af7621c0cdc45b0c3a3f056ba0e88` (squash)
- `codex/prelievo-diretto-operaio-20261121` — `a39d7c029059fa22884156be7f69de85c69de28a` (squash)
- `codex/preventivi-ore-giornaliere` — `1b77ae8f4bd878c8dd49481333f640c453184d65` (merged)
- `codex/preventivo-computo-release-20261119` — `e2bfd9a44fe98acc1bd0cd08eecf9b3c92fc5e58` (merged)
- `codex/prima-nota-elimina-live-20261119` — `8a7b617ecd8cecee42d6817d663bec6f8e299034` (merged)
- `codex/prima-nota-selezione-storno-20261119` — `e3147ede2e41cf01dd605feb3d7ec966383c575c` (merged)
- `codex/qr-compatibilita-20261205` — `9a88521ae519e2e4ac15c3822928bca811a67d3d` (squash)
- `codex/rapportini-elenco-economia-20261111` — `86da4dfd4449fc47416a97165b74f918b137aa03` (merged)
- `codex/rapportini-giornali-lavori-20261111` — `996946460635a38c8c60d73c5ee776b07f3029ac` (merged)
- `codex/reconcile-applied-migrations-20261111` — `9ac7707d3cc52cb545741fab708db7df58c76fc8` (squash)
- `codex/registro-anomalie-release-20261106` — `f64d05bfa9457c60923745ffa6c5e6d2c8c48a39` (merged)
- `codex/registro-migration-history-20261106` — `cd021d7dc2eed5275c0c56f2494e0ce5a2773ee7` (merged)
- `codex/render-riepilogo-storico-20261106` — `7a46775d533cafaf1d78675dc98d55a1d2db1c5d` (merged)
- `codex/rendiconto-trasporti-20261119` — `73b9c210abc9f069fbec025ac0d62d7c179e86da` (squash)
- `codex/renova-pipeline-stati` — `e2cd8cd7a5751c6054029d88922f84d5400a2110` (merged)
- `codex/renova-verbale-pdf-20261120` — `d62ddea4bd275f1cf3f9c7ef4d48739afa5986ef` (merged)
- `codex/revisione-area-azienda` — `018ca27cd862182ab498829175ea2790d987a857` (merged)
- `codex/riapertura-offline-magazzino-20261122` — `0f09ecc85cab014542708aa916fe89d56142f2c1` (squash)
- `codex/ricevute-popup-completo-20261119` — `ec98ec8f18ecec59a656d5944ce690143b203fe5` (squash)
- `codex/riconciliazione-release-20261111` — `135e6aa92b77f3ba5a2302f7312c860cce0b55a0` (merged)
- `codex/riordino-centralino-attivita-20261122` — `de22b51b39321835f0036eeb62772e3447d3ce0a` (squash)
- `codex/ripresa-fatture-multi-20261202` — `5fde0771c32ce2c19282950da50ff269ab24d103` (merged)
- `codex/ripristino-cronologia-rilascio-150` — `f2648df15280c5526646d2bb8f96bf123184b456` (merged)
- `codex/scadenzario-vulcano-20261120` — `6e9bfdb29fdb886babbe9089e05270c6f331b09f` (squash)
- `codex/scavolo-permessi-granulari` — `6b3c89df56d8064b27c32973130fc6305c5619a4` (merged)
- `codex/scavolo-profili-gestione` — `fd45b5a398fdcf37db29466fc3d197f82c97ac9a` (merged)
- `codex/seo-p0` — `1f35d89243ebdb4004c01bfba744bf4893538c4e` (merged)
- `codex/seo-p1` — `a51778929fbd83d73e8bee72639e5da760e66a24` (merged)
- `codex/seo-p2` — `e73a34cd3c1c9aff7f67e86382b25d7763405373` (merged)
- `codex/sessione-grafici-20261205` — `ab14cd4177b8cbea9df52398656e5a705f422fe9` (squash)
- `codex/simulazioni-confronti-20261112` — `e83c07366b2cd5d3eedc1024b01ef741558ae876` (merged)
- `codex/storico-prelievi-cantiere-20261121` — `c52eb83317d18da647bf42ee7d959d0ea03b6464` (squash)
- `codex/subappalto-richieste-ux-20261120` — `2b70043443abe22d35fa5c014599c3166dc06411` (squash)
- `codex/supabase-413-20261205` — `04759caa59ab4f286b664314fa4a47f5a5ab1f80` (merged)
- `codex/sync-oda-history-20261106` — `d5b88a836bb7677418a7d666559e49fdfcbbcfc4` (merged)
- `codex/tesoreria-flusso-20261112` — `3c393cb1817a9cd3f41fd3de3d320b8b969c58b7` (merged)
- `codex/tesoreria-movimenti-ripartizioni-20261112` — `3c5ffe4196b8f604df41a3504a295c86767cb75d` (merged)
- `codex/tesoreria-riconciliazione-unificata` — `1d0a7cf1e735f17eba8ecbb768659a1dee18b858` (merged)
- `codex/tesoreria-saldi-riservati` — `c91fc82978fa5d63030a4b6fdbb589a6de811404` (merged)
- `codex/tesoreria-vulcano-20261112` — `82fe84f89ecb0f19300a704ac42c144757aafb67` (merged)
- `codex/tipi-conti-liquidita-20261119` — `6541515c78fd6a3d98829a785cc50a6ba0415d38` (squash)
- `codex/typescript-commesse-preventivi` — `ad84f5b978d799f4654768f66fdda64e1a68bad5` (merged)
- `codex/typescript-preventivi-documenti` — `97d0b0c5ecdb24fdb5b5041daea90f190de38f6d` (merged)
- `codex/unita-materiali-app-operaio-20261121` — `a7a73d214062fdfddabe51b72586858fc19902f5` (squash)
- `codex/urban-scadenzario-prima-nota-20261119` — `14dcb4ae7846ed3f64684a277360198fd9f7c583` (merged)
- `codex/ux-prelievo-operaio-20261121` — `b8257ba1d2ca163021a4bf901c90a606b215d76a` (squash)
- `codex/verticali-pdf-mobile-20261122` — `0467e9ac65916f14c7eb18d25fd1d1e98f8157e5` (squash)
- `codex/whatsapp-locale-multitenant-20261201` — `98c14c8c56c963ebba96051b937e8a89c612ad1b` (merged)
- `codex/wizard-mobile-20261122` — `88732ae870cb3bbe02aa4441e487444b90b0dcab` (squash)
- `correzioni-permessi-02-12` — `fd2eff0f97cedb3c1211adae4bfdfea050e3ce9e` (merged)
- `data-emissione-fattura` — `2fdb15b9995161fd5c66012ad4821b551bfa8ec3` (merged)
- `design/eic-loghi-trasparenti-20261201` — `2a5a3be0b2a623917b83b07bd3cd5badc9f84937` (squash)
- `design/eic-recensioni-loghi-20261201` — `47688b11ba5c38857b8fc7f477677951504476e8` (squash)
- `feat/ai-test-lab-model-selector` — `0c28140bbd4f2c5bd2e63efa32445cb946de57f3` (merged)
- `feat/capacitor-mobile-app` — `52bf22d243566694edb8f678b7e56bfb2f771f55` (squash)
- `feat/catalogo-esteso` — `d275cd62e58b61ef30c707468f00fa152ab72570` (merged)
- `feat/cervello-mp01-pre-rag-injector` — `71efabaf8928b5a1df12b955bf422b5ab3885308` (merged)
- `feat/cervello-mp02-orchestrator-parita` — `d6835c89eb8b8c4534b443f65caf62d79c97df87` (merged)
- `feat/cervello-mp03-citation-enforcement` — `2a29437798096000ba8a37312b6e17526c1eeaea` (merged)
- `feat/cervello-mp04-cot-confidence` — `2a50fae413f75c1787aff7152ab6fde1434eb673` (merged)
- `feat/cervello-mp05-self-improving` — `c44936c23d3dc9ef0266808b77692771454f7ae0` (merged)
- `feat/cervello-mp06-activity-brain` — `21ce95b0fa4fbd09eed964170cc4074413c75fda` (merged)
- `feat/cervello-mp07-document-analyzer` — `334d818c8666c85c9d03268410c49259c55052bd` (merged)
- `feat/cervello-mp08-preventivi-engine` — `4df3446dcb0eb1caa881ed5fedc268d1a91eeca4` (merged)
- `feat/cervello-mp09-council-orchestrator` — `99b7ae0afbd96a428162a57d0786afe235e0c7e7` (merged)
- `feat/cervello-personas-19-prompts` — `551cb6c31341085b665d6915dcc055aaecb638f5` (merged)
- `feat/cervello-sessione1-ux-visibile` — `20798dc5a019b80ccdde4488d10e7851a3f99f26` (merged)
- `feat/cervello-sessione2-activity-brain` — `e1b833fd0b11761731fb3448ed7f1367fe842f68` (merged)
- `feat/cervello-sessione3-doc-quote` — `b1e947bede0ba906a10821b75f8aefb3389e5990` (merged)
- `feat/cervello-sessione4-self-improving` — `c5d5f6441362bf2850bc8ed6984eda4545569868` (merged)
- `feat/chat-avatar-emoji-template-improvements` — `3dd27037ca2164751a3e32b2cb80d620444a907e` (merged)
- `feat/controllo-gestione-mp1` — `ccdef6381994983ca77bdf495f007a25efb89f8d` (merged)
- `feat/dashboard-builder-v1` — `51c4a34952e675a845795dc907b7133aea7d2d36` (merged)
- `feat/email-templates-unlayer` — `5914efa08af5d9d4596e07ad98b26641e4c9ff16` (merged)
- `feat/fatturazione-production-ready` — `011881c4afed651675a74e330efdaaee8bf98197` (merged)
- `feat/finanziamenti-tabelle-mvp` — `8c49807e3012c231cd93c409f1cae2dbdfc392b9` (merged)
- `feat/fv-modulo-completo` — `c6e4029fa6d7b5e0861170bd348a892a8a66d4ee` (merged)
- `feat/moduli-p0-assistenza-manutenzione` — `b7908f8a8f2504cefc58be359d581cf16c4207b4` (merged)
- `feat/outreach-graph-sequences` — `69cb92705fe87533d1d3e17ad84cffa2ace1b1b7` (merged)
- `feat/p1-timeline-subappaltatori` — `a204fcda79a3be3187439d91bf7a3cfb5c2e2436` (merged)
- `feat/preventivatore-unificato` — `cb592d1b64a43eeb81dfda2379a1f7226ae0ccc0` (merged)
- `feat/quote-templates-library` — `5a96a1f12dca3ba0b99a13397204d317cf5d2000` (merged)
- `feat/role-based-cruscotto` — `0e31f1c35a1b99c1a32a5825316df4402c552f87` (merged)
- `feat/talent-profile-integration` — `36206d31bbb3c2a7357b48df5ce4551f82797e97` (merged)
- `feat/template-canva-style-personalization` — `0811d16d0f3d857977ce4a2d440f38cd3c94ee1b` (merged)
- `feat/varianti-costo-manodopera` — `d739d1ebe3d30ae977840751d8d6464ba4afb7c4` (merged)
- `feature/email-ai-bridges` — `8c06ed5e64b9eae14f37c1266bd3eac19cb3f8bc` (merged)
- `feature/email-ai-saga` — `ee8464e6934b64042b1bae100043f21af9aa1a15` (merged)
- `feature/email-dual-provider` — `7e9bb67aa40af39e311a4ee76406456eef1afd1b` (merged)
- `feature/mp-final-gap-closure` — `abee364ae3c082af40d0daa392552e00a871a07b` (merged)
- `feature/mp-silvio-batch` — `7a24e32028267508f644b01ec9fc1f15a2c36c68` (merged)
- `feature/mp01-multi-numero-whatsapp` — `d6669a76590d27d76178d7c7bea72ec601b5fbf1` (merged)
- `feature/mp02-bot-operativo-tool-calling` — `125d6472f0e946db63c04701d2bf957f1a7aed2c` (merged)
- `feature/mp03-handlers-assistenza-lead-marketing-notifiche` — `e5696ddad59325dcdd7f489d740753b9733e5d1c` (merged)
- `feature/mp04-ux-multi-numero-whatsapp` — `055c2f21d361ba4041922fefa7aa46b3534347b4` (merged)
- `feature/mp05-ai-provider-openrouter` — `5f51cbff2fe2236396327ddb8903c2d24ab1ac1f` (merged)
- `feature/mp05-fix-ownership-markup` — `3eb2ac3e38aaf3f61caf1b5e9833d8fbb8f08399` (merged)
- `feature/preventivi-hub-moduli-vendita` — `0f99c053c4c21595eb60395bbafca9551f458414` (merged)
- `feature/qr-warehouse-p0` — `d6c1b54c14b40bae9608a8dbdec1786c2b731cf5` (merged)
- `feature/qr-warehouse-p1a` — `a3ec4986728410c0692aaf56af8615e6a57ccdf4` (merged)
- `feature/qr-warehouse-p1b` — `c9c70eca330b2d8b3071ba4e12df3439ba7ebc4f` (merged)
- `fix-registro-lavoro-extra` — `f0213b265edbd1bad91da8a4ff10ef2fcec5a6e4` (squash)
- `fix/audit-completamento-sistema` — `8251a24d14c2b9c9b006df0c25c556ebd1da0e58` (merged)
- `fix/chat-textarea-auto-grow` — `045e2e5957bd190a8512146c2bc3359cf1870ab5` (merged)
- `fix/p0-critical-sprint-aprile-2026` — `eaaa8326eaca4d8e0a91a8220b17d3601da1f2d8` (merged)
- `fix/silvio-chat-sync-and-scroll` — `c495da2f41e59475956cf49a44d0c5a7ef420cff` (merged)
- `fix/template-chooser-and-audit` — `c342f028bede11b4a18c475d56804e4c7e91469b` (merged)
- `iban-addebito-riba` — `6b59cb9263372784d5c77dd1276a0c68d974ace2` (squash)
- `lavoro-extra-accettato-senza-documento` — `382f67ca10a5defc84ecc34f1863a617e2d7df66` (squash)
- `main-1ma46d` — `41b5626c05bcda16ad43536c13ce6c0330e1561a` (merged)
- `pos-typecheck2` — `97e7fac3e4fcb850b47fe6c658d51b7ca55c5d80` (squash)
- `preview/admin-fixes` — `105392e5d662e30d4a9722b5a34a289a9e3452d5` (merged)
- `preview/preventivi-v2` — `0556ab4f870ddc4f68bb765c65adec3c3a87b5bd` (merged)
- `release/mobile-20261126` — `46fadcad5ab58e7e518e03feda1d0262fd30aacc` (squash)
- `riba-solo-iban-del-cliente` — `040f4ea0a60704386425a35ec7445689eb950dee` (squash)
- `riba-typecheck` — `6f83d096ed078987aa64df4d04d392747c85aebb` (squash)
- `scadenzario-fatture-a-scelta` — `f2f38ba834b2e98cc2afadba508200f3eca031fb` (squash)
- `traccia-server` — `ac6f599ec3da941895d7dca91ed763bde85c7306` (merged)
- `traccia-ui` — `e4018c143e90b0383f0b5af39fae7ca88d35f574` (merged)
- `video-blog-pubblicazione` — `ee69b1e9f3bbb50f377cf1f5787944417056964c` (merged)
