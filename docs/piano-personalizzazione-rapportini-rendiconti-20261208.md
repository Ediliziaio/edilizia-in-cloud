# Personalizzazione di rapportini, moduli e rendiconti — piano

08/12/2026. Fotografia di com'è oggi, cosa manca, e in che ordine si costruisce.

## 1. Com'è oggi

### Le scelte dell'azienda che esistono
| Dove | Cosa si decide | File |
| --- | --- | --- |
| Impostazioni → Rapportini e presenze | chi compila (ognuno / il capo / ore proprie), da dove arrivano le ore (capo o timbrature), soglia di scostamento, giorni indietro | `src/components/settings/RegoleCampoConfig.tsx`, `src/lib/campo/regoleCampo.ts` |
| stessa pagina | interventi brevi (firma, stato finale), avviso di domani, posizione delle timbrature, bozza serale del giornale | `InterventiCampoConfig`, `AvvisoDomaniConfig`, `PosizioneTimbratureConfig`, `BozzaGiornaleSerale` |
| stessa pagina | voci di rapportino: nome, unità, costo, vendita, attivo | `src/components/settings/VociRapportinoConfig.tsx` |
| stessa pagina | il **modulo** del rapportino e i modelli di **verbale** | `src/components/settings/ModuliCantiereConfig.tsx` |
| Impostazioni → Modelli PDF | aspetto e testi di 7 tipi di documento, fra cui `rapportino`, `fine_lavori`, `economia`, `trasporti` | `src/pages/azienda/settings/SettingsModelliPdf.tsx` |
| Impostazioni → Campi personalizzati | campi propri su contatti, preventivi, attività, variazioni (impianto separato) | `src/components/settings/CustomFieldsConfig.tsx`, tabella `marketing_custom_fields` |

### Il modulo del rapportino
`moduli_cantiere` (`20281113100000_moduli_cantiere.sql`), schema in `supabase/functions/_shared/moduliCantiere.ts`:
- blocchi standard accesi o spenti: fasi, materiali, mezzi, foto, straordinario, avanzamento;
- rilevazioni mezzi (ore, litri, consumo);
- fino a **30 campi propri**, ognuno con: tipo (text, textarea, number, date, select, multiselect, boolean), obbligatorietà, opzioni, aiuto, unità, **chi** (tutti/capo), **ditte** (tutti/dipendenti/subappaltatori), **quando** (giornaliero/fine lavori/sempre), **livello** (rapportino o fase), **stampa** (mai/interno/cliente), archiviazione;
- verbale: titolo, fino a 30 voci, compilabile dal telefono;
- preset di partenza: edile, serramenti, impianti (rapportino); generico, serramenti, fotovoltaico, impianti (verbale).

I valori stanno nel documento (`campo_rapportini.campi_extra`) con etichetta e tipo: cambiare il modello non riscrive il passato. `moduli_cantiere_uso` dice quanti documenti usano già un campo.

### Il materiale usato: c'è già, nativo
Il blocco `materiali` del rapportino registra **nome, quantità, unità, fase** e, quando c'è, l'articolo del computo (`order_item_id`) o del magazzino (`stock_item_id`) — `src/lib/campo/rapportinoMaterials.ts`, colonna `campo_rapportini.materiali_usati`. Unità normalizzate (m², m³, pz, kg, l, sacco, confezione). Da lì partono lo scarico di magazzino e i materiali da regolarizzare.

Però: l'impresa che lavora a rendiconto (Vulcano) non lo usa mai — 0 rapportini su 104 — e scrive tutto nelle `rapportino_voci_libere`. Il materiale a quantità, quindi, oggi esiste in due posti con regole diverse.

