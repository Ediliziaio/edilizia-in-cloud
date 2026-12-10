# Correzione dei tre P0 dell'audit del sistema IVA

**Data:** 30 novembre 2026.
**Oggetto:** i tre difetti bloccanti di `docs/audit-indipendente-sistema-iva-20261130.md`
(ramo `claude/audit-iva-indipendente-dac32e`, commit `09ae320e7`).
**Ramo:** `claude/iva-correzione-p0-959f61`, tre commit, uno per difetto.
**Database:** progetto `rsbrguhkodgnqfomrevo` (produzione). Le prove sono letture e
chiamate a funzioni dentro `BEGIN; … ROLLBACK;`, con verifica a posteriori che nulla
sia rimasto scritto. Nessun push.

---

## In breve

| | Prima | Adesso |
|---|---|---|
| **P0-1** registro vs liquidazione, ottobre 2026 di Edilizia Scavolo | registro 32.815,76 (di cui 7.480,00 di reverse charge presunti al 22%), motore 25.335,76 che rifiuta | **entrambi 25.335,76 e entrambi rifiutano**, con lo stesso motivo; con l'aliquota indicata (4%) **entrambi 1.360,00** e IVA vendite **26.695,76**, il numero trasmesso dallo studio |
| **P0-2** marzo 2026, 72 documenti senza riepilogo | `calcolabile: true`, quattro registri a 0,00, nessun avviso | `calcolabile: false`, «**72 documenti** del periodo non hanno il riepilogo IVA per aliquota», coi registri ancora in vista |
| **P0-3** conferma manuale con `vp2:-999999, vp3:-888888, vp4:-7, vp5:-3` | **passava**, e il file LIPE superava lo XSD | **rifiutata** nominando VP2 e dicendo perché; i totali veri di marzo si confermano come prima (VP14 debito 581,13) |

Tre migrazioni, applicate col tool MCP `apply_migration` e riallineate subito al nome
del file con una chiamata separata, come chiede il `CLAUDE.md`:

| Versione | Nome | Contenuto |
|---|---|---|
| `20290725100000` | `iva_riepilogo_registri_aliquota_reverse_charge` | `iva_riepilogo_registri` per intero, con `iva_rc_aliquota` |
| `20290725100100` | `iva_riepilogo_registri_documenti_senza_riepilogo` | `iva_riepilogo_registri` per intero, col conteggio dei documenti |
| `20290725100200` | `lipe_righi_manuali_plausibili` | `lipe_rigo_motivo` + patch puntuale di `liquidazione_iva_righi` |

