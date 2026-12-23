# Ciclo acquisti senza AI dove bastano i dati — area B (15/11/2026)

Parte da `docs/piano-ai-addebiti-e-automazioni-20261115.md`, sezioni 2–6. Qui: cosa c'è,
cosa si è costruito, come lo usano le altre aree, cosa resta e con quale ordine.

## 1. Misure di partenza (produzione, 15/11/2026)

| Cosa | Numero |
|---|---|
| Fatture ricevute | 19.280 (12.515 senza fornitore in rubrica) |
| Righe `fattura_ddt` (DDT citati negli XML) | 1.560, di cui **180** agganciate a una bolla |
| … non agganciate, con bolla dello stesso numero registrata | 2 (ora si agganciano) |
| … non agganciate, la bolla non è mai stata caricata nel gestionale | 1.378 |
| Fatture con `DatiOrdineAcquisto` nell'XML | 570 in 6 aziende; solo **3** citano un nostro ordine (le altre: numeri del fornitore, «NO.ORD.», «.», nomi, ordini Amazon) |
| Fatture con `DatiContratto` | 519 |
| Fatture con `RiferimentoNumeroLinea` | 1.342 |
| Fatture con commessa proposta (`order_id_suggerito`) | 1.361 (7 dall'AI, il resto da regole) |
| Bolle registrate (`ddt_ricezione`) / con ordine | 446 / 248 |
| AI del ciclo acquisti, 30 giorni | `pdf_vision_extract` 96 (1,13 €), `fattura_riconcilia` 41 (0,64 €), `fattura_classify` 25 (0,29 €), `listino_abbina_voci` 9, `ddt_ocr` 1 |

Lettura: il costo AI del ciclo acquisti è piccolo (~2 € al mese); il problema vero è che i
collegamenti **mancano**, non che costano. Il grosso dei DDT citati in fattura riguarda bolle
mai caricate: il collegamento non si può fare finché la bolla non entra, e quando entra ora si
aggancia da sé (prima no: si cercava solo all'arrivo della fattura, col numero scritto uguale).

## 2. Ricognizione: cosa c'era già (esteso, non rifatto)

- **Fornitore della fattura**: `fattura_ricevuta_fornitore_automatico` → `fornitore_unico_per_cedente`
  (P.IVA/CF via `partner_tax_key`, solo se unico). Giusto: non usa il nome.
- **Fattura → ordine (testata)**: `aggancia_fattura_a_oda` aggancia l'ODA dello stesso fornitore
  con **totale uguale al centesimo** e non ancora fatturato. Regola da rivedere (vedi §6): l'importo
  da solo identifica.
- **Fattura → DDT**: `fattura_collega_ddt_e_mezzi` legge `NumeroDDT`/`DataDDT` dall'XML e
  aggancia la bolla con numero **identico** dello stesso fornitore, solo all'arrivo. Ignorava
  anno e data. → sostituita (§4).
- **Fattura → commessa**: `commessa_da_codici` (CUP/CIG, codice commessa nei tag) → proposta in
  `order_id_suggerito`; `fattura_collega_commesse` ripartisce a mano su più commesse e magazzino;
  `riconcilia-fattura-ai` per il resto.
- **Righe fattura ↔ righe DDT**: `fattura_riconciliazione_*` (equivalenze codici fornitore,
  conversioni, quantità riconciliate in `fattura_ddt_quantita`), `ddt_valorizza_da_fattura`.
- **Bolla ↔ ordini**: `ddt_ordini_acquisto`, `ddt_conferma_consegna`, `abbinaRigheOrdine.ts`
  (codice, misure, parole; si abbina da solo solo il chiaro).
- **Magazzino**: costo medio ponderato e quota magazzino della fattura (note del 04/11): il
  prelievo porta il costo in commessa, la fattura a magazzino no → niente doppio conteggio.
- **Anagrafiche**: `fornitori_iban_storico` (IBAN visti, con `confermato`), `anagrafica_reconciliation_log`.

Trappole trovate (non corrette qui, vedi §6):
- `ddt_ricezione_una_bolla_per_fornitore` è unico su (azienda, fornitore, numero) **senza anno**:
  la bolla 1068 del 2026 non si può registrare se c'è la 1068 del 2025 dello stesso fornitore.
- `aggancia_fattura_a_oda`: l'importo uguale fa da identificativo.

## 3. Componenti comuni — interfaccia per le aree C e D

Tutto in `shared/acquisti/`, TypeScript puro (browser, edge function, test). Import con
estensione: `import { decidi } from "../../shared/acquisti/riconciliazione.ts"`.

| Modulo | Cosa dà | Funzioni |
|---|---|---|
| `normalizza.ts` | dati confrontabili | `chiaveFiscale` (= `partner_tax_key`), `identificativoFiscale(v, paese)` (IT con controllo, formati UE), `pivaItalianaValida`, `codiceFiscalePersonaValido`, `nomeConfrontabile`, `formaSocietaria`, `dataIso`, `giorniFra`, `importo` (formati italiani), `centesimi`, `stessoImporto`, `unitaCanonica` («ml» = metro lineare), `fattoreConversione` (fisiche sempre, altre solo autorizzate), `numeroDocumento` (chiave, anno, serie; null per «NO.ORD.», «.», nomi), `confrontaNumeri`, `indirizzoConfrontabile` |
| `riconciliazione.ts` | il motore a cinque esiti | `decidi(candidati, {automaticoConsentito})` → `automatico / proposta / scelta / conflitto / nessuno`; `decidiTraFonti(indicazioni)` per più fonti che indicano un valore; `valutaCandidato` |
| `anagrafiche.ts` | anagrafica senza doppioni | `risolviAnagrafica(letto, rubrica)` → decisione + `azioni` (`ibanDaVerificare`, `identificativiDiscordanti`, `creaNuova`, `omonimiConAltroIdentificativo`, `aliasDaProporre`) |
| `riferimentiFattura.ts` | i riferimenti dell'XML | `leggiRiferimentiFattura(xml, corpo)` (ordini, contratti, convenzioni, ricezioni, DDT con `RiferimentoNumeroLinea`, righe con codici/periodo/`AltriDatiGestionali`, CUP/CIG), `ddtNelleDescrizioni` |
| `catena.ts` | fattura → DDT → ordine → commessa | `abbinaDdt`, `abbinaOrdine`, `abbinaContratto`, `costruisciCatena` → esito, allocazioni per commessa/magazzino/da attribuire, percorso di ogni collegamento |
| `righe.ts` | ordinato/consegnato/fatturato | `abbinaRigheFattura`, `confrontaRiga` (quantità, prezzo, unità, tolleranze), `prezzoRigaDdt` (bolla senza prezzi → prezzo dell'ordine), `statoRigaOrdine` |
| `traccia.ts` | formato della traccia | `Collegamento`, `chiaveCollegamento` (idempotenza), `statoDaEsito`, `transizioneAmmessa` |

**Interruttore del collegamento automatico** (decisione del titolare, 15/11/2026; migrazione
`20290404240000_collegamento_automatico_interruttore`). Vale per **tutti** i collegamenti:
acquisti, tesoreria, subappalti.

| Interruttore | «unico e verificato» | Altri esiti (plausibile, più candidati, conflitto, nessuno) |
|---|---|---|
| spento (di base, anche se manca la riga) | proposta, stato `proposto`, si conferma con un clic | invariati |
| acceso | collegato da solo, esito `automatico` nella traccia | invariati |

- Dove sta: `company_governance_settings.collegamento_automatico` (boolean, default false). La
  voce è in **Impostazioni → Automazioni** (`/azienda/impostazioni/automazioni`), prima riga;
  la cambia solo l'amministratore dell'azienda (policy `cgs_write`).
- Lettura, solo lato server: SQL `azienda_collegamento_automatico(azienda) → boolean` (false a
  chi non vede l'azienda); edge function `leggiCollegamentoAutomatico(db, companyId)` in
  `_shared/collegamentoAutomatico.ts` (false se la lettura fallisce: nel dubbio si propone).
- Chi scrive con `acquisti_collegamento_registra(…, esito => 'automatico', …)` **non deve
  leggerlo**: lo applica la funzione (spento → la riga nasce `proposto` con esito `proposta`).
  Così è impossibile dimenticarlo.
- Chi mostra un esito prima di scriverlo usa `conInterruttore(decisione, acceso)`
  (`shared/acquisti/riconciliazione.ts`).
- Conferma con un clic: `acquisti_collegamento_cambia_stato(id, 'collegato')` (per fattura↔bolla
  mette anche la bolla sulla riga `fattura_ddt`).
- I collegamenti fatti prima del 15/11 non si toccano. Restano automatici, senza passare
  dall'interruttore: `aggancia_fattura_a_oda` (ordine per importo uguale) e
  `fornitore_unico_per_cedente` (fornitore dalla P.IVA). Il primo è un collegamento fra
  documenti e va portato sotto l'interruttore (§6).

**Impostazioni → Automazioni: come si aggiunge una riga** (richiesta del titolare, 15/11/2026).
Tutti gli automatismi dell'azienda stanno in una sezione sola, una riga ciascuno: cosa fa, acceso
o spento, ultimo controllo o esito. Niente interruttori sparsi in altre pagine. Per aggiungerne uno:

1. **Dove si salva l'interruttore**: una colonna boolean in `company_governance_settings`
   (`ALTER TABLE … ADD COLUMN IF NOT EXISTS <nome> boolean NOT NULL DEFAULT false`: spento di
   base, salvo decisione diversa del titolare). La policy `cgs_write` la riserva già
   all'amministratore. Se serve leggerla lato server, una funzione come
   `azienda_collegamento_automatico` (`STABLE SECURITY DEFINER`, `REVOKE … FROM public, anon`,
   `GRANT` ad authenticated e service_role).
2. **Due hook** nel tuo modulo: uno che restituisce `StatoAutomatismo` (`acceso`, `caricamento`,
   `cambia(v)`, `salvataggio`; esempio: `useStatoCollegamento` in `registroAutomatismi.ts`, che
   usa `src/hooks/useCollegamentoAutomatico.ts`), e uno, facoltativo, per l'ultimo esito:
   `UltimoEsito | null` con `quando` (ISO), `testo` (una frase), `tono` (`neutro`, `ok`,
   `attenzione`, `errore`). Esempio: `src/hooks/useUltimoCollegamento.ts` (proposte in attesa,
   poi ultimo collegamento). Per un lavoro a giri, l'ultimo giro con il suo esito.
   Si costruisce con `esito(...)` (`esito.ts`): la frase va in `FRASI_ESITO` e negli 8 dizionari;
   `attesa` è quante cose aspettano una persona, e va aggiunta a `vociDaFare`.
3. **Un elemento** in `AUTOMATISMI` (`src/components/settings/automazioni/registroAutomatismi.ts`):
   `{ id, area, titolo, cosaFa, daSpento, useStato, useUltimoEsito, Azione? }`. Chi segue
   l'interruttore comune usa `useStato: useStatoCollegamento` (esportato dallo stesso file):
   l'interruttore resta uno solo, e mette `segue: "collegamento-documenti"`: la riga sta sotto quella
   voce, senza un interruttore suo (cinque interruttori sulla stessa impostazione sembravano cinque
   scelte). Chi ha un interruttore proprio mette `inBreve`, la frase sempre visibile. `dove`
   (facoltativo) è il collegamento alla pagina dove si fa il lavoro che aspetta. `Azione` (facoltativa) è un componente `{ companyId,
   puoModificare }` mostrato sotto l'ultimo esito; per il collegamento è il popup di verifica. `id` in minuscolo col
   trattino (diventa l'ancora `#id`); `cosaFa` e `daSpento` in una o due frasi da cantiere.
4. **Test**: aggiungi i tuoi casi in `src/test/ui/impostazioniAutomazioni.test.tsx` (lì c'è già
   il controllo che ogni riga abbia id unico e tutti i testi).

La pagina (`SettingsAutomazioni.tsx`) non va toccata: mostra da sé ogni riga del registro.

**Regole del motore, da rispettare in ogni area:**
1. Le prove hanno un **ruolo**, non un peso: `identifica` (basta da sola), `conferma`, `indizio`.
   Niente punteggi da sommare.
2. Una prova `essenziale` con esito `diverso` esclude il candidato; se un'altra prova lo
   identificava, è **conflitto** e blocca tutto. Nessuna somiglianza compensa.
3. Solo indizi (nome, indirizzo, email) → al massimo **proposta**.
4. La sicurezza dichiarata da un modello AI non entra fra le prove. L'AI può *leggere* un dato
   (un numero di commessa sulla bolla); il dato letto entra nel motore come qualsiasi altro, e
   la traccia lo segna con `con_ai = true`.
5. Un numero di DDT o d'ordine vale solo con fornitore, anno e serie.

**Nel database:**
- `acquisti_collegamenti` (+ `acquisti_collegamenti_storia`, scritta da trigger): azienda, da/a
  (tipo, id, riga), quantità, unità, importo, regola e versione, esito, prove (jsonb, stesso
  formato di `Prova`), percorso, stato, autore (utente o processo), `con_ai`, chiave unica.
  Lettura: chi ha `can_view_costs` o `can_manage_purchasing`. Scrittura: solo dalle funzioni.
  Le aree C e D scrivono qui le loro righe con **`acquisti_collegamento_registra`** (lotto 3):
  `(azienda, da_tipo, da_id, da_riga, a_tipo, a_id, a_riga, regola, esito, prove, percorso,
  quantità, unità, importo, versione_regola, con_ai, motivo)` → id. Esiti registrabili:
  `automatico` e `manuale` (→ collegato), `proposta` (→ proposto); scelta, conflitto e nessuno
  restano all'utente e non si scrivono. Entrambi i documenti devono essere dell'azienda (tipi:
  fattura_ricevuta, ddt, riga_ddt, ordine, riga_ordine, commessa, fase, magazzino, anagrafica,
  contratto = `contratti_subappalto`, sal = `sal_subappaltatori`, rapportino, movimento_banca =
  `bank_transactions`, costo = `company_costs`; per la tesoreria, dal 15/11: fattura_emessa =
  `invoices`, documento_fiscale = `documenti_fiscali`, scadenza = `scadenze`, movimento_cassa =
  `movimenti_cassa_native`, prima_nota = `prima_nota_entries`, rata_fornitore = `rate_fornitori`,
  rata_commessa = `order_installments`, la cui azienda si verifica attraverso la commessa). Idempotente sulla chiave; una regola non rifà
  ciò che una persona ha annullato o rifiutato, una persona sì (esito `manuale`). Dal service
  role l'autore è il processo scritto in `acquisti.processo`.
- Stati: `proposto → collegato → verificato → approvato_pagamento → pagato`, più `rifiutato`
  e `annullato`; `acquisti_collegamento_cambia_stato(id, stato, motivo)` controlla le
  transizioni e chiede il motivo per annullare/rifiutare.
- `acquisti_numero_documento(text)` = `numeroDocumento()` (parità provata in test).

## 4. Fatto in questo giro

**Lotto 1 — componenti** (`shared/acquisti/`, 56 casi in `acquistiComponenti.test.ts` e
`acquistiCatena.test.ts`). Copre i casi del §7.18 sul lato regole: ordine esatto, solo DDT,
solo codice commessa, CUP, indirizzo con più commesse (scelta), ordine contro indirizzo
(conflitto), ordine contro DDT (conflitto), ordine di un altro fornitore (conflitto), stesso DDT
da fornitori/anni diversi, più ordini/DDT/commesse (ripartizione per riga, trasporto in
proporzione), magazzino, documento arrivato prima, isolamento fra aziende, riferimenti vuoti,
nessuna memoria per fornitore, contratto; righe: equivalenze, codice discordante, riga usata una
volta, differenze di quantità/prezzo/unità, conversione autorizzata, bolla senza prezzi,
parziali, resi, note di credito, fattura prima della consegna, eccedenze.

**Lotto 2 — migrazione `20290404210000_acquisti_collegamenti_traccia`** (31 casi su PGlite in
`acquistiCollegamentiSql.test.ts`):
- traccia e storia (sopra);
- aggancio fattura ↔ bolla con numero normalizzato, stesso fornitore, stesso anno, data entro
  10 giorni; più bolle candidate = scelta; data lontana = proposta; bolla già su un'altra fattura
  (non nota di credito) = proposta (documento doppio); collegamento annullato non si rifà;
- **fuori sequenza**: il trigger `acquisti_ddt_cerca_fatture` sulla bolla cerca le fatture che
  la citavano;
- storico: `acquisti_ricollega_ddt_anteprima(azienda)` (non scrive) e
  `acquisti_ricollega_ddt_lotto(azienda, limite)` (lock_timeout 3 s; il tempo massimo del comando lo dà chi chiama: un `set_config` dentro la funzione non vale per la chiamata in corso). Anteprima sui dati
  veri: 2 righe agganciabili su 1.380, 1.378 senza bolla.

**Lotto 3** (migrazione `20290404220000_acquisti_collegamento_registra`, applicata):
- `acquisti_collegamento_registra` (sopra), 5 casi in più su PGlite;
- **regole prima dell'AI nel confronto righe** (`riconcilia-fattura-ai`): `_shared/riconciliazioneRegole.ts`
  abbina con codice (anche via equivalenze confermate), descrizione uguale, quantità con le sole
  conversioni autorizzate, una riga di bolla una volta, e righe d'ordine quando sono scelti ordini.
  Se TUTTE le righe si chiudono, la proposta si salva con modello «regole» e l'AI non si chiama;
  se ne resta anche una, decide l'AI su tutto il documento come prima. Righe di bolla già
  fatturate in parte o con residuo incerto non si abbinano da sole. L'esito va nel contatore della
  sessione A (`registraEsitoLavoroAi`, flusso `fattura_riconcilia_righe`, `senza_ai`/`con_ai`):
  la pagina «Consumo AI del team» dirà quante analisi si chiudono senza AI. 7 casi in
  `riconciliazioneRegole.test.ts`.

**Lotto 4**: sezione Impostazioni → Automazioni (sopra); `20290404250000_acquisti_collega_ddt_proposta_promossa`
(applicata): una proposta scritta a interruttore spento diventa «collegato/automatico» quando, a
interruttore acceso, la bolla si aggancia (prima restava «proposto» nella traccia).
Da sapere: per una fattura lunga analizzata a lotti, `riconcilia-fattura-ai` registra `chiamateAi: 1`
anche se le chiamate sono di più (il contatore della A sottostima).

**Lotto 5 — popup di verifica** (`components/acquisti/VerificaCollegamentiDialog.tsx`): si apre dalla
fattura ricevuta («Verifica collegamenti» accanto ai DDT). Schede Da confermare / Collegati /
Annullati; le proposte «certe» (tutte le prove tornano, una identifica, nessun dato dall'AI) si
confermano insieme, le altre una per una; per ogni riga regola, prove ✓ ✗ ?, percorso; rifiuto e
annullamento chiedono il motivo. Scrive solo con `acquisti_collegamento_cambia_stato`.

**Lotto 6 — la catena prima dell'AI** (`_shared/catenaFatturaServer.ts`, in `ai-fattura-classify`):
se CUP/CIG/codice non bastano, la catena DDT → ordine → commessa (o ordine diretto) dà la
commessa proposta solo quando è certa (l'indirizzo del cantiere da solo non basta) (`order_id_suggerito`, motivo «catena: DDT … → ordine …»). Se i documenti
indicano commesse diverse la proposta resta vuota, il motivo dice il conflitto e nemmeno l'AI
sceglie (`commessaFinale(…, conflitto)`); se la categoria è già nota l'AI non si chiama affatto
(esito `eccezione` nel contatore). Carica solo i documenti dell'azienda della fattura; bolle e
ordini solo se la fattura li cita; gli ordini annullati non contano. Tetto: 1000 bolle e 1000
ordini per azienda (PostgREST), oltre restano fuori le più vecchie. Contratti: non ancora (lista vuota). La commessa resta una
**proposta** come prima: assegnare il costo (`fattura_collega_commesse`) è un passo dell'utente.

**Lotto 7 — misura in pagina** (Impostazioni → Automazioni, riquadro «Quanto lavorano da sole»,
ultimi 30 giorni): quota di lavori chiusi senza AI per i flussi degli acquisti
(`fattura_classifica`, `fattura_riconcilia_righe`, dalla `metriche_ai_azienda` della sessione A) e,
per ogni regola di collegamento, quanti fatti da soli, confermati, in attesa e **corretti** da una
persona (annullati o rifiutati) con la percentuale: `acquisti_misura_collegamenti(azienda, giorni)`,
migrazione `20290404270000`. Un flusso nuovo degli acquisti si aggiunge a `FLUSSI_ACQUISTI` in
`MisuraAutomazioni.tsx`.

**Lotto 8 — fornitori dalle fatture** (migrazione `20290404280000`, pagina Fornitori →
«Rivedi e crea»): delle 12.515 fatture senza fornitore solo 3 avevano il fornitore in rubrica; le
altre vengono da 1.237 cedenti che in rubrica non ci sono. Anteprima del 15/11 (non scrive): 1.198
creabili con P.IVA valida (~9.000 fatture), 1 da agganciare soltanto, 38 esteri o con
identificativo non valido (a mano), 5 con un omonimo in rubrica (segnalati). La creazione la fa
l'azienda scegliendo i fornitori, a blocchi da 200; nessuna creazione massiva fatta da noi.
`acquisti_fornitori_dalle_fatture_anteprima` / `_crea`, `acquisti_nome_confrontabile`.

**Lotto 9 — DDT nelle descrizioni** (migrazione `20290404290000`): se l'XML non ha `DatiDDT`, i DDT
scritti nelle righe («Rif. DDT n. … del …», solo con la parola DDT/bolla davanti) diventano righe
`fattura_ddt` con origine `descrizione` e si agganciano con le stesse regole. Stessa lettura del
TypeScript (`ddtNelleDescrizioni`, parità provata). Storico del 15/11: anteprima 734 fatture /
1.115 DDT (800 con data), poi lotti eseguiti: 1.115 righe scritte, 0 agganciate da sole (2 proposte
in attesa perché l'interruttore è spento ovunque; per le altre la bolla non è nel gestionale: si
agganceranno da sole quando la bolla arriva).

**Lotto 10 — arrivato contro fatturato** (scheda dell'ordine → Contabilità, riga «Merce arrivata»):
valore della merce ricevuta (prezzo netto dell'ordine × quantità ricevuta, IVA inclusa come il
fatturato) contro il fatturato al netto delle note di credito: «arrivati e non ancora fatturati»
oppure «fatturati in più dell'arrivato» (fattura prima della consegna); le righe a prezzo da
definire sono contate a parte. È a valore perché le fatture sono agganciate all'ordine intero:
il 15/11 solo 7 righe avevano la quantità fatturata riga per riga (`fattura_ddt_quantita`).
`consegnatoFatturatoOda` in `lib/orders/odaContabilita.ts`; per riga resta `statoRigaOrdine`
(shared/acquisti/righe.ts) per quando la quantità fatturata per riga ci sarà.

**Lotto 11 — fattura ↔ ordine per importo** (decisione del titolare del 15/11, migrazione
`20290404300000`): l'aggancio per solo importo uguale (stesso fornitore) è ora sempre una
**proposta**; con importo **e** numero d'ordine citato nei `DatiOrdineAcquisto` vale l'interruttore.
Confermare/annullare dal popup passa da `collega_fattura_a_ordini` (costi compresi; annullato =
scollegato e mai più riagganciato da solo). Storico: le 147 fatture già agganciate senza conferma
(144 di Demo Azienda 2) restano agganciate, costi intatti, e sono nel popup come «Da ricontrollare».

**Lotto 12 — fornitori creati da soli dalle fatture** (richiesta del titolare del 15/11, migrazioni
`20290404303000`, `304000`, `305000`): quando arriva una fattura di un cedente che non è in rubrica,
il fornitore nasce da solo (trigger `acquisti_fornitore_automatico_da_fattura`), una volta per
P.IVA/CF anche se il nome è scritto in modi diversi, e le sue fatture si agganciano. Mai creato:
l'azienda stessa, un estero, un identificativo non valido, una P.IVA già su più fornitori (si dice
e lo sistema una persona). Il **tipo** si scrive solo se è certo: già tra i subappaltatori o
fatture in reverse charge edile (N6.3/N6.7) → «subappalto», ed entra da sé nell'elenco dei
subappaltatori; gestori noti per nome (luce, gas, telefonia, banche, enti, noleggi, carburanti,
grandi rivenditori) → il loro tipo, stessa lista di `tipoDaNome` (parità provata). Studi e
professionisti non si deducono dal nome: li propone la pagina «Tipi dei fornitori».
Storico del 15/11: **1.198 fornitori creati** in 6 aziende (`acquisti_fornitori_automatici_lotto`,
solo servizio): le fatture senza fornitore scendono da 12.515 a 4.309. Restano senza fornitore 40 cedenti (20 P.IVA non valida,
18 esteri, 2 con più fornitori in rubrica) e **3.520 fatture senza P.IVA né codice fiscale**
(testate importate senza i dati del cedente): senza identificativo non si crea niente.
Velocità: indici per chiave fiscale sulle fatture senza fornitore e sulla rubrica; prima ogni
fattura rileggeva tutta la rubrica (da 4,6 s a 0,04 s per fornitore).

**Lotto 13 — il costo segue la commessa** (migrazione `20290404306000`): la commessa trovata dalle
regole entra nella traccia da `acquisti_commessa_della_fattura` (solo servizio, chiamata da
`ai-fattura-classify`): la catena dei documenti come «automatico», i codici CUP/CIG/commessa come
«proposta». L'automatico (interruttore acceso) sposta sulla commessa solo un costo che c'è già e
che è libero; non contabilizza fatture da sé (il 15/11 l'88% non è contabilizzato) e non passa mai
sopra una persona che aveva tolto la commessa: in quei casi è una proposta. Nel popup di verifica,
**Conferma** porta il costo sulla commessa (tutto, o la quota scritta nel collegamento per una
riga) e **Annulla/Rifiuta** lo riporta indietro, passando da `fattura_collega_commesse` (stessi
controlli, permesso «Costi»; se serve contabilizza, come il popup della fattura). Un costo già su
un'altra commessa o diviso non si tocca: la conferma lo dice. Provato in produzione su Demo
Azienda 2 in una transazione annullata.

**Lotto 14 — all'AI solo le righe in dubbio** (`riconcilia-fattura-ai`): prima, se le regole
chiudevano 8 righe su 10, all'AI andava l'intero documento. Ora le righe chiuse dalle regole
(`chiuseRighe`) restano fuori dai lotti insieme alle righe di bolla/ordine che hanno usato, e
rientrano nell'unione finale con «Regola, senza AI». Il registro conta una chiamata per lotto
(30 righe), non una per fattura.

**Lotto 15 — contratti di subappalto nella catena** (`catenaFatturaServer.ts`): quando la fattura
cita un contratto (`DatiContratto`), la catena lato server carica i contratti di subappalto
dell'azienda (non in bozza, col numero) e li confronta col motore comune: numero del contratto
che identifica, fornitore essenziale. Il fornitore del contratto è il subappaltatore collegato
alla scheda del fornitore della fattura (`suppliers.subappaltatore_id`): il contratto di un altro
subappaltatore resta escluso. Il 15/11: 165 contratti con numero, 519 fatture che citano un contratto.

**Lotto 16 — il lavoro da fare si vede** (Impostazioni → Automazioni, riquadro «Da fare»,
`acquisti_da_fare`, migrazione `20290404307000`): fatture agganciate per
solo importo da ricontrollare, fornitori senza tipo, fatture senza fornitore divise fra «c'è un
identificativo ma non si è potuto creare» e «senza P.IVA né codice fiscale». Un numero per cosa,
col link alla pagina dove si fa; gli zeri non si mostrano. Dal 22/12/2026 «Da fare» è in cima alla
pagina e raccoglie tutto, anche proposte, movimenti di banca e bollette; le voci sotto dicono solo
«è in Da fare». Ogni riga si apre: proposte e ricontrolli nella finestra «Verifica collegamenti» già
filtrata (`FiltroVerifica`), le fatture senza P.IVA né codice fiscale in «Abbina per fornitore».

**Lotto 17 — abbina per fornitore, motivi, cosa ha fatto da sola** (22/12/2026, nessuna migrazione):
- `AbbinaPerFornitoreDialog`: una riga per nome del cedente. Con un solo omonimo attivo in rubrica è
  proposto, ma niente è selezionato da solo: il nome non identifica un'azienda, decide la persona.
  Scrive `collega_fornitore_ricevute` a lotti di 50; un doppione (23505) si isola dividendo il lotto.
  Assegnare il fornitore a mano NON fa registrare la fattura da sola: il giudizio vuole P.IVA o CF.
- `motiviRegistrazione.ts`: i motivi di `fattura_registrazione_giudizio` in breve, riconosciuti
  dall'inizio della frase. Se il database cambia una frase va aggiornato, sennò si vede per esteso.
- `CosaHaFatto`: ultime 20 operazioni automatiche. `comeSiAnnulla` decide la strada: cambio di stato
  solo per bolle, ordini e commesse; `fattura_registrazione_disfa` per i costi; la banca si annulla
  in Tesoreria, perché qui resterebbe l'incasso con la traccia annullata.

**Revisione finale del 15/11** (migrazione `20290404309000`, catena e righe):
- fattura già contabilizzata e ordine col costo della merce arrivata: non si collegano né da soli né
  col clic (sarebbe un costo doppio), il popup dice perché;
- il numero d'ordine si legge dal suo blocco `DatiOrdineAcquisto` (`acquisti_ordini_citati`, anche
  più ordini): prima la regex prendeva l'ultimo `IdDocumento` del file; se la fattura cita un altro
  ordine leggibile è un conflitto, niente proposta per importo; l'anno senza numero viene dalle date;
- un ordine rifiutato o annullato nella traccia non si riaggancia da solo;
- una riga di fattura si chiude senza AI solo con la quantità uguale (unità non convertibili →
  proposta);
- la catena lato server legge solo ordini emessi, del fornitore o legati alle sue bolle, e se una
  lettura arriva al limite non dà una commessa «certa»;
- il fornitore creato dalle fatture ricollega le loro bolle (storico: anteprima 0 da collegare);
- conferma di ordine e commessa: il permesso mancante è detto in chiaro.

**Fornitori dalle fatture e interruttore** (decisione del titolare del 15/11, migrazione
`20290404309500`): la creazione all'arrivo della fattura segue l'interruttore comune del
collegamento automatico (`azienda_collegamento_automatico`, letto dal trigger lato server).
Acceso: il fornitore nasce da solo come nel lotto 12 e ricorda la fattura da cui è nato
(`suppliers.creato_dalla_fattura_id`). Spento, cioè di base: non nasce niente e il cedente resta
in Fornitori → «Rivedi e crea». I 1.198 fornitori dello storico restano come sono. In Impostazioni
→ Automazioni c'è la riga «Fornitori dalle fatture» (`acquisti_fornitori_automatici_stato`).
Provato in produzione su Demo Azienda 2 col ruolo `authenticated`, acceso e spento, in una
transazione annullata.

**Lotto 17 — l'ordine dal numero citato, non dall'importo** (30/11/2026, migrazione
`20290711100000`): fin qui i `DatiOrdineAcquisto` servivano solo a CONFERMARE un ordine già trovato
per importo uguale. Chi parte dall'importo trova però solo gli ordini fatturati per intero e una
volta sola. Ora c'è la regola `oda_numero_citato`, che non guarda l'importo: numero normalizzato +
**fornitore** + anno + serie → collegamento (esito `automatico`, quindi proposta a interruttore
spento: lo applica `acquisti_collegamento_registra`); lo stesso numero su un ordine di un **altro**
fornitore è un **conflitto** dichiarato, non un abbinamento, perché i nostri numeri d'ordine sono
unici e quindi qualcuno ha sbagliato a scrivere. Il conflitto non si scrive nella traccia (come
tutti i conflitti resta a una persona) ma si **conta**, in `acquisti_ordini_citati_conflitti`:
un conflitto silenzioso è un conflitto che nessuno sistema.
- `acquisti_ordini_citati_righe(xml)` legge anche `NumItem` (la riga dell'ordine) e
  `RiferimentoNumeroLinea` (le righe della fattura che appartengono a quell'ordine), e finiscono
  nel percorso: «righe 1, 2 → ordine ODA-2026-0056 → riga 3 dell'ordine». È il gemello SQL di
  `leggiRiferimentiFattura(...).ordini` e la parità è provata.
  `acquisti_ordini_citati` (20290404309000) non è stata toccata: la usa l'aggancio per importo.
- Il trigger scatta all'arrivo della fattura **e** quando arriva il `fornitore_id` (che spesso
  arriva dopo: trigger del cedente, o fornitore creato dalle fatture). Senza fornitore un numero
  d'ordine non vale niente (regola 5 del motore) e non si prova nemmeno.
- Non tocca `purchase_order_id`: il costo si sposta solo alla conferma, da `collega_fattura_a_ordini`
  come per l'aggancio per importo. Un ordine annullato, o un collegamento che una persona ha
  rifiutato o annullato, non si riaggancia da solo.
- Storico: `acquisti_ordine_dal_numero_anteprima(azienda)` (non scrive, dice anche se l'importo
  coincideva) e `acquisti_ordine_dal_numero_lotto(azienda, limite)`, solo servizio. **Il lotto non è
  stato eseguito**: l'anteprima dice che le 8 fatture interessate sono già agganciate al loro ordine.
- Misura del 30/11 (19.280 fatture, 14 aziende): 997 riferimenti d'ordine leggibili in 429 fatture,
  di cui **9 sono un nostro ordine** e **0 sono conflitti**. Di quei 9, **6 hanno un importo diverso
  dall'ordine**: la regola per importo non li può trovare, e infatti 7 su 9 li ha agganciati una
  persona a mano. ODA-2026-0060 è citato da **due** fatture (109,80 € e 58,56 € su un ordine da
  122 €): fatturazione parziale, che la regola per importo esclude per definizione. Il nono è un
  ordine **annullato**, correttamente escluso. Pochi documenti, ma sono esattamente quelli che oggi
  costano lavoro a mano.

**Lotto 18 — la continuità all'ingresso** (30/11/2026, migrazione `20290711200000`): se il provider
o openapi salta una fattura, oggi nessuno lo sa mai — non c'è una riga vuota, non c'è un errore,
non c'è un conto che non torni. Tre contatori, nella forma di `scadenzario_quadratura`
({quante, importo}), in una funzione **separata** (`acquisti_quadratura_ingresso(azienda)`): quella
dello scadenzario non è stata toccata, l'unione la fa il titolare.
- **Buchi nella numerazione per fornitore** (`acquisti_numerazione_buchi`). L'idea «1180, 1181,
  1183: manca la 1182» è giusta ma pericolosa, perché il fornitore numera verso **tutti** i suoi
  clienti: noi vediamo una fattura su dieci e i salti sono la norma. Misura del 30/11: 2.946 gruppi
  (fornitore, anno), 411 con numeri tutti numerici, e su quelli **2.814 salti** — segnalarli tutti
  vorrebbe dire 2.814 falsi allarmi. Densi (almeno l'80% dei passi è +1, cioè il fornitore fattura
  quasi solo a noi): **13 gruppi**, 11 senza nemmeno un salto. Quindi la regola è ristretta:
  numero tutto numerico (chi numera per serie o per anno resta fuori di proposito), almeno 5
  fatture nello stesso anno dallo stesso fornitore, almeno l'80% dei passi a +1, e il salto lascia
  fuori **al massimo 3 numeri** (un salto grande è il fornitore che ha fatturato a qualcun altro).
  Esito sui dati veri: **2 avvisi in tutto**, entrambi plausibili — Best Infissi / GIULIANO VERDI
  2026 (mancano la 9, la 10 e la 11) e Impresa Vulcano / KLASSE SRL 2026, 289 fatture con 246
  passi di +1 (manca la 2959). Due avvisi veri valgono più di 2.814 da ignorare.
- **Conteggio per mese e fornitore** (`acquisti_ingresso_per_mese`): non pretende di sapere quante
  fatture dovevano arrivare, perché nessuno qui dentro lo sa. Dà il numero da mettere accanto a
  quello del cassetto fiscale o dell'elenco del provider, e il confronto col mese prima, che è
  l'unico allarme che si può dare da soli («questo mese 2, il mese scorso 79»).
- **Fatture che non si possono registrare** (`acquisti_fatture_non_registrabili`): importo a zero
  (non si contabilizzano, non fanno scadenza, non entrano in nessun conto che non torni) e XML non
  letto (`lettaDiRiserva`, nota «Dati incompleti (…)»: fornitore, numero e importi da controllare
  sul file originale, che è nello storage). Misura del 30/11: **145 a importo zero in 8 aziende**
  (84 Best Infissi, 14 Innovasol, 12 renova, 9 Bonarrigo, 8 Fumante Lab, 8 Dimora Torino, 6
  EDILIZIA SCAVOLO, 4 Impresa Vulcano) e **535 con l'XML non letto**, tutte su EDILIZIA SCAVOLO,
  ferme da quando sono arrivate. In tutto **680 fatture** che nessuno stava guardando.

**Senza AI**: nessuno dei tre lotti chiama un modello. Nei test: 100% dei casi chiusi senza AI
(gli esiti «scelta»/«conflitto»/«nessuno» vanno a una persona, non all'AI).

## 5. Matrice dei flussi

Priorità: A subito, B dopo, C quando serve. Impegno: S ≤ ½ giornata, M 1–2 giorni, L di più.

| Flusso | Comportamento attuale | Dati disponibili/mancanti | Parser e regole proposti | AI residua | Eccezioni | Moduli | Priorità | Impegno | Criterio di accettazione |
|---|---|---|---|---|---|---|---|---|---|
| Fornitore della fattura | **fatto (lotti 8 e 12)**: P.IVA/CF unico → `fornitore_id` (trigger); i mancanti nascono da soli col tipo se certo | P.IVA, CF, IdPaese in XML; 12.515 fatture senza fornitore in rubrica | `risolviAnagrafica`: identificativo valido, alias verificati, omonimi segnalati; proposta di creazione solo con P.IVA valida | nessuna | omonimi con P.IVA diversa; stessa P.IVA e CF discordante (conflitto) | Fatture ricevute, Fornitori | A | M | 0 anagrafiche unite per nome; ogni nuova anagrafica ha P.IVA/CF valido |
| IBAN della fattura | `fornitori_iban_storico` registra, `confermato` a mano | IBAN in `DatiPagamento` | `ibanDaVerificare`: mai applicato ai pagamenti finché non confermato per altro canale | nessuna | IBAN cambiato dal fornitore (frode tipica) | Fornitori, Tesoreria (C) | A | S | un IBAN nuovo non entra in un bonifico senza conferma |
| Fattura ↔ DDT (testata) | era: numero identico, solo all'arrivo (180/1.560) | `DatiDDT` + `RiferimentoNumeroLinea`; bolle registrate | **fatto**: numero normalizzato + fornitore + anno + data ±10 gg; trigger sulla bolla | nessuna | numero ripetuto in anni diversi (vincolo con l'anno dal 15/11); bolla mai caricata | Fatture ricevute, DDT | A | — | fatto: casi PGlite verdi, anteprima senza scritture |
| DDT nelle descrizioni | **fatto (lotto 9)** | «Rif. DDT n. … del …» nelle righe | `ddtNelleDescrizioni` (solo con la parola DDT/bolla davanti) → stesse regole | nessuna | numeri nudi (prezzi, misure) esclusi di proposito | Fatture ricevute | B | S | nuove righe `fattura_ddt` con origine «descrizione» |
| Fattura ↔ ordine (DatiOrdineAcquisto) | **fatto (lotto 17)**: `oda_numero_citato`, numero + fornitore + anno, senza guardare l'importo; conflitto dichiarato se l'ordine è di un altro fornitore | `IdDocumento`, `Data`, `NumItem`, righe; 3/570 citano nostri ordini | `abbinaOrdine`: nostro numero o conferma del fornitore, anno, fornitore essenziale; riferimenti vuoti ignorati | nessuna | ordine di un altro fornitore (conflitto, contato in `acquisti_ordini_citati_conflitti`); conferma d'ordine del fornitore non registrata | Fatture, ODA | B | — | fatto: percorso «righe 1, 2 → ordine X → riga 3» nella traccia; nessun ordine agganciato per solo importo senza proposta |
| Fattura → commessa | **fatto (lotto 13)**: catena → automatico, codici → proposta, il costo segue la conferma; AI `riconcilia-fattura-ai` per il resto | catena DDT/ordine/contratto, codici, indirizzo | `costruisciCatena`: fonti forti in accordo → automatico; forte contro debole → conflitto; indirizzo da solo → proposta; per riga dove l'XML lo dice | AI solo per leggere un codice da un allegato scansionato, poi verificato | ordine e indirizzo in disaccordo; commessa chiusa; nessun elemento → «da attribuire» | Fatture, Commesse, CdG (C) | A | M | nessuna commessa forzata: le fatture senza elementi restano «da attribuire» con i dati mancanti |
| Ripartizione su più commesse | a mano (`fattura_collega_commesse`) | righe con riferimenti diversi | allocazioni per riga; accessori in proporzione, criterio scritto | nessuna | righe senza riferimento → da attribuire | Fatture, Commesse | B | M | somma allocazioni = imponibile, criterio visibile |
| Costi generali / da attribuire | categorie a mano | categoria fornitore, assenza di riferimenti | destinazione «da_attribuire» esplicita; costi generali per categoria del fornitore (regola dichiarata) | classificazione `fattura_classify` solo per la categoria contabile | fornitore misto (cantiere e sede) | Fatture, CdG (C) | B | S | nessun costo generale finisce su una commessa per default |
| Righe fattura ↔ righe DDT | `fattura_riconciliazione_*` con AI (`fattura_riconcilia`, 41 chiamate) | `RiferimentoNumeroLinea`, `CodiceArticolo`, equivalenze | `abbinaRigheFattura`: codice (anche via equivalenze), descrizione uguale; quantità conferma; una riga DDT una volta | AI solo per le righe rimaste senza codice e senza descrizione uguale, sulle sole righe | codici fornitore diversi dai nostri (equivalenze); unità diverse (conversioni autorizzate) | Fatture, DDT, Magazzino | A | M | % righe chiuse senza AI misurata per azienda; `fattura_riconcilia` cala |
| Differenze quantità/prezzo/unità | confronto nel popup | prezzi ordine, tolleranze | `confrontaRiga` con tolleranze per azienda; bolla senza prezzi → prezzo ordine | nessuna | tolleranze da decidere (§6) | Fatture, ODA | B | S | ogni differenza ha tipo e scarto, nessuna nascosta da arrotondamenti ≤ 2 cent |
| Ordinato/consegnato/fatturato | **fatto a valore (lotto 10)**; per riga quando la quantità fatturata c'è | consegne, resi, fatture, NC | `statoRigaOrdine` (somma, indipendente dall'ordine di arrivo) | nessuna | fattura prima della consegna; eccedenze | ODA, DDT, Fatture | B | M | per ogni riga ODA: da consegnare, da fatturare, fatturato non consegnato |
| Stati del collegamento | un solo stato implicito | — | **fatto**: proposto/collegato/verificato/approvato/pagato distinti, storia col motivo | nessuna | pagato da tesoreria (C) | Fatture, Tesoreria | A | — | fatto |
| Bolla ↔ ordine | `abbinaRigheOrdine`, `ddt_conferma_consegna`, AI `ddt_confronto_ai` | righe bolla e ordine | invariato; passare gli esiti al motore comune per la traccia | AI per le righe non chiare (già così) | bolla senza ordine (mai obbligatorio) | DDT, ODA | C | S | traccia anche per questi abbinamenti |
| Lettura bolle scansionate | AI `pdf_vision_extract` (96/30 gg) | PDF scansionato | OCR locale + P.IVA → fornitore + numero/data confrontati coi `DatiDDT` delle fatture (metodo dell'11/11: 167/175 senza AI); AI solo se l'OCR non trova numero o P.IVA | AI sulle sole pagine illeggibili | scansioni storte, bolle multiple in un PDF (`dividiPdf`) | DDT | B | L | % bolle lette senza AI ≥ 90% sui lotti simili a quello dell'11/11 |
| Magazzino → cantiere | costo medio, prelievo in commessa | movimenti | destinazione «magazzino» nella catena: la fattura non va in commessa | nessuna | merce consegnata in cantiere ma ordinata per magazzino | Magazzino, Commesse | A | — | coperto in test: nessun doppio conteggio |
| RDO → ODA | offerte lette con AI (`rdo-ai-estrai-offerta`) | offerte PDF/Excel | prima CSV/Excel strutturati, poi AI | AI per PDF non strutturati | — | RDO | C | M | — |
| Storico | — | 1.380 righe DDT in attesa | **fatto**: anteprima + lotti | nessuna | — | — | A | — | fatto |
| Continuità all'ingresso | **fatto (lotto 18)**: nessuno controllava cosa NON è arrivato | numeri delle fatture per fornitore/anno; note «Dati incompleti»; importi a zero | buchi solo sui fornitori con numerazione densa e salti ≤ 3 numeri; conteggio per mese contro il mese prima; fatture non registrabili elencate | nessuna | fornitori che numerano per serie o verso molti clienti (esclusi di proposito) | Fatture ricevute, Scadenzario | A | — | fatto: 2 avvisi veri su 19.280 fatture, 680 fatture ferme ora contate |

## 6. Decisioni aperte (per il titolare)

1. **Tolleranze**: quantità 0% e prezzo 0,5% (con 2 cent di arrotondamento) sono i default del
   codice. Per azienda o per fornitore? Si scrivono in `company_governance_settings` come le
   soglie dei rincari?
2. ~~`aggancia_fattura_a_oda`~~ — **deciso il 15/11** (lotto 11), **anteprima fatta il 30/11** (lotto 17).
   Era: aggancia per importo uguale dello stesso fornitore, sempre. Ora il solo importo è sempre una
   proposta. L'anteprima che mancava è `acquisti_ordine_importo_anteprima(azienda)`: sui dati del
   30/11 il declassamento costa **3 clic in tutto** (3 coppie fattura/ordine in Impresa Vulcano,
   nessuna delle quali cita un numero d'ordine), più le 147 fatture agganciate prima del 15/11, che
   restano agganciate coi loro costi. Niente da decidere: il cambio era già gratis.
3. ~~**Bolle con lo stesso numero in anni diversi**~~ — **fatto il 15/11** (migrazione
   `20290404308000`): il vincolo comprende l'anno della bolla (446 bolle, 0 conflitti, perché il
   nuovo vincolo è più largo del vecchio); `arrivo_registra` riusa una bolla già caricata solo
   dello stesso anno.
4. **Automatico per l'indirizzo del cantiere**: oggi mai (solo proposta). Confermato?

## 7. Prossimi lotti

**Sicurezza, chiusa il 15/11**: `oda_copertura_righe(uuid)` era eseguibile da anon, e senza utente
il suo filtro (`auth.uid() is null`) lasciava passare tutte le aziende. Migrazione
`20290404230000_oda_copertura_chiusa_ad_anon` (applicata col via del titolare): `REVOKE` da
public e anon, `GRANT` ad authenticated e service_role. Dopo: 0 funzioni non classificate in
`v_funzioni_aperte_ad_anon`.

3b. Traccia anche per `fattura_collega_commesse`, `commessa_da_codici` e gli abbinamenti bolla↔ordine.
4. Edge function `acquisti-catena-fattura`: carica i documenti dell'azienda (dal record, non dal
   browser), esegue `costruisciCatena`, scrive le proposte; aggancio a `ricevi-sdi` e
   `openapi-fatture-ricevute` prima di `riconcilia-fattura-ai`, che parte solo per ciò che resta.
5. Popup di verifica nella fattura ricevuta: ordine/DDT/fattura/commessa affiancati, il perché
   (prove e percorso), collega/ripartisci/conferma/rifiuta/annulla, lavoro in massa con i
   verificati separati dalle eccezioni.
6. ~~Misura in pagina~~ — **fatto il 30/11** (migrazione `20290712100100_acquisti_misura_automazioni`):
   `acquisti_misura(azienda, giorni)` in una chiamata — fatture arrivate, registrate, registrate da
   sole, % chiuse senza AI (una fattura è «chiusa senza AI» se nel registro `lavori_ai_esiti` non ha
   nessun lavoro `con_ai`: per i flussi `fattura_*` la chiave è l'id della fattura), correzioni
   manuali (annullati/rifiutati sui collegamenti fatti dalle regole), chiamate AI fatte ed evitate
   per flusso, quanto resta «da attribuire» (costi senza commessa, senza magazzino e senza la
   dichiarazione di spese generali del fornitore) e il dettaglio regola per regola, che resta quello
   di `acquisti_misura_collegamenti`. Si guarda in **Analisi acquisti → Automazioni**
   (`/azienda/analisi-acquisti?scheda=automazioni`), con il periodo scegliibile (7 / 30 / 90 / 365
   giorni). Il riquadro in Impostazioni → Automazioni resta dov'è.

7. **Registrazione automatica delle fatture ricevute** — **fatto il 30/11** (migrazione
   `20290712100000_registrazione_automatica_fatture`). Il problema: registrare è sempre stato un
   gesto a mano, e se nessuno lo fa nessuno se ne accorge — su Impresa Vulcano 41 fatture per
   123.925,61 €, fra cui due IMBERTI LEGNAMI del 31/12/2025 per 69.300 € ferme in «letta» da undici
   mesi. Dal 30/11 il pagamento di una fattura non registrata entra comunque nello scadenzario, ma
   il costo no: contabilità, commessa e controllo di gestione restano indietro.

   `fattura_registrazione_valuta(fattura)` dà il giudizio, senza scrivere niente. Dice **certa**
   solo se, tutti insieme:
   - il fornitore è in rubrica, riconosciuto dalla **P.IVA o dal codice fiscale** (mai dal nome),
     unico, e se una persona ne aveva collegato un altro quello vince e blocca;
   - il **conto di costo è determinato**: scelto a mano sulla fattura, o il conto predefinito del
     fornitore, o il tipo del fornitore. Non basta la categoria indovinata dall'AI, e il ripiego su
     `materiali` è un no;
   - la **commessa è certa**: l'ordine d'acquisto, ma solo se l'ha scelto una persona
     (`aggancio_oda_manuale`) o se la traccia dell'ordine è verificata — l'aggancio per solo importo
     uguale (`oda_importo_*`) non identifica (§6.2); oppure il collegamento fattura → commessa della
     catena già confermato (stato `collegato` o oltre); oppure **nessuna commessa** e per quel
     fornitore è dichiarato `fornitori_conti_costo.costo_generale` («i costi di questo fornitore sono
     spese generali»). Due commesse collegate, una commessa soltanto proposta, un `order_id_suggerito`
     mai confermato, una fattura divisa fra più ordini: tutti no;
   - nessuna anomalia in `anomalie_rilevate`, `verifica_manuale` diverso da `da_verificare`,
     imponibile presente e > 0, e imponibile + IVA = totale al centesimo;
   - non è una nota di credito, un'autofattura o una fattura di subappalto (hanno strade loro);
   - nessuno aveva **disfatto** quella registrazione: una regola non contraddice una persona.

   `fattura_registra_automatica(fattura)` chiama `contabilizza_fattura_ricevuta` — la funzione di
   sempre, un costo registrato dal sistema è identico a uno registrato a mano — e poi scrive su
   `company_costs` `registrata_dal_sistema` e `registrazione_motivo` («fornitore riconosciuto da
   P.IVA 01234567890 (Imberti Legnami Srl), conto del fornitore «Materiali edili», commessa dalla
   catena (catena_ddt_ordine) — DDT 1068 → ordine ODA-2026-0039»), più una riga in
   `acquisti_collegamenti` con regola `registrazione_automatica`, esito `automatico`, stato
   `collegato`. Non passa da `acquisti_collegamento_registra`: quello applicherebbe l'interruttore
   del *collegamento* automatico, che qui non c'entra.

   `fatture_registra_automatiche(azienda, limite)` è il giro a lotti (tetto 500, `lock_timeout 3s`,
   `statement_timeout 120s`, una fattura che non va non ferma le altre); lo lancia il servizio o una
   persona col permesso sui costi, per recuperare lo storico.
   `fatture_registra_automatiche_giro(per_azienda)` fa il giro di tutte le aziende che l'hanno
   accesa: SQL puro dentro il database, nessun pg_net, quindi non tocca la coda degli altri cron.
   **Il cron non è ancora creato**: finché nessuno accende l'interruttore sarebbe un no-op, e si
   crea con una migrazione successiva, quando il titolare dice di sì.

   **L'interruttore** è `company_governance_settings.registrazione_automatica_fatture`, **spento per
   tutte le aziende**, letto solo lato server con `azienda_registrazione_automatica(azienda)`. È un
   interruttore a parte da `collegamento_automatico`: collegare due documenti è una cosa, far nascere
   una riga di costo in contabilità è un'altra. La riga è la prima di Impostazioni → Automazioni.

   **L'anteprima**, `fatture_registrazione_anteprima(azienda, limite)`, di sola lettura: quante
   fatture non registrate passerebbero, per quale imponibile, e per le altre il motivo del no
   raggruppato dal più comune, con un esempio delle venti più grosse che passerebbero. Si apre dalla
   riga delle impostazioni («Guarda quali passerebbero») e non dipende dall'interruttore: si guarda
   prima di accenderlo.

   **La via di ritorno**, `fattura_registrazione_disfa(fattura, motivo)`: cancella il costo con le
   sue rate, riporta la fattura a «letta», scrive il motivo nelle note interne e annulla la traccia —
   e da lì il giro non la rifà più. Funziona identica su una registrazione fatta a mano. Rifiuta, e
   lo dice in chiaro, se il costo è segnato pagato, ha una rata pagata, un movimento in prima nota o
   un effetto, è stato ridotto da una nota di credito, o è di più fatture. Il pulsante «Disfa» sta
   nel riepilogo della fattura ricevuta, accanto a «Nei costi», col motivo della registrazione sotto.

   **Misura in produzione il 30/11/2026** (Impresa Vulcano, 78 fatture non registrate): 0
   passerebbero oggi. Il motivo dominante è «nessuna commessa, e per questo fornitore non è dichiarato
   che i costi sono spese generali» (66 fatture, 120.123 €); di queste, **38 fatture per 75.141,05 €
   da 24 fornitori** fallirebbero *solo* per quella dichiarazione mancante. Gli altri motivi: nota di
   credito 33, commessa soltanto proposta 12, senza imponibile 4, importi che non tornano 2, nessun
   conto 1. Lettura: la leva è dichiarare «spese generali» (o il conto) per i fornitori ricorrenti,
   non allentare le regole.
