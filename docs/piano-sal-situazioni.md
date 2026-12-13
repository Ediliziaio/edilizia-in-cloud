# Piano: il SAL in tutte le situazioni

07/12/2026. Nasce da un caso reale (accordo quadro di un'impresa cliente con un comune,
36 cantieri sotto un solo contratto da circa 85.000 €; gli importi del documento sono di esempio): l'ultima contabilità è stata preparata
**fuori** dal gestionale, perché nessuno dei motori attuali sa fare quel SAL da solo.

Questo documento elenca le situazioni reali in cui un'impresa edile emette (o riceve) un SAL,
lo schema di calcolo di ognuna e una sola logica di sviluppo che le copra tutte. Completa
`piano-sal-standard.md` (il SAL della commessa privata singola), non lo sostituisce.

> Le regole di legge citate (D.Lgs. 36/2023, L. 136/2010) sono la lettura corrente: prima di
> scrivere un controllo bloccante, verificarle sul testo vigente.

---

## 0. L'idea in una riga

Un SAL è sempre la stessa cosa: **righe di lavoro maturato** (da fonti diverse) → **regole del
contratto** (ribasso, sicurezza, ritenute, anticipazione, tetto) → **importo da pagare adesso**.
Cambiano solo *da dove vengono le righe* e *quali regole del contratto si applicano*.

```mermaid
flowchart LR
  subgraph FONTI["Da dove vengono le righe"]
    A["% avanzamento fasi"]
    B["Misure su computo / elenco prezzi"]
    C["Economia: ore, mezzi, materiali"]
    D["Varianti / atti aggiuntivi"]
    E["Commesse figlie"]
  end
  FONTI --> L["Righe del SAL<br/>(progressive)"]
  L --> R["Regole del contratto<br/>ribasso · sicurezza · tetto"]
  R --> C1["Stato d'avanzamento<br/>(quanto vale il lavoro fatto)"]
  C1 --> CP["Certificato di pagamento<br/>− ritenute − anticipazione − SAL precedenti − penali"]
  CP --> F["Fattura / rata<br/>IVA, split payment, reverse charge"]
```

---

## 1. Le situazioni

| # | Situazione | Esempio | Chi paga | Motore oggi | Copertura |
|---|---|---|---|---|---|
| S1 | Privato, a corpo, a percentuale | Ristrutturazione appartamento | Privato | `sal_records` | ✅ buona |
| S2 | Privato, a misura su computo | Rifacimento facciata con computo | Privato / condominio | `sal_records` + `lp_*` | 🟡 a metà |
| S3 | Privato con varianti ed extra | Cliente aggiunge un bagno in corsa | Privato | `sal_records` + atti | 🟡 |
| S4 | Appalto pubblico, un solo cantiere | Scuola, a misura, gara vinta | Ente pubblico | `lp_*` / generale | 🟡 c'è, mai usato |
| S5 | **Accordo quadro / manutenzione con tanti interventi** | **caso pilota (comune)** | Ente pubblico | generale + rendiconto | 🔴 manca il ponte |
| S6 | Lavori in economia puri | Pronto intervento, noli a caldo | Ente / privato | `appalto_sal` | 🟡 senza ribasso né tetto |
| S7 | Siamo subappaltatori di un'altra impresa | Impresa A ci subaffida il cappotto | Impresa principale | `sal_records` | 🟡 mancano le ritenute private |
| S8 | Abbiamo noi dei subappaltatori | Diamo in sub l'impianto elettrico | Noi | `sal_subappaltatori` | 🟡 DURC e art. 119 mancanti |
| S9 | Appalto preso a metà | SAL 1-3 già emessi con altro programma | — | nessuno | 🔴 manca |
| S10 | Chiusura | SAL finale, conto finale, CRE / collaudo | — | nessuno | 🔴 manca |

---

## S1 — Privato a corpo, a percentuale

Il caso più frequente. Contratto «a corpo», l'avanzamento è una percentuale per fase.

```mermaid
flowchart LR
  F["Fasi della commessa<br/>Demolizioni 100%<br/>Impianti 60%<br/>Finiture 0%"] --> V["Valore maturato<br/>Σ venduto fase × %"]
  V --> M["− SAL precedenti"]
  M --> A["− acconto già incassato<br/>(quota da scalare)"]
  A --> T["Importo del SAL"] --> FA["Fattura<br/>IVA 10% / 22%"]
```

**Schema numerico**

| Riga | Importo |
|---|---|
| Valore contratto | 50.000,00 |
| Maturato progressivo (Σ fase × %) | 30.000,00 |
| − SAL precedenti | 15.000,00 |
| − quota acconto da recuperare (30% × 15.000) | 4.500,00 |
| **= SAL di questo periodo** | **10.500,00** |