Per le prime due il corpo in produzione combacia col file **byte per byte**
(`md5(prosrc)` = `3c4aa2ece86ef16155851bc5623b8b2a` per l'ultima versione, uguale
all'md5 del corpo estratto dal file). Nessun timestamp era già preso.

---

## P0-1 — Il registro e la liquidazione dicono lo stesso numero

`iva_riepilogo_registri` portava una copia propria della CTE `rc` col
`coalesce(a.aliquota_reverse_charge, 22)`. Adesso chiama la stessa
`public.iva_rc_aliquota(company, aliquota del documento, riga)` del motore —
documento, poi riga, poi codice IVA dell'anagrafica (`4RE`, `10RE`, `22RE`) — e la usa
**anche per dedurre il codice della riga**, dove c'era un secondo `coalesce(…, 22)` che
l'audit non nomina (riga 245 del file del lotto 2). Dove l'aliquota resta ignota non
integra, elenca le fatture che la aspettano in `documenti.reverse_charge_da_chiedere` e
non si dichiara calcolabile, con le stesse parole di `liquidazione_iva_righi`.

Il pannello a video non sparisce più in silenzio quando il periodo non è certificabile:
mostra i numeri con il motivo in rosso sopra e le fatture da chiedere per numero, data e
imponibile.

### Prove (produzione, transazioni annullate)

```
-- stato attuale, aliquota ignota su entrambe le fatture
registro: IVA vendite 25.335,76   calcolabile false
          motivo «Nel registro ci sono fatture reverse charge senza aliquota di
                  integrazione: indicala sul documento o col codice IVA della riga.»
motore:   VP4      25.335,76      stesso motivo
-- con aliquota_reverse_charge = 4 sui due documenti (transazione annullata)
registro: reverse charge 1.360,00   IVA vendite 26.695,76   calcolabile true
motore:   reverse charge 1.360,00   IVA vendite 26.695,76
```

26.695,76 è il valore che lo studio ha trasmesso, al centesimo.

### Dove ho cercato la stessa logica, e cosa ho trovato

L'elenco è completo: comprende i punti dove non c'era niente da correggere.

| Punto | Stato |
|---|---|
| `iva_riepilogo_registri`, CTE `rc` (migrazione `20290720110000`, righe 222-223) | **corretto** |
| `iva_riepilogo_registri`, deduzione del codice (stesso file, riga 245: `coalesce(r.aliquota_reverse_charge, r.aliquota_integrazione, r.aliquota, 22)`) | **corretto** — non era nell'audit |
| `liquidazione_iva_periodo`, CTE `rc` | già corretto dal lotto 25; invariato |
| **Censimento del database:** una sola funzione o vista in `public`/`private` conteneva `aliquota_reverse_charge, 22` — `iva_riepilogo_registri`. Le copie storiche (`20261027103542`, `20281021160000`, `20281230101000`, `20281230104000`, `20281230106000`, `20290130100000`) sono state sostituite da `CREATE OR REPLACE` successivi e **non esistono più come oggetti**: verificato con una scansione di `pg_get_functiondef` e `pg_get_viewdef` di tutti gli oggetti dei due schemi | nessun altro punto vivo |
| `src/lib/contabilita/ivaCodici.ts`, `deduciCodiceIva` (gemella TypeScript di `iva_codice_deduci`) | **già corretta**: senza aliquota restituisce `null`, non presume |
| `public.iva_codice_deduci` | **già corretta**: `WHEN al IS NULL THEN NULL` |
| `src/lib/fatturazione/fiscalWorkspace.ts:378` (proiezione del reverse charge nel Registro IVA a video) | **non presume**, ma è più stretto del motore: guarda solo `aliquota_reverse_charge` del documento e, se manca, segna «Reverse charge: aliquota di integrazione non confermata» senza proiettare. Dove il motore ora risolve dal codice IVA della riga, questo tace. Non produce un numero sbagliato: **lasciato**, segnalato qui |
| `src/components/fatturazione/IntegrazioneRicevutaDialog.tsx:21,26` | preseleziona `22` nella tendina dell'aliquota quando il documento non la porta. È una scelta che una persona vede e conferma (il commento del file lo dice: «Il tipo e l'aliquota li conferma una persona»), non una presunzione silenziosa: **lasciato**, segnalato qui |
| `src/lib/fatturazione/integrazioneRicevuta.ts`, `datiIntegrazione(f, aliquota)` | l'aliquota arriva dal chiamante, non la presume |
| Edge function sotto `supabase/functions/` e `shared/` | **nessuna occorrenza** di `aliquota_reverse_charge`: il reverse charge non vive là |
| `src/lib/contabilita/registroIva.ts`, `controlloIva.ts`, `prospettoLiquidazione.ts`, `stampaLiquidazioneIva.ts` | **nessuna** decisione di aliquota: stampano quello che il server dà |
| Altri `?? 22` / `coalesce(…, 22)` nel repository | tutti su preventivi, ordini, listini e contratti (`vat_rate`, `iva_pct`, `aliquota_iva` dei documenti che **emettiamo**): è l'IVA ordinaria di vendita, non l'integrazione di un reverse charge ricevuto. Fuori perimetro |

---

## P0-2 — Un periodo senza dati non si dichiara calcolabile

Il guardiano contava le righe «senza codice IVA **e** con importo diverso da zero».
Adesso conta i **documenti** senza riepilogo IVA per aliquota — gli stessi
`acquisti_senza_riepilogo` e `vendite_senza_riepilogo` del motore — e a parte quelli che
non hanno nemmeno gli importi totali (`documenti_senza_importi`), che entrano per 0,00.

Un periodo **davvero** senza documenti resta calcolabile: zero è il suo numero, e i
contatori `documenti.acquisti` / `documenti.vendite` lo dicono. Un documento senza
riepilogo ma coi totali ferma comunque il certificato, perché il registro per aliquota
non è completo, e l'avviso in quel caso non parla di importi mancanti.

I motivi non si coprono a vicenda: `motivo` li porta tutti in fila e `motivi` li tiene
separati. È il contrario di quello che l'audit segnala come P1 «B3» per il motore (dove
il `CASE` mostra il ramo più lieve): qui non c'era una ragione per scegliere.

### Prove (produzione, transazione annullata)

```
periodo 1  (gennaio)  calcolabile false  66 acq + 6 vend senza riepilogo, 72 senza importi
periodo 3  (marzo)    calcolabile false  69 acq + 3 vend senza riepilogo, 72 senza importi
                      motivo «72 documenti del periodo non hanno il riepilogo IVA
                               per aliquota: il registro non è completo.»
periodo 10 (ottobre)  calcolabile false  0 senza riepilogo; il motivo resta quello del
                                         reverse charge
```

