# L10 — Testo unico IVA: verifica su fonte primaria e riferimenti con una data

30/11/2026 · incarico **L10** di `docs/conformita-iva-normativa-20261130.md` ·
ramo `claude/iva-riferimenti-normativi-6bb075`, nessun push.

## Aggiornamento del 31 dicembre 2026

La [legge 30 dicembre 2026 n. 242](https://www.gazzettaufficiale.it/eli/id/2026/12/30/26G00262/sg), art. 1, comma 135, proroga al 31 dicembre 2030 la scadenza dell’art. 64, comma 8. Per N6.5, N6.6 e N6.8 le indicazioni di novembre sono quindi superate. La proroga non riguarda il reverse charge edile.

Questa verifica sostituisce le riserve sulla Tabella A delle sezioni 2, 3, 5, 6 e 7 del rapporto di novembre.
Il [D.Lgs. 10/2026 in Gazzetta Ufficiale](https://www.gazzettaufficiale.it/eli/gu/2026/01/30/24/so/4/sg/pdf#page=148)
permette di distinguere le operazioni in base al contenuto delle voci. I numeri di pagina sotto sono quelli del PDF.

| Operazione già selezionata | Dal 1° gennaio 2027 | Pagina |
| --- | --- | --- |
| Cessione prima casa al 4% | Tabella A, parte II, n. 19 | 148 |
| Appalto di costruzione prima casa al 4% | Tabella A, parte II, n. 30 | 149 |
| Cessione abitativa al 10% senza requisiti prima casa | Tabella A, parte IV, n. 114 | 155 |
| Manutenzione agevolata su fabbricati a prevalente destinazione abitativa privata | Tabella A, parte IV, n. 121 | 156 |
| Beni significativi | Art. 35, comma 4, e DM 29 dicembre 1999 | 31 e 140 |

L'aliquota da sola non determina il diritto all'agevolazione. I riferimenti seguono la data del documento.
Al cambio di data in bozza o alla conversione di una proforma il sistema riconosce le causali standard per corrispondenza integrale.
Le diciture personalizzate e i documenti a cavallo d'anno con data di operazione diversa richiedono verifica manuale.
La [versione 1.10 delle specifiche SdI](https://agenziaentrate.gov.it/portale/specifiche-tecniche-versione-1.10-utilizzabili-dall-11-gennaio-2027)
è utilizzabile dall'11 gennaio 2027. La decorrenza fiscale del Testo unico è il 1° gennaio.

## 1. Verifica normativa: confermata su fonte primaria

L'analisi L9 si era fermata a fonti secondarie (§3.9). Qui ogni affermazione è stata
letta su **Normattiva** (testo del D.Lgs. 10/2026 «vigente», aggiornamento all'atto dell'11/08/2026,
consultato il 30/11/2026) e sulle **Specifiche tecniche della fattura elettronica v1.10**
dell'Agenzia delle Entrate (20/11/2026).

| Domanda | Risposta | Fonte primaria |
|---|---|---|
| 1. Il Testo unico IVA esiste? Da quando ha effetto? | Sì: **D.Lgs. 19 gennaio 2026, n. 10**, «Testo unico delle disposizioni legislative in materia di imposta sul valore aggiunto», GU n. 24 del 30/01/2026, S.O. n. 4. In vigore dal 31/01/2026 (art. 1 c. 2 del decreto), ma **si applica dal 1° gennaio 2027** (art. 171 del TU: «Le disposizioni del presente testo unico si applicano a decorrere dal 1° gennaio 2027»). 171 articoli in 18 titoli, più le tabelle. | [Normattiva, D.Lgs. 10/2026](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2026;10), art. 1 del decreto e artt. 170-171 dell'allegato |
| 2. Abrogazione integrale o parziale? Norma transitoria? | **Parziale.** L'art. 170 c. 1 lett. a) abroga, «a decorrere dalla data indicata dall'articolo 171», gli artt. **1-17, 17-ter-27, 30, 30-bis, 30-ter, 32, 34-36-bis, 38-39, 40-bis-40-sexies, 62, 67-74-octies, 76, 77, 78, 80-94** del DPR 633/72 **e le tabelle A, B e C**, più decine di norme sparse (DL 331/93 artt. 36 cc. 5-6-19-bis, 37-52…, DL 41/95, D.Lgs. 127/2015…). Restano fuori dall'abrogazione del TU, fra gli altri, gli artt. 28, 29, 31, 33, 37, 40, 41-61, 63-66, 75, 79 del DPR (accertamento, sanzioni, rimborsi in parte): secondo Fisco Oggi l'accertamento è confluito in un altro testo unico, il D.Lgs. 5 agosto 2026, n. 141, che non ho letto su Normattiva. **Nessuna norma transitoria** nel TU: la sola disposizione temporale è l'art. 171. L'art. 64 c. 8 fissa al 31/12/2026 l'efficacia delle lett. e)-i) del c. 6 (vedi §3). | Normattiva, artt. 170, 171, 64 |
| 3. Tavola di corrispondenza | Ogni articolo del TU porta fra parentesi, sotto la rubrica, la norma da cui proviene: è la corrispondenza ufficiale. Commi e lettere letti nel testo. Tabella al §2. | Normattiva, rubriche dei 171 articoli |
| 4. Solo compilativo? | **Non del tutto.** Vedi §3: rinumerazione di commi e lettere, Tabella A rinumerata, divisori dei corrispettivi aggiornati, rettifica «per masse» assente, reverse charge settoriale a scadenza. Non è un'analisi completa articolo per articolo. | Normattiva, artt. 59, 64, 109, Tabelle |

La data vale anche per lo SdI: le specifiche v1.10 dell'Agenzia, pubblicate il 20/11/2026,
introducono «i nuovi riferimenti normativi relativi al D.Lgs 10/2026, in vigore dal 1° gennaio
2027» ([elenco aggiornamenti](https://www.agenziaentrate.gov.it/portale/documents/d/guest/motivi_dell_aggiornamento_20novembre2026),
[Allegato A v1.10](https://www.agenziaentrate.gov.it/portale/documents/d/guest/allegato-a-specifiche-tecniche-vers-1-10)).
I **codici** Natura non cambiano, cambiano le descrizioni: N1 «escluse ex art. 29 del D.Lgs.
10/2026», N2.1 «art. 2, comma 1, art. 15, artt. 17-20, art. 22 D.Lgs. 10/2026», N7 «art. 23 e
artt. 149-151 del D.Lgs. 10/2026».

## 2. Tavola di corrispondenza (quello che il prodotto cita)

Dal 1° gennaio 2027. «Rubrica» = l'articolo del TU dichiara di provenire da quello del DPR.

| DPR 633/72 (o altra fonte) | D.Lgs. 10/2026 | Come è stata verificata |
|---|---|---|
| art. 2 / 3 / 4 | art. 5 / 10 / 3 | rubrica |
| art. 6 c. 3 (prestazioni all'atto del pagamento) | art. 24 c. 3 | rubrica + testo |
| art. 6 c. 5 (esigibilità differita) | art. 24 c. 5 | rubrica + testo; SdI RF16 |
| artt. 7-7-septies (territorialità) | art. 2 c. 1, art. 15, artt. 17-20, art. 22 | SdI natura N2.1 |
| art. 8 c. 1 lett. a) e b) | art. 45 c. 1 lett. a) e b) | testo |
| art. 8 c. 1 lett. c) (esportatori abituali) | **art. 45 c. 1 lett. d)** (la lett. c del TU è la vecchia b-bis) | testo |
| art. 8-bis, 9, 71, 72 | art. 48, 49, 50, 52 | rubrica |
| **art. 10** (esenzioni) | **art. 37**; i vecchi n. 8-bis e 8-ter sono le **lett. i) e l)** del c. 1 | rubrica + art. 64 c. 6 lett. b |
| **art. 15** (esclusioni dalla base imponibile) | **art. 29** (il vecchio n. 3 è la lett. c) | rubrica + testo; SdI N1 |
| art. 17 c. 1 / c. 2 | art. 64 c. 1 / c. 2 | rubrica + testo |
| **art. 17 c. 5** (oro) | **art. 64 c. 5** | testo |
| **art. 17 c. 6 lett. a)** (subappalto edile) | **art. 64 c. 6 lett. a)** | testo |
| art. 17 c. 6 lett. a-bis) (fabbricati con opzione) | art. 64 c. 6 lett. b) | testo |
| **art. 17 c. 6 lett. a-ter)** (pulizia, demolizione, impianti, completamento) | **art. 64 c. 6 lett. c)** | testo |
| art. 17 c. 6 lett. a-quater) (logistica) | art. 64 c. 6 lett. d) | testo |
| art. 17 c. 6 lett. b), c), d-bis), d-ter), d-quater) | art. 64 c. 6 lett. e), f), g), h), i) — **efficaci fino al 31/12/2026** (c. 8) | testo |
| **art. 17-ter** (split payment) | **art. 65** | rubrica |
| **art. 19** | **art. 56** | rubrica |
| **art. 19-bis** | **art. 57** | rubrica |
| **art. 19-bis1** | **art. 58** | rubrica |
| **art. 19-bis2** | **art. 59** | rubrica |
| art. 20 | art. 62 | rubrica |
| **art. 21** (c. 4, c. 6 con lo stesso numero) | **art. 72** | rubrica + testo; SdI TD24/TD25 |
| **art. 21-bis** | **art. 73** | rubrica |
| art. 22 | art. 81 | rubrica |
| **art. 23 / 24 / 25** | **art. 86 / 87 / 88** | rubrica |
| art. 26 | art. 92 | rubrica |
| **art. 27** | **art. 109** | rubrica |
| art. 30 / 30-bis / 30-ter | art. 114 / 112 / 115 | rubrica |
| art. 35 | art. 68 | rubrica |
| **art. 36** | **art. 63** | rubrica; SdI TD26 |
| art. 36-bis | art. 94 | rubrica |
| art. 39 | art. 95 | rubrica |
| art. 38-bis (rimborsi) | art. 116 | rubrica |
| **art. 74** (c. 1, c. 6, cc. 7-8 rottami) | **art. 139** (stessi commi) | rubrica + testo; SdI RF05-RF10 |
| art. 74-ter | art. 141 | rubrica |
| art. 41 DL 331/93 | art. 39 | rubrica |
| artt. 46 / 47 DL 331/93 | art. 97 / 98 | rubrica |
| artt. 36-40 DL 41/95 (margine) | artt. 143-147 | rubrica |
| art. 32-bis DL 83/2012 (IVA per cassa) | art. 132 | rubrica |
| Tabella A, parte II, n. 21 e n. 39; parte III, n. 127-undecies | **non verificata** — vedi §3 | — |