**Da fare:** niente di nuovo, solo la blindatura (fase 1) e il legame voce ↔ fase già previsto
da `piano-sal-standard.md`.

---

## S2 — Privato a misura su computo

Le righe vengono dal computo: quantità misurata × prezzo unitario.

```mermaid
flowchart LR
  C["Computo<br/>voce · UM · prezzo"] --> LM["Libretto misure<br/>quantità per data"]
  LM --> P["Progressivo per voce<br/>q. totale × prezzo"]
  P --> S["SAL = progressivo − precedenti"]
```

| Voce | UM | Prezzo | Q. progressiva | Importo progressivo |
|---|---|---|---|---|
| Intonaco | m² | 18,00 | 420 | 7.560,00 |
| Ponteggio | m² | 9,50 | 600 | 5.700,00 |
| **Totale lavori** | | | | **13.260,00** |
| − SAL precedenti | | | | 6.000,00 |
| **= SAL** | | | | **7.260,00** |

**Da fare:** portare il libretto delle misure (oggi sepolto nella «contabilità lavori pubblici»)
dentro la sezione SAL della commessa. Il motore resta uno: la fonte delle righe è «misure».

---

## S3 — Varianti ed extra

Una variante non è un SAL: è un **atto** che alza il valore del contratto e porta voci nuove.
Il SAL le legge come una fonte in più.

```mermaid
flowchart LR
  K["Contratto 50.000"] --> T["Valore aggiornato 58.000"]
  V["Variante n.1 +8.000<br/>firmata dal cliente"] --> T
  T --> S["Il SAL ha due gruppi di righe:<br/>contratto + variante"]
```

**Regola:** una variante non firmata non entra nel SAL (riga visibile ma «in attesa»).

---

## S4 — Appalto pubblico, un solo cantiere

Qui entra tutta la parte di legge. Gli importi lavori subiscono il ribasso d'asta, la sicurezza
**no**; ritenuta 0,50% a garanzia; recupero dell'anticipazione; IVA in split payment.

```mermaid
flowchart TD
  M["Lavori a misura eseguiti (lordo)"] --> RB["− ribasso d'asta %"]
  RB --> N["Lavori netti"]
  OS["Oneri sicurezza<br/>(NON ribassati)"] --> TOT
  N --> TOT["Totale lavori progressivo"]
  TOT --> RT["− ritenuta 0,50% (svincolata al collaudo)"]
  RT --> PR["− certificati precedenti"]
  PR --> AN["− recupero anticipazione (pro quota)"]
  AN --> PE["− penali"]
  PE --> CP["= CERTIFICATO DI PAGAMENTO n."]
  CP --> FA["Fattura elettronica<br/>imponibile + IVA (split payment)<br/>CIG / CUP obbligatori"]
```

**Schema numerico** (base 100.000, ribasso 10%, sicurezza 3.000, anticipazione 20%)