69 + 3 = i 72 documenti che l'audit ha contato su marzo.

### Dove ho cercato la stessa logica, e cosa ho trovato

| Punto | Stato |
|---|---|
| `iva_riepilogo_registri`, guardiano `v_senza_codice` | **corretto** (il conteggio vecchio resta, per i movimenti senza codice deducibile: è un avviso diverso e utile) |
| `liquidazione_iva_periodo` | contava già i documenti senza riepilogo; il suo cancello (zero documenti) è giusto. Invariato |
| `liquidazione_iva_righi`, `v_motivo_registro` | blocca già su `acquisti_senza_riepilogo + vendite_senza_riepilogo > 0`. Invariato |
| `src/components/contabilita/RiepilogoRegistriIva.tsx` | **corretto**: prima `if (!r?.calcolabile) return null` faceva sparire il pannello; adesso i numeri restano col motivo scritto |
| `src/components/contabilita/LiquidazioniIVA.tsx` | **corretto** (vedi P0-3): stampa i contatori come frasi |
| `src/components/contabilita/LiquidazioneIVA.tsx` (la scheda sul Registro IVA) | mostrava già `motivo` quando non calcolabile e **riversa `r.documenti` grezzo** in un `<details>` chiuso («Documenti inclusi e date mancanti»). I contatori c'erano, come dump JSON. Lasciato: non mente |
| `src/components/contabilita/ComunicazioniLipe.tsx` | non calcola: prima di generare il file ricontrolla che i righi confermati siano ancora quelli, e rifiuta col motivo. Invariato |
| `src/hooks/useLiquidazioneIVA.ts` | legge `calcolabile`/`motivo`/`documenti` e non li reinterpreta. Invariato |
| `src/lib/contabilita/prospettoLiquidazione.ts`, `stampaLiquidazioneIva.ts` | stampano i righi confermati, non decidono se un periodo è calcolabile. Invariati |
| `admin_*`, edge function, cron | nessuno dichiara un periodo IVA calcolabile |

---

## P0-3 — La conferma manuale rifiuta l'impossibile

La regola dei segni sta in una funzione sola, `public.lipe_rigo_motivo(rigo, valore)`,
che rilegge i nomi di `RIGHI_FIRMATI` e `RIGHI_POSITIVI` di
`src/lib/contabilita/lipeXml.ts` (ora esportati). `liquidazione_iva_righi` la chiama nel
ciclo che valida VP2–VP5 della via manuale, e rifiuta con `richiede_registro: true` e il
motivo scritto, nominando il rigo.

**Dove questo controllo è più stretto del tracciato, e perché.** Il tracciato IVP18
accetta il segno su VP2–VP5, e il repository lo prova già: il test `lipeSchema`
(«persona fisica, imponibile negativo») genera un file con `vp2: -20` e lo valida contro
lo `fornituraIvp_2018_v1.xsd` ufficiale con `xmllint`. Il generatore del file resta
quindi com'è — un file che la norma ammette si deve poter produrre — mentre la **via
manuale** rifiuta un VP2–VP5 negativo, perché lì quei quattro righi li trascrive una
persona dal registro IVA, dove sono ammontari del periodo. È una scelta deliberata, non
un allineamento allo XSD: se un periodo vero avesse note di credito prevalenti su
VP2–VP5, è questo il controllo da rivedere, col commercialista. Il test
`lipeRighiSegni` scrive nero su bianco la differenza e controlla che i due posti non si
contraddicano altrove (ogni rigo che il tracciato vuole positivo è positivo anche in
SQL; VP9 è firmato in entrambi).

**Secondo punto.** `src/lib/contabilita/documentiScartati.ts` trasforma i contatori del
motore in frasi col numero e il motivo, e `LiquidazioniIVA.tsx` le mostra **prima** del
bottone «Inserisci i totali del registro IVA», con una riga in più quando la via manuale
è attiva: scrivendo i totali a mano i controlli automatici non si applicano.

### Prove (produzione, transazioni annullate)