## 3. Cosa cambia nella sostanza (domanda §3.8)

Trovato leggendo il testo, senza pretesa di completezza:

1. **Commi e lettere rinumerati.** Citare «art. 64» al posto di «art. 17» non basta: la
   lettera a-ter) diventa c), la a-bis) diventa b), la lettera c) dell'art. 8 diventa d), i
   «numeri» dell'art. 10 diventano «lettere». Una sostituzione automatica sbaglierebbe.
2. **Tabella A rinumerata** in quattro parti (I prodotti agricoli, II 4%, III 5%, IV 10%) con
   numerazione nuova e **senza** l'indicazione del numero di provenienza. Per contenuto, la
   «prima casa» sembra la parte II n. 19 e la manutenzione straordinaria la parte IV n. 115,
   ma non c'è una tavola ufficiale: **non le ho messe nel modulo**.
3. **Inversione contabile settoriale a scadenza.** L'art. 64 c. 8 dice che le lett. e)-i) del
   c. 6 (cellulari, elettronica, quote di emissione, gas ed energia) «si applicano alle
   operazioni effettuate fino al 31 dicembre 2026». Dal 2027 il TU le trascrive ma non le rende
   applicabili: nature N6.5, N6.6, N6.8 senza norma dal 2027, salvo proroga. **L'edilizia
   (lett. a e c) non scade.**