| Riga | Importo |
|---|---|
| Lavori eseguiti a prezzi di contratto (lordo) | 40.000,00 |
| − ribasso 10% | 4.000,00 |
| = lavori netti | 36.000,00 |
| + sicurezza maturata (40% di 3.000) | 1.200,00 |
| = totale progressivo | 37.200,00 |
| − ritenuta 0,50% | 186,00 |
| = netto progressivo | 37.014,00 |
| − certificati precedenti | 18.000,00 |
| − recupero anticipazione (20% × 19.014) | 3.802,80 |
| **= certificato di pagamento** | **15.211,20** |
| IVA 22% (versata dall'ente, split payment) | 3.346,46 |

**Documenti obbligatori:** libretto delle misure, registro di contabilità, sommario, stato
d'avanzamento, certificato di pagamento. A fine lavori: conto finale e certificato di regolare
esecuzione / collaudo (S10).

**Da fare:** è il motore della commessa generale + `lp_*`. Va unito in un solo percorso e serve
il **certificato di pagamento come documento separato** dallo stato d'avanzamento.

---

## S5 — Accordo quadro / manutenzione con tanti interventi (il caso pilota)

Un contratto con un **tetto di spesa** (85.000,00 €) e tanti piccoli interventi ordinati via via
(36 cantieri). Ogni intervento è contabilizzato **a misura su elenco prezzi** e/o **in
economia** (ore, mezzi, materiali). Il SAL è **periodico** e raggruppa tutti gli interventi del
periodo, cantiere per cantiere.

```mermaid
flowchart TD
  AQ["ACCORDO QUADRO (commessa generale)<br/>tetto 85.000,00 · ribasso 5% · CIG · split payment"]
  AQ --> O1["Ordine di lavoro 1<br/>Via Valotti"]
  AQ --> O2["Ordine di lavoro 2<br/>Parco X"]
  AQ --> O3["… 36 interventi"]
  O1 --> R1["Misure su elenco prezzi"]
  O1 --> E1["Economia: ore · mezzi · materiali"]
  O2 --> R2["Misure"]
  O3 --> E3["Economia"]
  R1 & E1 & R2 & E3 --> SAL["SAL periodico della generale<br/>riepilogo per intervento"]
  SAL --> TET{"Supera il residuo<br/>del tetto?"}
  TET -- sì --> STOP["Blocco: serve atto aggiuntivo<br/>(quinto d'obbligo)"]
  TET -- no --> CP["Certificato di pagamento"]
```

**Schema numerico** (l'ultima contabilità preparata il 07/12/2026)

| Riga | Importo |
|---|---|
| Valore contratto (89.473,68 − 5%) | 85.000,00 |
| Già certificato fuori dal gestionale | 67.500,00 |
| **Residuo disponibile** | **17.500,00** |
| Lavori del periodo (36 interventi, economia ripartita) | 17.500,00 |
| − ritenuta 0,50% | 87,50 |
| **= certificato di pagamento** | **17.412,50** |

**Cosa manca oggi, in ordine:**
1. il SAL della generale non accetta righe **in economia** dalle commesse figlie (ammette solo
   avanzamento, misure, sicurezza);
2. il **già certificato** fuori dal gestionale non si può inserire (vedi S9);
3. il **tetto** è controllato solo dall'interfaccia;
4. manca il **riepilogo per intervento** nel PDF (quello che il Comune vuole vedere);
5. manca l'**esportazione Excel** nel formato della stazione appaltante.

---

## S6 — Lavori in economia puri

Nessun computo: si paga a ore, noli e materiali da listino, con ricarico per spese generali e
utile sui materiali.

```mermaid
flowchart LR
  RP["Rapportini<br/>ore per qualifica"] --> RE["Rendiconto del periodo"]
  NL["Noli / mezzi"] --> RE
  MT["Materiali da DDT"] --> RE
  RE --> PZ["× tariffe di contratto<br/>(− ribasso se pubblico)"]
  PZ --> RIC["+ spese generali e utile su materiali (es. 26,5%)"]
  RIC --> SAL["SAL in economia"]
```

| Riga | Calcolo | Importo |
|---|---|---|
| Operaio qualificato | 120 h × 31,71 | 3.805,20 |
| Nolo escavatore | 16 h × 55,00 | 880,00 |
| Materiali | 1.200,00 × 1,265 | 1.518,00 |
| **Totale** | | **6.203,20** |

**Da fare:** `appalto_sal` funziona ma non applica il ribasso, non ha tetto né CIG. Diventa una
**fonte di righe** del motore unico invece di un motore a sé.

---

## S7 — Siamo subappaltatori di un'altra impresa

Il committente è un'impresa privata. Di solito trattiene una **ritenuta a garanzia del 5–10%**
fino al collaudo, e spesso c'è il **reverse charge** IVA (servizi edili tra imprese).

```mermaid
flowchart LR
  M["Lavori maturati"] --> RG["− ritenuta di garanzia 5-10%"]
  RG --> PR["− SAL precedenti"]
  PR --> F["Fattura in reverse charge<br/>(N6.7, senza IVA)"]
  RG -.-> SV["Ritenute accumulate<br/>da incassare al collaudo"]
```

**Da fare:** ritenuta con percentuale libera (non 0,5% fisso), registro delle ritenute da
incassare con data prevista di svincolo, natura IVA del contratto che passa in fattura.

---

## S8 — Abbiamo noi dei subappaltatori (lato costi)

Il SAL del subappaltatore è lo specchio: noi riceviamo il suo SAL, lo verifichiamo, diamo il
benestare e paghiamo. Negli appalti pubblici il suo importo deve comparire anche nel nostro SAL
verso l'ente.

```mermaid
flowchart TD
  SUB["SAL del subappaltatore<br/>(misure sue)"] --> VER["Verifica quantità<br/>contro le nostre misure"]
  VER --> DURC{"DURC valido?"}
  DURC -- no --> BLK["Pagamento bloccato"]
  DURC -- sì --> BEN["Benestare"]
  BEN --> FAT["Fattura del sub<br/>(CIG, conto dedicato)"]
  FAT --> PAG["Pagamento tracciato<br/>L. 136/2010"]
  BEN -.-> NOS["Quota del sub nel NOSTRO SAL all'ente<br/>(art. 119, pagamento diretto se previsto)"]
```

**Da fare:** DURC da avviso a blocco (il dato `should_block_payments` è già calcolato e nessuno
lo legge), CIG e conto dedicato sul contratto di subappalto, quota del sub nel SAL della
generale.

---

## S9 — Appalto preso a metà

L'impresa arriva sul gestionale con SAL già emessi altrove. Senza un **saldo di apertura** il
primo SAL del gestionale è sbagliato (numero 1 invece di 4, nessun precedente da scalare).

```mermaid
flowchart LR
  AP["Saldo di apertura<br/>ultimo SAL n. 3<br/>certificato 67.500,00<br/>ritenute 337,50<br/>anticipazione recuperata …"] --> S4["SAL n. 4 nel gestionale<br/>parte da lì"]
```

**Da fare:** una riga «SAL esterni» sul contratto (numero, data, importi progressivi), usata
come precedente da ogni calcolo. Non è un SAL vero: non genera fatture né rate.

---

## S10 — Chiusura

```mermaid
flowchart LR
  UL["Ultimo SAL"] --> CF["Conto finale<br/>totale lavori − tutti i certificati"]
  CF --> CRE["CRE / collaudo"]
  CRE --> SV["Svincolo ritenute<br/>(0,5% pubblico, 5-10% privato)"]
  SV --> RS["Rata di saldo"]
  CRE --> CA["Svincolo cauzione definitiva"]
```

**Da fare:** il flag «SAL finale» (oggi è solo un'etichetta), il conto finale come documento, la
rata di saldo che matura al CRE con le ritenute accumulate.

---

## 2. La logica di sviluppo: un motore, tante fonti

Oggi ci sono quattro motori (`sal_records`, `generale_sal`, `appalto_sal`, `lp_sal`) con tre
registri delle ritenute, due listini e due tetti. Non vanno riscritti: vanno fatti convergere su
**tre pezzi**.

```mermaid
flowchart TB
  subgraph K["1 · CONTRATTO (uno per commessa o generale)"]
    K1["tipo: privato / pubblico / subappalto ricevuto<br/>valore, tetto, ribasso, sicurezza<br/>ritenuta % (scelta, non predefinita)<br/>anticipazione, CIG/CUP, IVA (split / reverse)<br/>saldo di apertura (S9)"]
  end
  subgraph S["2 · DOCUMENTO SAL (sal_records, l'unico)"]
    S1["righe con FONTE:<br/>avanzamento · misure · economia · sicurezza · variante · figlia"]
    S2["stato: bozza → emesso → firmato → fatturato<br/>emesso = intoccabile nel database"]
  end
  subgraph C["3 · CERTIFICATO DI PAGAMENTO"]
    C1["calcolato dal database:<br/>progressivo − ritenute − precedenti − anticipazione − penali<br/>controllo tetto"]
  end
  K --> S --> C --> FT["Fattura / rata"]
```

**Principi:**
- **Il calcolo sta nel database**, una sola funzione: l'interfaccia mostra, non calcola. Così
  PDF, fattura, Excel e bot dicono lo stesso numero.
- **Il contratto decide le regole**: le situazioni S1–S10 non sono schermate diverse, sono
  contratti con regole diverse accese o spente (ribasso, split payment, ritenuta…).
- **Le fonti sono intercambiabili**: un intervento del caso pilota può avere misure *e* economia
  nella stessa riga di riepilogo.
- **Emesso vuol dire chiuso**: si corregge solo annullando e riemettendo, con traccia.

## 3. Fasi di sviluppo

| Fase | Contenuto | Situazioni sbloccate | Dimensione |
|---|---|---|---|
| **1. Blindatura** | SAL emesso intoccabile, tetto nel database, ritenuta scelta, CIG/CUP sulla bozza, una sola bozza per commessa | tutte (protezione) | piccola |
| **2. Contratto unico** | campi mancanti sul contratto (tipo, IVA, ritenuta libera, saldo di apertura); `appalto_contratti` e `generale_contratti` letti dallo stesso calcolo | S7, S9 | media |
| **3. Fonti nel SAL** | righe «economia» e «figlia» nel SAL della generale; libretto misure nella sezione SAL | **S5**, S2, S6 | media |
| **4. Certificato di pagamento** | documento separato, PDF con riepilogo per intervento, esportazione Excel | S4, S5 | media |
| **5. Chiusura** | SAL finale, conto finale, CRE, svincolo ritenute, rata di saldo | S10 | media |
| **6. Subappalti** | DURC bloccante, tracciabilità, quota sub nel SAL all'ente | S8 | grande (normativa) |
| **7. Pulizia** | 61 SAL su commesse cancellate, numerazione, «SAL automatico» e tabella `sal` da togliere | — | piccola |

Ogni fase si collauda su una commessa vera della Demo Azienda 2 e, per la 3 e la 4, rifacendo
nel gestionale l'ultima contabilità del caso pilota: deve uscire **17.500,00 / 17.412,50** senza
script esterni.