```
{"totali_registro":true,"vp2":-999999,"vp3":-888888,"vp4":-7,"vp5":-3}
  liquidazione_iva_righi   → calcolabile false
     «VP2 non ammette un importo negativo: è l'ammontare delle operazioni attive del
       periodo. Controlla il totale sul registro IVA. Se nel periodo prevalgono le note
       di credito, verifica la competenza con il commercialista.»
  liquidazione_iva_conferma → alza 22023, nessuna riga scritta in fiscal_reports

{"totali_registro":true,"vp2":353704.03,"vp3":188335.86,"vp4":40863.51,"vp5":40282.38}
  → calcolabile true, VP14 debito 581,13   (il saldo che lo studio ha trasmesso)
{"totali_registro":true,"vp2":0,"vp3":0,"vp4":0,"vp5":0}
  → calcolabile true, VP14 debito 0,00
```

VP9 negativo: `lipe_rigo_motivo('vp9', -5000)` restituisce NULL, cioè ammesso (provato
nel test). Su gennaio 2026 di Scavolo la conferma lo rifiuta comunque, ma per la regola
che c'era già — «Nel VP9 il credito utilizzabile è 0,00 €» — perché quell'azienda non ha
credito dell'anno precedente da estromettere: non è il controllo nuovo.

### Dove ho cercato la stessa logica, e cosa ho trovato