4. **Rettifica della detrazione «per masse»** per mutamento di regime: l'art. 59 non la
   contiene (commi 1-8 sulla rettifica dei singoli beni); l'art. 169 rimanda all'«art. 59, commi
   1 e 2». Coerente con L9 §3.8.
5. **Divisori dei corrispettivi** (art. 109 c. 2, ex art. 27): 104, 105, 110, 122 — non più il
   121 del vecchio art. 27 c. 3 (L9 §3.4).
6. **Termine di registrazione degli acquisti**: l'art. 88 c. 1 porta già la modifica del
   D.Lgs. 148/2026 («al secondo anno successivo a quello di ricezione della fattura»).
7. **Altri testi unici**: le specifiche SdI v1.10 citano per RF13 il D.Lgs. 33/2025 e per RF19 il
   D.Lgs. 117/2026; il TD20 cita il TU sanzioni (D.Lgs. 173/2024). Anche i riferimenti a **DPR
   600/73** (ritenuta del 4% del condominio, art. 25-ter) e **L. 190/2014** (forfettario) possono
   cambiare il 1° gennaio 2027: **fuori da questo incarico, non verificati**.

## 4. L'impianto

**Un posto solo:** [`shared/fiscale/riferimentiNormativiIva.ts`](../shared/fiscale/riferimentiNormativiIva.ts).
Un modulo TypeScript, non una tabella: i riferimenti sono legge, uguali per tutte le aziende,
cambiano con un rilascio; servono in modo sincrono a browser ed edge function (l'XML per lo SdI) e
vanno coperti da test insieme al codice che li stampa. Il motivo completo è scritto in testa al file.

- `RIFERIMENTI_IVA` — 46 fattispecie. Ognuna ha le versioni con `dal` / `al`: DPR fino al
  31/12/2026, TU dal 01/01/2027, la fonte della verifica. Dove la corrispondenza non è verificata
  (Tabella A, lett. e-i dell'art. 64 c. 6) c'è solo la versione DPR e un `nonVerificato` col motivo.
- `riferimentoNormativo(fattispecie, data)` — **il cuore**: la norma in vigore alla **data
  dell'operazione**, non alla data di stampa. Senza corrispondenza per quella data: `ok: false`
  col motivo, mai un articolo inventato né quello vecchio.
- `riferimentoPerNatura`, `riferimentoNormativoXml` (≤ 100 caratteri, per `<RiferimentoNormativo>`),
  `riferimentoPerCodiceIva` (i codici standard del lotto L1: 4RE/10RE/22RE, CS22, ES10, EL15),
  `dicituraAllaData` (testo con la norma o, se manca, senza).

**Quale data.** Fattura: `data_emissione`. SAL: la data di emissione del SAL. Certificato di
pagamento: la sua data. Documento operativo: la sua `data`. Contratto di subappalto: la data di
stipula. Bozze create adesso e avvisi: oggi. **Da confermare col commercialista**: la fattura
differita di gennaio 2027 per consegne di dicembre 2026 cita il TU (data della fattura) o il DPR
(data delle operazioni)? Oggi il modulo usa la data della fattura.

## 5. Inventario dei riferimenti scritti a mano (30/11/2026)

Ricerca di «DPR 633», «633/72», «633/1972», «art. 17», «art. 10», «art. 15», «17-ter»,
«art. 74», «art. 8», «art. 21», «art. 26», «19-bis» su tutto il repository.

### 5.1 Agganciati al modulo (stampano la norma della data)

| Punto | Cosa stampa | Data usata |
|---|---|---|
| `supabase/functions/_shared/generateXML.ts` | `<RiferimentoNormativo>` per ogni natura (tabella `RIFERIMENTO_NORMATIVO` tolta) e la Causale dello split payment | `data_emissione` |
| `supabase/functions/generate-native-pdf/documentoHtml.ts` | note fiscali del PDF della fattura (natura + norma, split payment) | `data_emissione` |
| `supabase/functions/generate-sal-pdf/render.ts` | dicitura split payment / inversione contabile nel PDF del SAL | `data_emissione` del SAL |
| `supabase/functions/_shared/verbaleSalSub.ts` | istruzioni al subappaltatore nel benestare alla fatturazione | oggi |
| `src/lib/fatturazione/clausoleFattura.ts` + `CreaFatturaDialog.tsx` | clausole inversione contabile (lett. a, a-ter) e 4% prima casa | oggi (la fattura nasce oggi) |
| `src/lib/orders/generali/fatture.ts` | causali reverse charge e split payment del SAL; IVA della vendita (10%, 4%, esente) | oggi |
| `src/lib/appalto/fattura.ts` | causale reverse charge della fattura da rendiconto | `dataFattura`, oppure oggi |
| `src/lib/documentiOperativi/modello.ts` | «Inversione contabile, art. … : fattura senza IVA» (ODA, rendiconti) | `data` del documento |
| `src/lib/subappaltatori/contrattoSubappaltoHtml.ts` + `ContrattoSubappaltoPDF.tsx` | articolo «Fatturazione» e riga IVA del contratto | `dataStipula` |
| `src/lib/computo/stampeContabilita.ts`, `fatturaCertificato.ts` | split payment nel certificato di pagamento e nella fattura che ne nasce | data del certificato |
| `src/lib/fatturazione/calcoli.ts` | avviso «trasmessa entro 12 giorni (art. 21 c. 4)» | oggi |

Nel 2026 l'XML è identico, carattere per carattere, a prima (test). Alcuni testi dei documenti
cambiano forma anche nel 2026 («art. 17, comma 6, lettera a), DPR 633/1972» → «art. 17, c. 6,
lett. a), DPR 633/1972»): una sola forma per tutti, quella del modulo.