### Dove finiscono i campi propri creati
Compilazione (app di cantiere e modulo dell'ufficio) → lettura nella card → **totali per commessa** (`TotaliCampiCommessa`, `20281113110000_rapportini_campi_totali`) → **export Excel** (una colonna per campo e per fase) → **PDF** se `stampa ≠ mai` → correzione con storico.

Non finiscono in: filtri e ricerca degli elenchi, scelta/ordine delle colonne, automazioni, Silvio, controllo di gestione, liste, cruscotti.

### I rendiconti
- **giornaliero** e **di periodo**: modello PDF `economia`, oppure `trasporti` se il giorno è di soli viaggi (`src/lib/documentiOperativi/preparaRendicontoGiornaliero.ts`);
- **d'appalto (SAL)**: `src/components/orders/RendicontoAppaltoPDF.tsx`, stile **fisso**: prende solo logo e colore dall'anagrafica, non passa dai Modelli PDF.

### Quanto è usato davvero (DB, 08/12/2026, rimisurato dal lotto 7)
58 aziende. **3** hanno un modulo di rapportino (11 campi in tutto), **2** un modulo di verbale
(17 campi). **48 rapportini su 4.445** hanno campi propri, in **4** aziende. Modelli PDF toccati:
rapportino 2, fine lavori 1, economia 2, trasporti 2. Campi personalizzati (altro impianto): 60 su
contatti in 3 aziende, 1 su preventivi, 1 su attività, 1 su variazioni.

**Il numero che spiega gli altri: solo 10 aziende su 58 hanno almeno un rapportino.** Dove i
rapportini ci sono, il modulo manca quasi sempre.

| settore in anagrafica | aziende | con rapportini | rapportini | con un modulo |
| --- | ---: | ---: | ---: | ---: |
| altro | 27 | 3 | 40 | 1 |
| ristrutturazioni | 13 | 4 | 119 | 1 |
| serramenti | 8 | 2 | 4.284 | 1 |
| fotovoltaico | 7 | 1 | 1 | 0 |
| bagni | 2 | 0 | — | 0 |
| infissi | 1 | 0 | — | 0 |
| tetti, pittura | 0 | — | — | — |

Il settore è già dichiarato in anagrafica (`companies.sector`, enum `company_sector`: serramenti,
infissi, bagni, tetti, fotovoltaico, pittura, ristrutturazioni, altro) e nessuno lo usava per
proporre niente. Da qui la scelta dei modelli di settore del lotto 7: otto modelli di rapportino,
uno per ogni valore dell'enum (più impianti e movimento terra, mestieri veri che l'enum non ha).

La macchina c'è; quasi nessuno la usa. Le due ragioni, sotto: un modulo solo per azienda, e nessuno
sa che esiste.

## 2. Cosa manca

### M1 — Un solo modulo di rapportino per azienda
`moduli_cantiere_un_rapportino` è unico su `company_id`: un'impresa che fa edile **e** serramenti non può avere due moduli, né scegliere il modulo per tipo di commessa, per committente o per lavorazione. I verbali possono essere più d'uno, ma non si scelgono per commessa (si prende il primo pronto). È il limite che spiega i 3 su 58.

### M2 — Due registri di campi personalizzati che non si parlano
`marketing_custom_fields` (contatti, preventivi, attività, variazioni: con cartelle, sezioni, alias, obbligatorietà, storico) e `moduli_cantiere` (rapportini e verbali) sono impianti separati. Un campo creato nel modulo del rapportino **non** compare in «Campi personalizzati», e `object_type` non prevede `rapportino`. Chi cerca i suoi campi li trova in due posti con due interfacce diverse.

### M3 — Il rendiconto d'appalto fuori dai Modelli PDF
Carattere, margini, clausole, piè di pagina, firma: impostati su tutti gli altri documenti, ignorati dal rendiconto d'appalto. E non esiste un tipo `rendiconto`: chi vuole personalizzare il rendiconto giornaliero deve indovinare che si chiama «Lavori in economia».

### M4 — Le etichette dei campi propri non si traducono
`src/components/campo/CampiModulo.tsx` passa `c.etichetta` grezza al renderer, mentre l'app di cantiere ha una decina di dizionari: l'operaio che lavora in arabo, rumeno, albanese o spagnolo legge «Misure da ricontrollare» in italiano.