| Punto | Stato |
|---|---|
| `liquidazione_iva_righi`, ciclo `FOREACH` su VP2–VP5 (l'unico `abs(valore) < 1e12`) | **corretto** |
| `liquidazione_iva_righi`, `least(vp10, vp11, vp13) < 0` | c'era già: VP10, VP11 e VP13 non ammettevano il negativo. Invariato |
| `liquidazione_iva_righi`, limiti di VP7, VP8, VP9, VP11, VP13 | c'erano già (riportabile, credito disponibile, dovuto del periodo, 103,29 €). Invariati |
| `liquidazione_iva_conferma`, `FOREACH` sulle 17 voci del prospetto finale | c'era già: importi non negativi, con lo stesso messaggio per voce. Invariato — ed è il modello che ho seguito |
| `liquidazione_iva_conferma`, estremi del versamento | c'erano già: testo, 60 caratteri, data `aaaa-mm-gg`. Invariati |
| `src/lib/contabilita/lipeXml.ts`, `controlliLipe` | **non toccato nelle regole**, solo esportate le due liste. Le sue regole (VP6/VP14 che tornano, VP7 sotto soglia, VP8 del mese precedente, acconto) restano |
| `src/components/contabilita/LiquidazioniIVA.tsx`, `leggiImporto` | legge «1.200,50» e segna in rosso un importo scritto male; non giudica il segno. Il giudizio sta nel server, dove si conferma |
| `supabase/functions/` | nessuna funzione edge conferma una liquidazione o scrive righi VP |
| `fiscal_reports` | nessun `CHECK` sui righi dentro `data_summary` (è jsonb). Il controllo sta nella funzione che scrive, non nella tabella: lasciato così |

---

## Prove automatiche

Ogni correzione ha un test che **fallisce senza la correzione**, verificato prima di
scriverla:

| Test | Cosa prova | Rosso senza la correzione |
|---|---|---|
| `src/test/logic/ivaRiepilogoRegistriReverseCharge.test.ts` | 4RE → 1.360,00 e non 7.480,00; il doppio passaggio; l'aliquota del documento che vince; l'aliquota ignota che non integra e si dichiara; `iva_rc_aliquota` identica lettera per lettera a quella del lotto 25 | sì: `[34000, 0]` invece di `[34000, 1360]`, e una riga `22RE` da 2.200 inventata |
| `src/test/logic/ivaRiepilogoRegistriSenzaImporti.test.ts` | marzo non calcolabile e coi conti; un periodo vuoto calcolabile; un documento coi soli totali; i due motivi che non si coprono | sì: `calcolabile` true e contatori `undefined` |
| `src/test/logic/riepilogoRegistriLettura.test.ts` | i contatori letti dalla RPC, numeri e non stringhe | — (aggiunte) |
| `src/test/ui/riepilogoRegistriIva.test.tsx` | il pannello non certificabile che mostra numeri, motivo e fatture da chiedere | sì: il pannello era `null` |
| `src/test/logic/lipeRighiSegni.test.ts` | i quattro valori dell'audit rifiutati col nome del rigo; i numeri veri di ottobre accettati; lo zero e il NULL accettati; VP9 firmato; le due liste che non si contraddicono | sì: la funzione non esiste |
| `src/test/logic/documentiScartati.test.ts` | i 72 di marzo, le 2 fatture di ottobre, i documenti con riserva che non sono scartati | sì: il file non esiste |
| `src/test/ui/liquidazioniIVA.test.tsx` | l'avviso coi 72 documenti prima della via manuale | sì: nessun avviso |

I test del lotto 2 già esistenti (`ivaRiepilogoRegistri.test.ts`, i fogli veri dello
studio su ottobre e marzo) adesso caricano anche le due migrazioni nuove e **restano
verdi**: 15 prove, i totali dello studio al centesimo. Verdi anche
`registroIvaReverseCharge`, `registroIvaStampa.rc`, `ivaRegoleAcquisti`, `lipeXml`,
`lipeSchema` (con `xmllint`), `lipeStudioTrimestre`, `lipeVp3Studio`.

Eseguiti insieme, 23 file e **239 prove, tutte verdi** (25 s).

Nota: nessuno di questi file è in un job obbligatorio del CI — è il P1 «B5»
dell'audit, che resta aperto.

### Typecheck

`npm run typecheck:ci` ha compilato davvero (non è uscito in coda sul lock):

```
Errori di tipo: 0 (soglia: 0)
[exited with code 0]
```

Lo script avvisa anche che la cartella è «6 commit indietro» rispetto a
`origin/main`: è la stessa cosa che dice la tabella delle migrazioni qui sotto.

---

## Cosa ho incrociato e lasciato stare

I quattordici P1 dell'audit non erano nel perimetro. Questi li ho attraversati
lavorando, e li lascio scritti qui:

- **B7 — `liquidazione_iva_righi` e `liquidazione_iva_periodo` vivono solo nel
  database.** Le due funzioni del registro ora hanno un file che le contiene per intero
  (`CREATE OR REPLACE`, leggibile in `git diff`); `liquidazione_iva_righi` no, e la
  migrazione `20290725100200` la modifica per sostituzione puntuale come tutte le altre.
  Trascriverla a mano in un file avrebbe significato ricopiare 200 righe dal
  `pg_get_functiondef`, col rischio di cambiare in silenzio qualcosa che nessun test
  copre: la sostituzione puntuale, se l'ancora non c'è più, si ferma.
- **B4 — i contatori del motore non si stampano.** Risolto per i documenti scartati
  (P0-3) e per il reverse charge (P0-1). Restano fuori `ipotesi` e il resto di
  `documenti`, che `LiquidazioneIVA.tsx` mostra come dump JSON.
- **B3 — il motivo del blocco mostrato è il più lieve** nel `CASE` di
  `liquidazione_iva_righi`. Nel riepilogo per registri questo non succede (tutti i
  motivi, in fila); nel motore sì, e resta.
- **B1, B2, B5, B6** e gli altri: intatti.

Un difetto nuovo trovato mentre correggevo, e corretto subito perché era mio:
`text[] || 'letterale'` in plpgsql non è un append — Postgres legge il letterale come
array e si ferma con «malformed array literal». La prima applicazione della migrazione
`20290725100100` è passata (i test in PGlite non toccavano quel ramo) e si è rotta sul
primo periodo con reverse charge ignoto. Corretta col `::text` esplicito, riapplicata, e
il test «i motivi non si coprono a vicenda» adesso copre quel ramo.

---

## Prima del push: il ramo va allineato a `origin/main`

Il registro delle migrazioni e i file tornano, ma **solo** dopo aver riportato il ramo
su `origin/main`. Verificato versione per versione (confronto fra
`supabase_migrations.schema_migrations` dal 2029-07 in poi, i file del ramo e l'albero di
`origin/main`):

| Versione | File sul ramo | File su `origin/main` |
|---|---|---|
| `20290714100300` `ops_contabilita_salute` | no | **sì** |
| `20290715100000` `ddt_data_documento` | no | **sì** |
| `20290715100100` `ddt_data_documento_in_uso` | no | **sì** |
| `20290717100000` `pagata_senza_niente_dietro` | no | **sì** |
| `20290724100000` `fasi_lavorazioni_assistenza` | no | **sì** |
| `20290724100100` `articoli_rdo_assistenza` | no | **sì** |
| `20290724101000` `document_analysis_sola_lettura` | no | **sì** |
| `20290724102000` `ocr_default_haiku_5_5` | no | **sì** |
| `20290725100000`, `100100`, `100200` (questi tre) | **sì** | no (non pubblicati) |

Otto righe del registro non hanno un file su questo ramo perché è il **ramo** che è
indietro: i file esistono tutti su `origin/main`. Pubblicando così, il controllo Supabase
Preview resterebbe rosso. Si risolve con un merge o un rebase su `origin/main` prima del
push — i tre file nuovi sono già registrati con la versione del loro nome, quindi dopo
l'allineamento registro e cartella combaciano.