### 5.2 Nei file delle altre sessioni — elencati, non toccati

- `src/lib/contabilita/registroIva.ts`, `src/lib/contabilita/lipeXml.ts`,
  `src/components/contabilita/LiquidazioniIVA.tsx`: **nessun riferimento normativo stampato** (ricerca
  vuota). Il titolo di inapplicabilità nel registro (L17) andrà preso da `riferimentoPerNatura` /
  `riferimentoPerCodiceIva` con la data della registrazione.
- **`iva_codici` (lotto L1, ramo `claude/iva-codici-9138e3`, non su main)**: le descrizioni seminate da
  `iva_codici_precarica` contengono la norma: «Reverse charge edilizia art. 17 c. 6 — 4%/10%/22%»,
  «Esente art. 10», «Escluso art. 15». Sono righe del database per azienda, scritte una volta: dal
  2027 resteranno vecchie. Proposta per chi assegna: togliere la norma dalla descrizione («Reverse
  charge edilizia — 4%», «Esente», «Escluso») e stamparla da `riferimentoPerCodiceIva(codice, data)`;
  per le aziende già precaricate, un `UPDATE` delle sole descrizioni standard non modificate.
- Motore SQL della liquidazione (`liquidazione_iva_periodo`) e `iva_riepilogo_registri`: sono nelle
  sessioni L2/L7, non nel mio ramo; da controllare lì con la stessa ricerca.