### M5 — Il materiale usato non è configurabile
Il blocco si accende o si spegne, e basta. Manca: da dove si scelgono i materiali (computo / magazzino / liberi, o tutti), unità ammesse per azienda, quantità obbligatoria, prezzo visibile o no, e **campi propri a livello di riga di materiale** (oggi un campo può stare sul rapportino o sulla fase, non sulla riga).

### M6 — I campi propri non si vedono fuori dal rapportino
Nessuna scelta/ordine delle colonne negli elenchi dei rapportini (l'impianto condiviso esiste e non è agganciato), nessun filtro per valore di campo, export a 5 colonne fisse più i campi, nessun totale nei cruscotti o nel controllo di gestione.

### M7 — Niente modello per il rapporto di periodo al committente
Il PDF di periodo riusa l'economia: non si può dare un'intestazione per committente, un ordine di colonne proprio, né un raggruppamento scelto (per giorno, per persona, per voce).

### M8 — Nessuna strada verso l'adozione
Non c'è una proposta al primo rapportino («il tuo settore è edile: parti da questo modulo?»), nessun legame col settore già dichiarato in anagrafica, nessuna libreria di settore condivisa, nessun modo di provare il modulo su un rapportino finto, nessuna copia di un modulo fra aziende.

### M9 — Il verbale non si scegli per commessa
Più modelli di verbale ma nessuna assegnazione: `CampoVerbale` prende quello che trova.

## 3. Lo schema

```
                        ┌──────────────────────────────┐
                        │  REGISTRO DEI CAMPI (M2)     │
                        │  nome, tipo, unità, opzioni  │
                        │  una definizione, un posto   │
                        └───────────┬──────────────────┘
                                    │ usata da
        ┌───────────────────────────┼────────────────────────────┐
        ▼                           ▼                            ▼
┌───────────────┐          ┌────────────────┐           ┌────────────────┐
│ MODULI (M1)   │          │ CONTATTI,      │           │ RIGHE (M5)     │
│ rapportino,   │          │ PREVENTIVI,    │           │ materiali,     │
│ verbale       │          │ ATTIVITÀ…      │           │ voci, mezzi    │
│               │          └────────────────┘           └────────────────┘
│ ambito:       │
│  • azienda    │   assegnazione per tipo commessa / committente / lavorazione
│  • commessa   │
└──────┬────────┘
       │ compilato in cantiere (etichette tradotte, M4)
       ▼
┌──────────────────────────────────────────────┐
│ DOCUMENTO: campo_rapportini.campi_extra      │  ← etichetta e tipo dentro il valore
└──────┬───────────────────────────────┬───────┘
       │                               │
       ▼                               ▼
┌────────────────┐            ┌─────────────────────────────┐
│ LETTURA (M6)   │            │ STAMPA                      │
│ colonne scelte │            │ modello PDF per tipo (M3/M7)│
│ filtri, totali │            │ rapportino · fine lavori ·  │
│ export scelto  │            │ rendiconto giorno/periodo/  │
└────────────────┘            │ appalto · trasporti         │
                              └─────────────────────────────┘
```

Tre invarianti da non rompere mai:
1. **il valore resta nel documento** con la sua etichetta e il suo tipo: un modello cambiato non riscrive il passato;
2. **`stampa` comanda**: `mai` non esce dal gestionale, `interno` non va al cliente, `cliente` sì;
3. **senza scelte si lavora come oggi** (`SCHEMA_COME_OGGI`, `REGOLE_COME_OGGI`): nessuna azienda cambia comportamento finché non decide.

## 4. I lotti, in ordine

**Lotto 1 — Più moduli e scelta per commessa (M1, M9).** Togliere l'indice unico; `moduli_cantiere` prende `ambito` e un'assegnazione (tipo di commessa, committente, lavorazione) più il predefinito aziendale; `modulo_rapportino_per_ordine` risolve commessa → assegnazione → predefinito; elenco dei moduli in Impostazioni e selettore sulla commessa; lo stesso per il verbale. Migrazione idempotente, prova con insert vero in transazione annullata.

**Lotto 2 — Rendiconti nei Modelli PDF (M3, M7).** Tipi nuovi `rendiconto_giorno`, `rendiconto_periodo`, `rendiconto_appalto`; `RendicontoAppaltoPDF` e i due `preparaRendiconto*` passano dal modello; descrizioni chiare nella pagina; raggruppamento scelto per il periodo. Indipendente dal Lotto 1.

**Lotto 3 — Etichette nelle lingue del cantiere (M4).** `etichette?: Record<lingua, string>` sul `CampoModulo`, fallback all'italiano, traduzione proposta dall'AI (addebitata all'azienda, `aiRouterComplete`) e correggibile a mano. Indipendente.

**Lotto 4 — Materiali e righe configurabili (M5).** Sorgenti ammesse, unità dell'azienda, quantità obbligatoria, prezzo visibile; `livello: "riga_materiale"` nei campi propri. Dopo il Lotto 1.

**Lotto 5 — Registro unico dei campi (M2).** Vista `v_campi_personalizzati_azienda` che elenca i campi dei due impianti, scheda «Rapportini e verbali» dentro Campi personalizzati, controllo dei nomi doppi, nessuna duplicazione dello storage (i valori dei rapportini restano nel documento). Dopo i Lotti 1 e 4.

**Lotto 6 — I campi fuori dal rapportino (M6).** Colonne scelte e ordinabili negli elenchi (impianto condiviso), filtro per valore, export con scelta delle colonne, totali nei cruscotti. Dopo il Lotto 5.

**Lotto 7 — Adozione (M8). FATTO l'08/12/2026** (ramo `claude/adozione-moduli-cantiere-62dea3`,
migrazioni `20290826160000_moduli_cantiere_libreria_proposta` e
`20290826160100_moduli_cantiere_copia_fra_aziende`):
- **la proposta** nella scheda Rapportini della commessa (`ProponiModulo`), decisa dal server
  (`modulo_cantiere_proposta`): solo se l'azienda non ha un modulo, ha già almeno un rapportino, chi
  guarda può cambiare le impostazioni e nessuno ha già detto no. Porta all'editor col modello del
  settore già caricato nella bozza — **non lo accende**: senza Salva non cambia niente per nessuno.
  «No grazie» è definitivo (`moduli_cantiere_proposta`);
- **l'anteprima** su dati finti dall'editor, telefono e PDF, con le viste operaio/capo e
  interno/cliente (`anteprimaModulo.ts`, puro: niente database, niente `Math.random`);
- **la libreria di settore nel database** (`moduli_cantiere_libreria`, 8 modelli di rapportino e 4 di
  verbale), curata da Area superadmin → Impostazioni → Modelli di cantiere. Nel codice resta la copia
  di scorta (`moduliPreset.ts`), con gli stessi codici e un test che li tiene allineati;
- **la copia fra aziende** da scheda azienda → Onboarding (`modulo_cantiere_copia`): solo superadmin,
  traccia in `admin_audit_log`, e mai una sovrascrittura in silenzio (23505 → si chiede).

Resta da riconciliare con il lotto 1 (più moduli per azienda): oggi la proposta guarda «ha almeno un
modulo di rapportino» e la copia, quando l'azienda ne ha uno solo, lo tratta come il candidato da
sostituire. Con i moduli multipli vanno scelti il modulo di destinazione e, nella proposta, il
criterio di assegnazione.

## 5. Regole di lavoro per chi prende un lotto
- SQL idempotente, applicato con `apply_migration` e **riallineato** al nome del file (CLAUDE.md), in una chiamata MCP da sola.
- Una regola nuova si prova con un **insert vero** (con RETURNING) in transazione annullata, impersonando un utente dell'azienda.
- Colonna nuova su una tabella con GRANT per colonna (`campo_rapportini`, `order_work_phases`, `signature_requests`) → aggiungerla al GRANT **e** all'elenco delle colonne nel client.
- Niente push: li lancia il titolare.

## 6. Nota del Lotto 4 per il Lotto 5: materiali e voci libere sono due strade (misurate l'08/12/2026)

Il blocco `materiali` (`campo_rapportini.materiali_usati`) e le voci libere
(`rapportino_voci_libere`) raccolgono entrambi «cosa è stato consumato», con impianti diversi.
Il Lotto 4 **non** le ha unificate: qui ci sono i numeri letti dal database, perché il Lotto 5
decida con dei fatti.

**Chi usa cosa.**

| impianto | aziende | rapportini |
| --- | --- | --- |
| `materiali_usati` | 5 | 4.133 |
| `rapportino_voci_libere` | 4 | 77 (153 righe) |

Materiali: Demo Azienda 2 4.128 su 4.275, PAVING STONE 2 su 11, Demo Azienda 1 su 9,
PV COSTRUZIONI 1 su 7, Innovasol 1 su 1. Voci libere: Impresa Vulcano 66 su 106 — e **zero**
di quei 66 usa anche i materiali: è l'unica azienda che ha scelto l'altra strada per intero —
poi Demo Azienda 2 con 5, PV COSTRUZIONI 4, PAVING STONE 2.

**Cosa sono quelle 153 righe.** Unità: cad 38, h 29, a.c. 16, mq 15, ore 14, mc 7, kg 7, pz 7,
viaggio 5, pacco 3, ml 3, ble 2, rotolo 2, e una ciascuna gg, mq., fg, M2, ora. Circa 110 sono
materiale o forniture, 45 sono tempo (h, ore, gg): metà del traffico delle voci libere non è
materiale e non c'entra con un'eventuale unificazione.

**Cosa si perde usando le voci libere per il materiale.** `rapportino_voci_libere` non ha
`order_item_id` né `stock_item_id` — solo `tariffa_id`, `appalto_tariffa_id`, `company_cost_id`.
Quindi niente scarico dal magazzino (il trigger di `20290116220000` guarda `materiali_usati`),
niente «materiali da regolarizzare», nessun legame con l'articolo del computo e nessun consumo
per articolo nella commessa. Il controllo del Lotto 4 (provenienze, unità, obblighi, campi di
riga) vale solo sui materiali.

**Cosa si guadagna.** Le voci libere portano prezzo di costo e di vendita per riga, che
`materiali_usati` non ha: è il motivo per cui Vulcano le usa (rapportino economico).

**Conseguenza per il Lotto 5.** Unificare vuol dire aggiungere i riferimenti (articolo,
magazzino) alle voci libere oppure i prezzi ai materiali: sono due migrazioni diverse, e la
seconda tocca i soldi (`costo_manodopera` e il GRANT per colonna di `campo_rapportini`). Finché
non si decide, il registro dei campi tenga i due impianti distinti — come ha già fatto, col
motivo scritto in `VOCI_LIBERE_FUORI_DAL_REGISTRO`.

---

# Appendice — Confronto con la specifica «Motore unico Rapportini e Rendiconti» (v1.0)

08/12/2026. Il titolare ha portato una specifica funzionale (`Motore Rapportini e
Rendiconti EiC.pdf`, 16 pagine, più `motore_rapportini_schema.json`): catalogo di 17 blocchi
B01-B17, 13 modelli per mestiere, matrice mestieri × blocchi, listini a quattro livelli,
costruttore di rendiconti, casi limite, modello dati e una roadmap in tre fasi.

I tre principi della specifica **coincidono** con gli invarianti già scritti in questo piano:
il rapportino registra fatti e non prezzi; il prezzo si applica dopo, nel rendiconto, tramite
listini; tutto si configura, niente si programma. Il nostro impianto (`moduli_cantiere`,
`campi_extra`, voci libere, listino committente) è la stessa macchina vista da più vicino.

## I 17 blocchi: cosa c'è già

| Blocco | Stato oggi | Dove |
| --- | --- | --- |
| B01 Testata | **c'è** (commessa, data, compilatore, stato); mancano numerazione con prefisso e meteo | `campo_rapportini` |
| B02 Squadra e presenze | **c'è**, ed è ricco: chi compila, ore dalle timbrature, straordinario, ripartizione su fasi | `regoleCampo.ts`, `presenze` |
| B03 Fasi e lavorazioni | **c'è** (fasi e sottofasi, avanzamento, legame col computo) | `rapportinoFasi.ts` |
| B04 Quantità prodotte | **parziale**: avanzamento per fase sì; dimensioni lung×larg×alt, unità convertibili, doppia unità, quantità negative **no** | — |
| B05 Materiali | **c'è**; configurabile col lotto 4 | `rapportinoMaterials.ts` |
| B06 Mezzi e attrezzature | **c'è** (ore, litri, consumo, viaggi, km, costo orario, noleggi) | `rilevazioniMezzi.ts`, `mezzi_viaggi` |
| B07 Subappaltatori e noli | **parziale**: le ditte compilano, il filtro `ditte` esiste; DURC/POS con blocco **no** | — |
| B08 Eventi e condizioni | **parziale**: segnalazioni e lavori extra → fase; tipi configurabili, ore di fermo con responsabilità, variante automatica **no** | `segnalazione.ts` |
| B09 Sicurezza | **parziale**: checklist di cantiere c'è; riunione, near miss, infortunio, legame al POS **no** | `salvaChecklistSicurezza.ts` |
| B10 Qualità e collaudi | **c'è** come verbale di collaudo con voci configurabili; non conformità con azione correttiva **no** | moduli `verbale` |
| B11 Rifiuti e conferimenti | **non c'è**: nessun CER, nessun formulario | — |
| B12 Ubicazione e struttura | **non c'è**: l'albero lotto/edificio/piano/vano e la tratta progressiva non esistono; le sottofasi sono il parente più vicino | — |
| B13 Evidenze | **c'è**, ed è maturo: foto con geotag, filigrana, compressione, note vocali | `foto-*.ts`, `dettaTesto.ts` |
| B14 Firme | **c'è** (firma a dito, firma del cliente, richieste di firma con token) | `FirmaDito.tsx`, `signature_requests` |
| B15 Note e richieste | **parziale**: segnalazioni e fabbisogno acquisti; la nota che genera la richiesta d'acquisto **no** | — |
| B16 Intervento / assistenza | **c'è** (interventi brevi, firma, stato finale configurabile) | `InterventiCampoConfig.tsx` |
| B17 Campi personalizzati | **c'è** (7 tipi); mancano i tipi foto, firma, tabella e **calcolato con formula**, la condizione «mostrato solo se» e la visibilità per ruolo | `moduliCantiere.ts` |

Dieci blocchi su diciassette ci sono già, in forma matura. Quattro sono parziali, tre mancano
del tutto (B11 rifiuti, B12 ubicazione, e le parti avanzate di B04).

## Listini e prezzi: la distanza vera

La specifica chiede quattro livelli — **contratto/cantiere → committente → categoria di clienti →
listino base azienda** — e tre tipi di listino: costo, vendita, **cottimo**.

Oggi la catena è cantiere → committente → generale → a mano. Mancano:
- il livello **categoria di clienti** (zero occorrenze nel codice: «Grandi imprese», «Condomini»,
  «Privati», «Enti pubblici»);
- il tipo **cottimo** (zero occorrenze): è come si paga una squadra di posa o un subappaltatore,
  e senza di esso i mestieri a cottimo (ferraioli, posatori) non sono serviti;
- la **validità temporale** dichiarata sul listino committente, col prezzo scelto alla data del
  rapportino e non a quella della fattura;
- il **ricalcolo su richiesta con anteprima delle differenze** (il congelamento all'approvazione
  invece c'è già);
- **scaglioni** e **ribasso d'asta** sui prezzari pubblici.

## Le modalità economiche

A ore/economia ✓, a corpo/SAL ✓, a misura parziale, **a cottimo ✗**, **a giornata/forfait ✗**,
nolo a caldo/freddo parziale, misto da verificare. La specifica chiarisce una cosa che il nostro
impianto non dice: **la modalità è una proprietà della voce, non del rapportino** — nello stesso
cantiere convivono voci a ore, a misura e a corpo.

## Il costruttore di rendiconti

La specifica elenca 16 rendiconti pronti e un costruttore in sei passi (fonti → filtri →
raggruppamenti → listino → colonne → uscita) salvabile come modello. Oggi i rendiconti sono
pagine scritte a mano, una per tipo: il costruttore **non esiste**. È il pezzo più grosso ancora
da fare, e il lotto 6 (colonne, filtri, export) ne è il primo mattone.

## Altre differenze da registrare

- **Versioni dei modelli.** La specifica vuole che ogni rapportino resti legato alla versione del
  modello con cui è nato. Noi conserviamo etichetta e tipo dentro il valore — che risolve lo
  stesso problema in modo più economico — ma non abbiamo una versione esplicita.
- **Stati.** I nostri sono bozza, inviato, approvato, rifiutato. La specifica ne vuole sei:
  mancano `in_revisione` e `consolidato`; `rettificato` è coperto in parte da
  `rapportino_correggi` e dallo storico `rapportino_modifiche`.
- **Wizard di avvio a 5 domande.** Il lotto 7 propone il preset dal settore: la specifica chiede
  cinque domande (mestiere, come vieni pagato, chi compila, cosa misuri, chi firma). Il lotto 7
  va esteso a questo, è la stessa cosa fatta meglio.
- **Offline, dettatura vocale, lingue**: già nostri, e maturi.
- **Casi limite.** Dei 19 elencati, sono già coperti: operaio su più cantieri, squadra mista,
  mezzo condiviso, materiale al volo con scontrino, correzione dopo l'approvazione, cliente che
  non firma, nessun segnale, compilatore poco pratico, squadre straniere (col lotto 3). Restano
  scoperti: materiale di consumo a forfait, cantiere interno «Generale» per i lavori fuori
  commessa, quantità negative, prezzo a corpo col controllo del margine per riga, prezzario con
  ribasso d'asta, modello di stampa per committente (il lotto 2 ci arriva vicino).

## Come si allinea la nostra roadmap alle tre fasi della specifica

- **Fase 1 (nucleo)** — la specifica la dà per il minimo vendibile; da noi è **in gran parte già
  in produzione**. I lotti 1-5, ora sui rami, chiudono ciò che le mancava: più modelli per
  azienda, materiali configurabili, rendiconti con modello di stampa, campi tradotti, registro
  unico.
- **Fase 2 (potenza)** — i lotti 6 e 7, più i pezzi nuovi che questa appendice aggiunge:
  **L8 costruttore di rendiconti**, **L9 listini a quattro livelli con cottimo e validità**,
  **L10 quantità prodotte complete (B04)**.
- **Fase 3 (estensione)** — **L11 ubicazione e struttura (B12)**, **L12 rifiuti e CER (B11)**,
  **L13 sicurezza e qualità complete (B09/B10)**, **L14 campi calcolati e condizionali (B17)**,
  più la compilazione assistita dall'AI, che da noi ha già le fondamenta (dettatura, lettura dei
  documenti, addebito per azienda).

## Le otto decisioni aperte della specifica

Chi può modificare i modelli; l'unità di compilazione predefinita; ore reali o dichiarate;
visibilità dei costi al capocantiere; cosa vede il committente nel portale; se un rendiconto
approvato genera la bozza di fattura; la posizione GPS; e se lo scarico di magazzino è
automatico dalla Fase 1. **Quattro le abbiamo già decise nel prodotto** (chi compila, ore dalle
timbrature o dal capo, costi dietro `rapportini_costi()`, posizione configurabile): la specifica
le riapre, e vanno confermate o cambiate col titolare prima di costruirci sopra.