### 5.3 Etichette dell'interfaccia (non stampate sui documenti) — da sistemare dopo

Non finiscono su un documento fiscale, ma dal 2027 mostreranno all'utente un articolo abrogato:

- `src/types/fatturazione.ts`: `REGIMI_FISCALI` (RF05, RF06, RF07, RF10, RF11, RF16 col DPR; RF13,
  RF15, RF19 con altre fonti che le specifiche v1.10 aggiornano; manca RF21), `NATURE_IVA` (N1-N7
  con l'articolo), `TIPI_DOCUMENTO` TD19, TD24, TD25.
- `src/pages/azienda/fatturazione/editor/EditorRigheSection.tsx`: la tendina delle nature (N1, N2.1,
  N3.x, N4, N6.x con l'articolo).
- `src/lib/fatturazione/xmlLeggibile.ts` (TD19, TD25), `fatturaRicevutaHtml.ts` (TD19),
  `integrazioneRicevuta.ts`, `DocumentiFiscaliList.tsx`, `EditorDocumento.tsx` («art. 17 c. 2»).
- `ImpostazioniFatturazione.tsx` («art. 17-ter DPR 633/72», con le traduzioni nei dizionari
  `src/lib/campo/lingua/dizionari/*.ts`, 3 voci per lingua).
- Testi d'aiuto: `fatture.ts` (`IVA_VENDITA`, «Art. 10 n. 8-bis»), `clausoleFattura.ts` (trattenuta,
  «art. 6, c. 3»), `OdaDettagliCard.tsx` («Art. 17 c. 6, senza indicare la lettera»).

### 5.4 Contenuti che non sono documenti dell'azienda

- **Prompt AI**: `supabase/functions/ai-brain-seed-universal/index.ts` (la dicitura «reverse charge ex
  art.17 c.6 DPR 633/72» che l'AI suggerisce di scrivere in fattura: **da aggiornare prima del 2027**),
  le persone AI nelle migrazioni `20260504230000`, `20260504250000`, `20260505100000`,
  `20270201000100` e `scripts/mp_personas_19_prompts.sql`.
- **Sito e blog**: `src/data/blogPost*.ts`, `functions/_blog-bodies.js`, `functions/_middleware.js`,
  `src/pages/funzionalita/RegistroIva.tsx`, `RitenuteGaranzia.tsx`, `OrdiniAcquisto.tsx`. Due errori
  già oggi: `OrdiniAcquisto.tsx` e `RitenuteGaranzia.tsx` chiamano «art. 17 ter» il reverse charge
  edilizio e una «ritenuta 4% INPS» (il 17-ter è lo split payment).
- **Listini e cataloghi**: `20261027120000_fv_modulo_wave1.sql` («DPR 633/72 - Tab. A III» su una
  riga di sconto IVA del fotovoltaico), `20260506*_kebei_*` (listino di un cliente).
- **Commenti nel codice e nelle migrazioni**: `invia-sdi/index.ts`, `salvaFatturaRicevuta.ts`,
  `fatturaDaDdt.ts`, `appalto/fattura.ts`, migrazioni `20280924…`, `20281021…`, `20281028…`
  (anche un `COMMENT ON COLUMN`), `20281031…`, `20290709…`. Non stampati: si possono lasciare.
- **Test e fixture**: le stringhe del DPR nei test di riconoscimento del testo delle note di credito
  (`notaCreditoRiferimentiDalTesto`, `notaCreditoProposta`) sono testi di fatture ricevute e devono
  restare; lo schema XSD della FatturaPA.

## 6. Prove

- `src/test/logic/riferimentiNormativiIva.test.ts` — 19 test (23 casi con le varianti): lo stesso codice IVA (ES10, EL15,
  4RE, 22re, CS22) con data 15/12/2026 e 15/01/2027 dà due riferimenti diversi; il confine
  31/12 → 01/01 giorno per giorno, anche con l'ora; una fattispecie sconosciuta, un codice
  imponibile, la Tabella A nel 2027, le nature N6.5/N6.6/N6.8 nel 2027 e una data non valida
  **si fermano** senza articolo; la tabella non ha versioni sovrapposte né DPR nel 2027; nel 2026
  l'XML è identico alla tabella di prima; i testi dei documenti seguono la data.
- `src/test/logic/fatturaPaXml.test.ts` — la stessa fattura N6.3 datata 31/12/2026 e 01/01/2027,
  passata dallo schema XSD ufficiale: «art. 17 c.6 lett. a DPR 633/72» e «art. 64 c.6 lett. a
  D.Lgs. 10/2026»; una N6.5 del 2027 esce senza `RiferimentoNormativo`.
- 68 file di test che importano i file toccati: 818 passati, 5 rossi in 2 file che non toccano
  questo lavoro (`salDocument`: 403 dal gestore dei permessi; `faseVendutoSoloConImporti`: elenca
  `avanzamentoDelGiorno.ts`, non toccato). I test React non sono stati eseguiti nel worktree (due
  copie di React).

## 7. Da decidere / da fare

1. **Il commercialista**: fattura differita a cavallo d'anno (§4); la Tabella A del TU numero per
   numero; se le lett. e)-i) dell'art. 64 c. 6 sono state prorogate.
2. **L1**: togliere la norma dalle descrizioni di `iva_codici` (§5.2).
3. **L17**: il titolo di inapplicabilità nel registro da `riferimentoPerNatura` con la data della
   registrazione.
4. **Etichette dell'interfaccia** (§5.3) e **prompt AI** (§5.4) prima del 31/12/2026.
5. **Deploy**: le edge function che importano il modulo (`invia-sdi` via `generateXML`,
   `generate-native-pdf`, `generate-sal-pdf`, chi usa `verbaleSalSub`) vanno ripubblicate: il job
   guarda solo `supabase/functions/`, e una modifica futura al solo `shared/fiscale/` non le
   ripubblicherebbe (CLAUDE.md, «Trappola»).
