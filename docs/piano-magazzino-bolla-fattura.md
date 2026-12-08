# Piano di sviluppo: bolla, fattura, magazzino

07/12/2026. Il piano completo per far funzionare insieme bolle, fatture e magazzino:
le funzioni, la logica, dove lavora l'AI e dove l'automazione, come si evitano i doppioni,
tutte le situazioni reali e i difetti da correggere.

Il processo visto dal lato dell'azienda è in `docs/processo-magazzino-bolla-fattura.md`.
Tutti i numeri sono misurati sul database di produzione il 07/12/2026.

---

## 0. In una pagina

**L'impianto c'è, e funziona. Il passo centrale non lo fa nessuno.**

| Pezzo | Esiste? | Funziona? | Usato? |
|---|---|---|---|
| Lettura AI della bolla, con le righe | sì | sì (codici, unità e quantità lette bene) | sì |
| Conferma della consegna, riga per riga (`ddt_conferma_consegna` → `ddt_consegne`) | sì | sì, idempotente, con resi e conferme parziali | **no: 92% delle righe di Azienda A mai confermate** |
| Aggancio fattura → bolla (`fattura_ddt`) | sì | sì: **91% delle bolle di Azienda A agganciate** | spento in 4 aziende |
| Prezzo della fattura sulla bolla e sulla giacenza (`ddt_valorizza_applica`) | sì | sì | 25 righe |
| Ripartizione della fattura come le bolle (`fattura_ddt_allinea`) | sì | sì | dove l'aggancio è acceso |
| Quota a magazzino della fattura | sì | sì | **0 € su 4.074 costi** |
| Dizionario del fornitore (`fattura_equivalenze_fornitore`) | sì | — | **1 riga** |
| Confronto bolla ↔ fattura (discordanze) | no | — | — |
| Merce in giacenza dalla sola fattura | **no**: la voce «A magazzino» sposta soldi, non merce | — | — |

Il lavoro è in tre parti:

1. **Togliere attrito** al passo della conferma, fino a farlo diventare automatico.
2. **Accendere e collegare** quello che c'è (aggancio, dizionario, quota a magazzino).
3. **Chiudere i buchi** dove la stessa cosa può entrare due volte, e i difetti trovati.

---

## 1. Gli oggetti e i tre registri

```
                 LA CARTA                    LA MERCE                  IL DENARO
           (cosa dice il fornitore)     (dove sta fisicamente)    (quanto e a chi costa)

ddt_ricezione ── ddt_righe ──► ddt_consegne ──► warehouse_movements      fatture_ricevute
   la bolla       le righe      la conferma    │   (a magazzino)           │  la fattura
                    ▲              │           └► order_items              ▼
                    │              │              (in cantiere)        company_costs
                    │              │                                    il costo, ripartito:
                    │              ▼                                    commessa / magazzino /
                    │          warehouse_stock                          spese generali
                    │          la giacenza, al medio ponderato
                    │
   fattura_ddt ─────┘  (la fattura cita la bolla: numero + data, dall'XML)
   ddt_valorizzazioni  (il prezzo della riga di fattura portato sulla riga di bolla)
   fattura_equivalenze_fornitore  (il dizionario: codice/descrizione → articolo)
```

**Regola d'oro, che non si tocca:** i tre registri restano separati. La bolla dice cosa è
arrivato, il movimento dice dove sta, la fattura dice quanto costa. Il costo nasce solo
nel registro del denaro.

---

## 2. Il ciclo di vita della bolla

Lo stato è **calcolato** dalle tabelle, mai scritto a mano.

```
  CARICATA ──► CONFERMATA ──► FATTURATA ──► CHIUSA
     │             │              │
     │             │              └──► DISCORDANTE (bolla e fattura non tornano)
     │             └──► IN ATTESA DI FATTURA da troppo (oltre i termini del fornitore)
     └──► DA CONFERMARE da troppo (merce arrivata e non registrata)
```

| Stato | Come si calcola | Chi deve agire |
|---|---|---|
| **Caricata** | `ddt_ricezione` esiste, righe con `arrivo_registrato_il` nullo | nessuno, se è di oggi |
| **Confermata** | ogni riga ha le sue `ddt_consegne` per la quantità della bolla | nessuno |
| **Fatturata** | esiste `fattura_ddt` con `ddt_ricezione_id` = questa bolla | nessuno |
| **Chiusa** | fatturata, e il confronto delle righe torna | nessuno |
| **Discordante** | fatturata, ma quantità o prezzo non tornano oltre la tolleranza | **l'ufficio** |
| **In attesa da troppo** | confermata, non fatturata, oltre N giorni | l'ufficio |
| **Da confermare da troppo** | caricata da oltre 2 giorni senza conferma | chi l'ha caricata |

Il ciclo di vita della **fattura** è speculare: *arrivata → agganciata alle bolle →
ripartita → pagata*, più **senza bolla** quando cita bolle che non abbiamo (o non ne cita).

---

## 3. Le funzioni, una per una

Per ognuna: cosa fa, dove sta oggi, chi la fa (AI, automazione, persona), cosa cambia.

### F1 — Caricare la bolla

| | |
|---|---|
| **Cosa** | Foto, PDF, più file insieme, WhatsApp, email → testata + righe |
| **Dove oggi** | `NewDDTDialog`, `importBolle.ts` (più bolle), `RileggiOriginaleBolla`, `whatsapp-ai-processor`, `email-ai-ddt-carico`, `CaricoRapidoSheet`, `OdaArrivoMerceSheet` |
| **AI** | Lettura: numero, data, fornitore (P.IVA), righe con codice, descrizione, quantità, unità, prezzo se c'è |
| **Automazione** | Abbinamento del fornitore per P.IVA (`abbinaFornitore`), proposta di commessa e destinazione, controllo doppione prima del salvataggio |
| **Persona** | Guarda la lettura accanto all'originale, corregge, salva |
| **Cambia** | Un lettore solo (oggi sono due, vedi §4); a fine caricamento si apre la conferma (F2) invece di chiudersi |

### F2 — Confermare la consegna ← il passo che manca

| | |
|---|---|
| **Cosa** | Per ogni riga: dove va (magazzino o cantiere), quale articolo, quanta quantità |
| **Dove oggi** | `ddt_conferma_consegna` (database, fatta bene); interfaccia in una schermata separata che nessuno apre |
| **AI** | nessuna |
| **Automazione** | Destinazione dalla testata; articolo proposto dal dizionario (F6); quantità = quella della bolla |
| **Persona** | Un tasto, *Conferma tutto*, oppure corregge una riga |
| **Cambia** | Diventa la seconda metà del caricamento. Con dizionario pieno e destinazione unica, si conferma **da sola** (vedi §5, A3) |

### F3 — Agganciare la fattura alle bolle

| | |
|---|---|
| **Cosa** | La fattura cita le bolle nell'XML (`DatiDDT`) o nella descrizione: si trovano in casa |
| **Dove oggi** | `fattura_collega_ddt_e_mezzi`, `acquisti_collega_ddt`, `private.fattura_ddt_allinea` |
| **AI** | nessuna: fornitore + numero + data, regola deterministica |
| **Automazione** | All'arrivo di ogni fattura, se l'interruttore dell'azienda è acceso |
| **Persona** | Aggancia a mano i casi che la regola non trova (proposti per fornitore, periodo, importo) |
| **Cambia** | Interruttore acceso di partenza (decisione §10); numeri confrontati normalizzati |

**Resta severo di proposito.** Verificato: dei 13 casi su Azienda A in cui il numero
combacia ma la bolla non è agganciata, tutti e 13 sono di un altro fornitore e mesi lontani
(`1141` di fornitore X contro `001141` di fornitore Y). Agganciare per solo numero sarebbe stato
un errore in 13 casi su 13.

### F4 — Portare il prezzo della fattura sulla bolla e sulla giacenza

| | |
|---|---|
| **Cosa** | La riga di fattura dà il prezzo alla riga di bolla; il carico a magazzino passa da costo provvisorio a costo vero e il medio ponderato si ricalcola |
| **Dove oggi** | `ddt_valorizza_applica`, `ddt_prezzi_accoda`, `magazzino_medio_ponderato` |
| **AI** | nessuna, se le righe si abbinano per riferimento di linea o dizionario; AI solo come ultima risorsa (§4) |
| **Automazione** | All'aggancio F3 |
| **Cambia** | Si appoggia alle conferme (F2): senza conferma non c'è giacenza da valorizzare |

### F5 — Ripartire il costo

| | |
|---|---|
| **Cosa** | `commesse + magazzino + spese generali = imponibile` |
| **Dove oggi** | `ripartizioneFattura.ts`, `fattura_ddt_piano`, `fattura_ddt_allinea` |
| **AI** | nessuna |
| **Automazione** | La quota delle bolle per il cantiere va alla loro commessa; la quota delle bolle a magazzino va **a magazzino** |
| **Persona** | Corregge; una correzione manuale blocca l'automazione su quella fattura (già così) |
| **Cambia** | La quota a magazzino va dedotta dalle consegne, non chiesta (oggi 0 €) |

### F6 — Il dizionario del fornitore

| | |
|---|---|
| **Cosa** | (fornitore, codice o descrizione normalizzata, unità) → articolo di magazzino o di commessa, con fattore di conversione |
| **Dove oggi** | `fattura_equivalenze_fornitore` (1 riga), `fattura_conversioni_fornitore` (0) |
| **AI** | nessuna per imparare; eventualmente per **proporre** un abbinamento nuovo, mai per confermarlo |
| **Automazione** | Ogni conferma F2 e ogni abbinamento F4 scrive una voce |
| **Cambia** | Diventa la fonte di tutte le proposte di articolo |

Il codice c'è quasi sempre sulla bolla (Azienda B 67/67, Azienda C 36/36, Azienda D 95/121) e quasi
mai in fattura (76 righe su 6.872): **la bolla insegna, la fattura usa**. Le descrizioni
esatte combaciano solo nel 29% dei casi (`POROTON P800 30X25X19` contro
`BLOCCHI POROTON P800  30X25X19  PK.60  TO`): serve una normalizzazione, non l'uguaglianza.

### F7 — Le discordanze

| | |
|---|---|
| **Cosa** | Riga per riga: quantità (in unità normalizzate) e prezzo, bolla contro fattura |
| **Dove oggi** | non esiste |
| **AI** | nessuna |
| **Automazione** | Ricalcolo all'aggancio e a ogni modifica di riga |
| **Persona** | Decide: accetta, chiede nota di credito, corregge la bolla |
| **Esempio vero** | Azienda B: bolla `A0727972 FUGABELLA COLOR 4X3 KG · 18 kg · 3,738 €`, fattura stessa descrizione `21 · 3,2957 €` |

### F8 — Gli elenchi che chiedono attenzione

Tre, non undici:

1. **Da confermare** — merce arrivata, non registrata.
2. **Bolla e fattura non tornano** — con la differenza in euro.
3. **Arrivata e mai fatturata** — oltre i termini del fornitore.

### F9 — Le uscite dal magazzino

Già fatte e usate: scarico su commessa (14.497), uscita numerata con DDT (1.160 movimenti),
reso dal cantiere (434), ritiro dall'app (2). Ogni movimento porta il medio ponderato.
Nessun lavoro nuovo qui, salvo la pagina (F10).

### F10 — La pagina del magazzino

Si rifà per ultima, sui numeri veri: *cosa ho, quanto vale, cosa è arrivato e non è
fatturato, cosa non torna*. «Sotto scorta» in un modo solo, su `quantity_available`.

### F11 — Le rimanenze nel controllo di gestione

`cg_rimanenze_magazzino` vuota. Si riempie a fine periodo dalla giacenza valorizzata.

### F12 — La fattura come porta d'ingresso della merce

Molte aziende non caricano la bolla: caricano solo la fattura. Oggi per loro il magazzino
non esiste. La voce «A magazzino» di una fattura (`CollegaFatturaCommesseDialog`) sposta
**soldi** (`quota_magazzino`), non merce: nessuna funzione carica la giacenza da una
fattura. Eppure il dato c'è: nel 2026, nelle sole aziende che non caricano bolle,
**15.843 righe di fattura con la quantità**, e **511 fatture che citano numeri di bolla**.

**Il rischio.** Se la fattura carica la merce e poi arriva anche la bolla, la merce entra
due volte. E viceversa. Servono regole per cui l'ordine di arrivo dei documenti non
cambia il risultato.

#### Le sei regole

**FR1 — Un fatto, una riga.** «È arrivata della merce» è **una** riga di `ddt_consegne`,
qualunque sia il documento che lo prova. Bolla e fattura sono prove, non carichi.

**FR2 — La fattura crea la bolla che non c'è, non un carico parallelo.**
Quando una voce di fattura va a magazzino (o in cantiere su un articolo noto) e la bolla non
è in casa, il sistema crea in `ddt_ricezione` una **bolla dalla fattura**
(`source = 'fattura'`):

- se l'XML cita il DDT (`DatiDDT`), una bolla per DDT citato, col **suo numero e la sua
  data**, e dentro le voci che la fattura le attribuisce (`RiferimentoNumeroLinea`);
- se non cita niente, è una fattura accompagnatoria: una bolla col numero della fattura.

Da lì passa per la **stessa** conferma (`ddt_conferma_consegna`) di ogni altra bolla.
Una strada sola, gli stessi vincoli, nessun codice nuovo che scrive la giacenza.

**FR3 — Chi arriva prima crea, chi arriva dopo si aggancia.**
L'indice unico che esiste già — una bolla per (azienda, fornitore, numero, anno) — è la
garanzia. Quando la foto della bolla arriva e la bolla dalla fattura c'è già:

- **non** se ne crea un'altra: la si **completa** (file, codici articolo, unità);
- le quantità si **confrontano**: se non tornano, è una discordanza (F7);
- le righe che sulla bolla ci sono e in fattura no restano **da verificare**, non entrano.

Nel verso opposto (bolla prima, fattura dopo) è il flusso di oggi: la fattura aggancia e
valorizza, non carica.

**FR4 — Per la merce comanda chi l'ha vista; per i soldi comanda la fattura.**
Se la bolla è confermata a cantiere e nella fattura la stessa voce è segnata a magazzino,
vince la bolla per la destinazione della merce, e la ripartizione del costo la segue
(`fattura_ddt_allinea` lo fa già). Se non c'è bolla, la destinazione la decide la
ripartizione della fattura.

**FR5 — Una decisione, due effetti.**
Scegliere nella ripartizione «questa voce va a magazzino» è **anche** la conferma della
consegna. La quota a magazzino in euro e la merce in giacenza nascono dallo stesso gesto,
quindi non possono contraddirsi: `quota_magazzino` = valore delle voci caricate.

**FR6 — Non tutte le righe di fattura sono merce.**
Trasporto, pompaggio, sconti, spese d'incasso, bolli, cauzioni e bancali non entrano in
giacenza. La classificazione di una riga (merce, servizio, sconto, trasporto, cauzione)
viene dal dizionario del fornitore (F6); per una descrizione mai vista la propone l'AI e la
conferma la persona, una volta per fornitore. Dopo, non la chiede più.

#### Cosa NON fa

- **Non carica le fatture di chi il magazzino non lo tiene.** Le 15.843 righe non diventano
  15.843 articoli. Si carica solo ciò che qualcuno manda a magazzino, o ciò che il
  dizionario ha già imparato a mandarci.
- **In cantiere non crea articoli nuovi in commessa da ogni riga di fattura.** La voce su
  una commessa resta costo, come oggi; diventa «materiale ricevuto» solo se corrisponde a
  un articolo già previsto in commessa.
- **Non tocca le fatture con ODA**: il costo è dell'ordine, gestito a parte come oggi.

#### Gli intrecci, caso per caso

| # | Come arrivano i documenti | Cosa succede |
|---|---|---|
| X1 | Bolla, poi fattura | La bolla conferma la merce; la fattura aggancia e mette il prezzo. **Oggi.** |
| X2 | Solo fattura | La ripartizione «a magazzino» crea la bolla dalla fattura e la consegna. |
| X3 | Fattura, poi bolla | La bolla trova quella creata dalla fattura e la completa; nessuna consegna nuova. |
| X4 | Bolla caricata ma non confermata, poi fattura | La ripartizione della fattura propone le destinazioni dalla bolla; confermarla conferma la bolla. Un gesto. |
| X5 | Bolla confermata a cantiere, fattura dice magazzino | FR4: vince la bolla per la merce; la ripartizione la segue. |
| X6 | Due fatture sulla stessa bolla (acconto e saldo, o fattura e nota) | Le consegne restano quelle della bolla: le fatture si sommano sul prezzo, mai sulla quantità. |
| X7 | Fattura che cita più DDT senza dire quali voci a quale | Bolle dalla fattura create senza righe, voci da dividere a mano; finché non si divide, niente carico. |
| X8 | Fattura in un'unità, bolla in un'altra (1 «a corpo» contro 56 sacchi) | Per la quantità vale la bolla; la differenza di unità è una discordanza da risolvere col dizionario. |
| X9 | Nota di credito con quantità | Reso sulla consegna originale. Senza quantità: solo rettifica del prezzo. |
| X10 | Bolla di fine anno: DDT del 30/12, merce registrata il 02/01 | Deve restare la stessa bolla: vedi difetto B14. |

---

## 4. Dove lavora l'AI

**Principio: l'AI legge, il codice decide.** L'AI trasforma una foto in dati. Ogni
collegamento, ogni costo, ogni stato lo decide una regola che si può verificare. Un
abbinamento proposto dall'AI è sempre una *proposta*, mai una scrittura.

| Dove | Funzione | Cosa fa | Stato |
|---|---|---|---|
| Lettura bolla (ufficio, più file, rilettura) | `ddt-ai-extract` | testata + righe | in uso, addebitata, con cache |
| Lettura bolla (magazzino, arrivo da ODA, WhatsApp) | `ai-ddt-analyzer` | testata + righe, **altro schema** | in uso, addebitata, **senza cache** |
| Lettura durevole (coda, app, WhatsApp) | `ddt-documenti-processa` | job persistente | in uso |
| Abbinamento righe bolla ↔ ODA | `ddt-confronta-ordini` | proposta | in uso |
| Lettura fattura PDF (non XML) | `ai-fattura-ricevuta-ocr` | testata + righe | in uso |
| Fattura XML | nessuna AI | il dato è già strutturato | — |
| Aggancio, valorizzazione, ripartizione, stati, discordanze | nessuna AI | regole | — |
| **Nuovo** | classificazione di una riga di fattura mai vista: merce, servizio, sconto, trasporto, cauzione (FR6) | proposta, confermata una volta per fornitore | con F12 |
| **Nuovo, facoltativo** | abbinamento descrizione bolla ↔ riga fattura quando il dizionario non trova niente | proposta, da confermare | dopo F6, solo se serve |

Da fare sull'AI:

- **Un lettore solo.** `ai-ddt-analyzer` e `ddt-ai-extract` leggono la stessa bolla con
  schemi diversi: la stessa foto, letta da due porte, dà due risultati. Tutte le porte
  passano dalla lettura durevole (`ddt-documenti-processa`).
- **Mai pagare due volte la stessa foto.** La chiave è l'impronta del file: rileggere lo
  stesso file deve dare il risultato salvato, non una nuova chiamata
  (CLAUDE.md, «Ogni chiamata AI a pagamento ha un'azienda che la paga»).
- **La sicurezza dichiarata dal modello non è una misura.** La media è 0,91 e nessuna
  bolla sta sotto soglia, ma 209 bolle su 265 di Azienda A sono state inserite senza
  lettura AI: le persone non si fidano. La misura vera è *quante righe lette sono state
  corrette a mano* (`ai_originale` contro la riga salvata): va calcolata e mostrata.

---

## 5. Dove lavora l'automazione

Tutto ciò che è deterministico gira da solo, e ogni passo si può rifare senza danni.

| # | Quando | Cosa succede | Dove |
|---|---|---|---|
| A1 | Arriva una fattura dallo SDI | Cerca le bolle citate e le aggancia | `fattura_collega_ddt_e_mezzi`, F3 |
| A2 | Fattura agganciata | Prezzo sulle righe di bolla, giacenza rivalutata, costo ripartito come le bolle | F4, F5 |
| A3 | Bolla salvata, dizionario sicuro per tutte le righe, destinazione unica | **Conferma da sola** | nuovo, F2 |
| A4 | Riga confermata o abbinata | Il dizionario impara | nuovo, F6 |
| A5 | Fattura agganciata o riga cambiata | Ricalcolo delle discordanze | nuovo, F7 |
| A6 | Ogni mattina | Bolle da confermare da 2 giorni; bolle confermate non fatturate oltre i termini | nuovo, F8, nel rapporto del mattino |
| A7 | Fine mese | Rimanenze nel controllo di gestione | nuovo, F11 |
| A8 | Voce di fattura mandata a magazzino, senza bolla in casa | Crea la bolla dalla fattura e la consegna | nuovo, F12 |
| A9 | Arriva una bolla che esiste già come bolla dalla fattura | La completa e confronta le quantità, senza nuova consegna | nuovo, F12 |

A3 è la meta: il giorno in cui il dizionario conosce il fornitore, la bolla si fotografa e
basta. Finché non lo conosce, la conferma si fa con un tasto.

Vincoli per i job (CLAUDE.md, «Cron e pg_net»): risposta entro 5 secondi con
`serveConMetricheRapida`, lavoro a rotazione con un tetto per giro, presa in carico atomica.

---

## 6. Come non si raddoppia niente

Ogni punto in cui la stessa cosa può entrare due volte, con la difesa che c'è e il buco
che resta. Le difese stanno nel database, non nell'interfaccia.

| # | Doppione possibile | Difesa oggi | Buco | Correzione |
|---|---|---|---|---|
| D1 | La stessa bolla caricata due volte | indice unico (azienda, fornitore, numero, anno) | vale solo **col fornitore**: una bolla senza fornitore passa (1 caso oggi) | prima del salvataggio, cercare anche per numero + data senza fornitore; l'avviso c'è già in `importBolle.ts`, la regola va nel database |
| D2 | La stessa bolla da ufficio e da operaio (WhatsApp/app) | avviso al salvataggio | due tabelle diverse (`ddt_ricezione`, `campo_acquisti`, `email_ddt_carico`) | le bozze WhatsApp/email diventano bolle in `ddt_ricezione`, non giacenza diretta (L6) |
| D3 | La stessa riga di bolla caricata due volte in magazzino | `ddt_conferma_consegna`: quantità confermata ≤ quantità della bolla; operazione idempotente; movimento unico | la procedura vecchia (`ddt_righe.movimento_id`, `conferma_carico_ddt`) scrive ancora la giacenza per conto suo | una sola strada: la conferma (L6) |
| D4 | La stessa fattura due volte | 4 indici unici: P.IVA+numero+data, id SDI, impronta XML, id OpenAPI | **senza P.IVA e senza XML non scatta niente**: 3.560 fatture in questa condizione (PDF, esteri). Caso vero: Azienda H, la stessa fattura di un fornitore estero, caricata **tre volte in due minuti** | indice su (azienda, fornitore o ragione sociale normalizzata, numero, data) quando manca la P.IVA, più l'impronta del PDF |
| D5 | Lo stesso costo dalla bolla e dalla fattura | indice: un costo per bolla; nessuna bolla ha mai creato un costo (0 su 589) | la strada esiste ancora | una bolla agganciata a una fattura non porta un costo suo; costo dalla bolla solo per il fornitore dichiarato «senza fattura» (L6) |
| D6 | La stessa fattura ripartita oltre il suo importo | `problemaRipartizione`: somma ≤ imponibile | — | — |
| D7 | La stessa merce costo di commessa e valore in giacenza | vincoli: in cantiere non entra in giacenza; la quota a magazzino non è costo di commessa | — | — |
| D8 | La stessa riga di fattura che valorizza due righe di bolla | indice unico (fattura, linea) per le valorizzazioni automatiche | — | — |
| D9 | La stessa foto letta (e pagata) due volte dall'AI | cache in `ddt-ai-extract` | `ai-ddt-analyzer` senza cache | un lettore solo, con cache sull'impronta (L1) |
| D10 | Lo stesso fornitore in anagrafica due volte | nessuna | 2 casi di P.IVA doppia; aggancio e dizionario si spezzano in due | indice unico su P.IVA normalizzata per azienda, con unione guidata dei doppioni |
| D12 | La stessa merce caricata dalla fattura e dalla bolla | — (oggi la fattura non carica) | nasce con F12 | FR1-FR3: la fattura crea la bolla, la bolla vera si fonde; indice unico per fornitore + numero |
| D13 | Bolla dalla fattura e bolla vera con numeri scritti diversi (`0010736` e `10736`, `10.150` e `10150`) | l'indice confronta `upper(btrim(numero))` | **due bolle per lo stesso DDT** | chiave del numero normalizzata (solo lettere e cifre, senza zeri davanti), sempre insieme al fornitore |
| D14 | Bolla di fine anno registrata nell'anno nuovo | l'indice usa l'anno di `data_ricezione` | DDT del 30/12 dalla fattura e foto registrata il 02/01: anni diversi, **due bolle** | l'anno va preso dalla data del documento, non dalla data di ricezione |
| D11 | Due costi diversi con lo stesso nome e la stessa scadenza | indice `company_costs_unique_name_date` | è un **falso doppione**: due costi legittimi possono collidere e il secondo fallisce | da verificare chi scrive il nome; se serve, togliere l'indice o allargarlo |

---

## 7. Tutte le situazioni

Come si deve comportare il sistema in ogni caso reale. La colonna «oggi» dice se già lo fa.

| # | Situazione | Comportamento giusto | Oggi |
|---|---|---|---|
| S1 | Bolla, poi fattura (il caso normale) | conferma → aggancio → prezzo → costo ripartito | sì, se si conferma |
| S2 | **Fattura senza bolla** (bolla mai caricata) | la ripartizione decide anche la merce: a magazzino crea la bolla dalla fattura e la consegna (F12) | il costo sì, la merce no. Azienda C: 233 bolle citate, 22 caricate |
| S2b | **Fattura, poi la bolla** | la bolla si fonde con quella creata dalla fattura (F12, X3) | no |
| S3 | **Bolla senza fattura** (fattura in ritardo, merce in conto visione, omaggio) | resta «in attesa»; oltre i termini va nell'elenco; nessun costo nel frattempo | lo stato non esiste |
| S4 | **Fattura riepilogativa** di fine mese, N bolle, cantieri diversi | ripartita bolla per bolla dai riferimenti di linea | sì (`bolleDellaFattura`: 71 voci, 41 bolle) |
| S5 | **Consegna mista**: parte a magazzino, parte in cantiere | conferma per riga, destinazione per riga | sì nel database (`ddt_consegne`), da esporre |
| S6 | **Consegna parziale**: la bolla dice 100, ne arrivano 80 | si conferma 80; la riga resta aperta per 20 | sì |
| S7 | **Merce resa al fornitore** | reso sulla consegna originale (`tipo = 'reso'`); la nota di credito riduce il costo | il reso sì; il legame con la nota di credito no |
| S8 | **Quantità diverse** fra bolla e fattura | discordanza con la differenza in euro | no (F7) |
| S9 | **Prezzo diverso** da ODA o listino | discordanza; avviso di rincaro (`warehouse_rincari`, vuota) | no |
| S10 | **Unità diverse** (sacchi e kg, mq e pezzi, `mc` e `m3`) | normalizzazione, poi conversione dal dizionario (`fattura_conversioni_fornitore`, vuota) | solo normalizzazione |
| S11 | **Bolla illeggibile** | compilazione a mano con l'originale a fianco; le righe mancanti le dà la fattura all'aggancio | la compilazione sì; il completamento dalla fattura no |
| S12 | **Bolla senza numero** (`S.N. 11/09/26`) | si identifica per fornitore + data; aggancio proposto, mai automatico | da verificare |
| S13 | **Servizi sulla bolla** (trasporto, pompaggio calcestruzzo) | riga di tipo `servizio`: costo, mai giacenza | sì nel database |
| S14 | **Bancali e vuoti a rendere** | non sono merce: né giacenza né costo di commessa finché non si sa se tornano | no, oggi diventano articoli |
| S15 | **Fattura con ODA** | il costo è dell'ordine; la fattura lo conferma | sì (gestita a parte da `fattura_ddt_allinea`) |
| S16 | **Fornitore estero**, fattura PDF senza P.IVA italiana | identificazione per fornitore collegato; antidoppione senza P.IVA | **no: è il buco D4** |
| S17 | **Ritiro col nostro furgone** | la bolla vale uguale; nessun corriere | sì |
| S18 | **Stessa bolla da ufficio e operaio** | riconosciuta come la stessa | solo avviso (D2) |
| S19 | **Fattura d'acconto**, poi saldo | l'acconto non aggancia bolle; il saldo sì | da verificare |
| S20 | **Bolla su commessa chiusa o cancellata** | dedotta dall'ordine: si accetta; scelta a mano: vietata | sì (20281029230000) |

---

## 8. Difetti trovati

Misurati, non ipotizzati. Gravità: **alta** = soldi o dati sbagliati oggi; **media** = si
manifesta col prossimo uso; **bassa** = pulizia.

| # | Difetto | Gravità | Prova |
|---|---|---|---|
| B1 | La conferma della consegna non la fa nessuno: le bolle non diventano né giacenza né materiale ricevuto in commessa | **alta** | Azienda A 571/618 righe; Azienda D 121/121; Azienda B 67/67; 196 bolle Azienda A per il cantiere, 0 confermate |
| B2 | Fattura senza P.IVA e senza XML: nessun antidoppione | **chiuso 07/12** | `20290816110000`: trigger su fornitore o ragione sociale normalizzata + numero normalizzato + data; il lettore OCR lo sa prima di salvare |
| B3 | Aggancio automatico spento senza che il cliente lo sappia | media | Azienda D (15 bolle, 0 agganciate), Azienda E, Azienda F, Azienda G |
| B4 | Due lettori AI della bolla con schemi diversi; uno senza cache | media | `ai-ddt-analyzer` contro `ddt-ai-extract` |
| B5 | ~~La giacenza si può ancora caricare fuori dalla conferma (bozze WhatsApp/email, procedura vecchia)~~ chiuso con L6 | media | `conferma_carico_ddt`, `ddt_righe.movimento_id` |
| B6 | ~~Il costo dalla bolla è ancora possibile~~ chiuso (L6: già bloccato) | media (0 usi oggi) | `ddt_ricezione.company_cost_id` |
| B7 | ~~La quota a magazzino non si assegna mai~~ chiuso con L7 | media | 0 € su 4.074 costi |
| B8 | Unità di misura delle fatture vecchie non salvata (il parser l'ha imparata dopo) | media | Azienda A: nell'XML in 918 fatture su 1.383, salvata in 154 righe su 6.872 |
| B9 | Fornitori doppi per P.IVA | bassa | 2 gruppi |
| B10 | Una bolla senza fornitore sfugge all'antidoppione | **chiuso 07/12** | `20290816100000`: numero normalizzato + stessa data fra le bolle senza fornitore |
| B11 | Indice `company_costs_unique_name_date` può rifiutare costi legittimi | **non è un difetto** | protegge i costi ricorrenti (`upsert … ignoreDuplicates`) e la stessa fattura registrata due volte; il costo da fattura porta numero e fornitore nel nome. Resta da tradurre in italiano l'errore, se mai arriva |
| B12 | «Sotto scorta» calcolato in due modi | bassa | `WarehousePurchaseListTab.tsx:362` contro la statistica del database |
| B14 | L'indice delle bolle usa l'anno della data di **ricezione**: la stessa bolla a cavallo d'anno può entrare due volte | **non è un difetto** | `data_ricezione` è la data del documento: 282 agganci fattura→bolla su 282 hanno la stessa data. Il controllo vero è il trigger `trg_ddt_zz_duplicato_normalizzato` (numero normalizzato + anno, sotto lucchetto), non l'indice |
| B15 | L'indice confronta il numero solo con `upper(btrim)`: `0010736` e `10736` sono due bolle diverse | **chiuso 07/12** | il trigger normalizzava già punteggiatura e prefissi; `20290816120000` toglie anche gli zeri in testa (24 bolle, 0 nuovi conflitti) |
| B16 | Chi ha solo fatture non ha magazzino: la voce «A magazzino» sposta soldi, non merce | media | nessuna funzione carica la giacenza da una fattura. **07/12/2026: «Crea la bolla dalla fattura» (L4b) e, dalla ripartizione, la voce «a magazzino» propone di crearla (`20290822160000`)** |
| B13 | Tabelle mai usate che confondono lo schema | bassa | `warehouse_transfers`, `warehouse_lot_batches`, `inventory_audits`, `material_consumption_daily`, `cg_rimanenze_magazzino` (quest'ultima da riempire, L8) |

---

## 9. I lotti

Ogni lotto si pubblica da solo, si prova su dati veri in transazione annullata,
impersonando un utente dell'azienda e con la RETURNING (CLAUDE.md, «La riga appena creata
non esiste ancora»). Le migrazioni che scrivono dati vanno a lotti con `lock_timeout`.

### L0 — Le difese, prima di tutto (piccolo)

Prima di automatizzare, chiudere le porte da cui può entrare un doppione.
**Fatto il 07/12/2026** (tre migrazioni applicate e riallineate, test
`src/test/logic/doppioniSenzaFornitoreSenzaPivaSql.test.ts`):
- **B2/D4**: `20290816110000`, trigger `trg_fattura_ricevuta_doppione_senza_piva` + ricerca
  `fattura_ricevuta_doppione_senza_piva`, usata anche da `ai-fattura-ricevuta-ocr` per dire
  «già registrata» prima di salvare. L'impronta del PDF non serve: i tre file della tripla
  erano diversi, la chiave giusta è il contenuto. La tripla di Azienda H è stata sistemata il
  07/12/2026 col via del titolare: cancellate le due copie in più (nessun costo, bolla o altra
  riga le citava), resta la prima. I due PDF restano nello storage.
- **B10/D1**: `20290816100000`.
- **B11**: non è un difetto (vedi §8).
- **B14, B15**: il controllo c'era già come trigger; `20290816120000` toglie gli zeri in testa.
- *Verifica:* provato in transazione annullata (doppione rifiutato, altra data / altro
  fornitore / con P.IVA accettati, cambi di stato accettati, tripla esistente modificabile).
  La prova dal vivo «tre volte lo stesso PDF estero» va fatta dopo il deploy della funzione OCR.

### L1 — La conferma nel gesto del caricamento

**Fatto il 07/12/2026, prima parte** (ramo `magazzino-l0-l1`).

Misura di partenza: dal 12/11 la merce **per il magazzino** si carica già al salvataggio, ma su
`main` (01/12) quel carico è prudente apposta (spunta spenta di partenza, solo articoli già
riconosciuti, servizi esclusi). Le righe **per il cantiere** non si confermano mai al salvataggio.
Risultato: 672 righe per il cantiere e 136 per il magazzino mai confermate; **una sola** conferma
dal 30/11 al 07/12. Il collo di bottiglia è la schermata «Conferma consegne», dove ogni riga andava
scelta a mano. Quindi L1 non rende il salvataggio più aggressivo: rende la conferma un clic.

- **Proposta automatica** (`src/lib/ddt/propostaConferma.ts`): «Seleziona tutte e proponi» riempie
  per ogni riga aperta l'articolo esistente (stesso codice; o stesso nome esatto e unico, con la
  stessa unità), oppure «servizio» per trasporti, pompaggi, noli, manodopera e per i bancali a
  rendere (S13, S14), oppure «articolo nuovo dalla bolla». Se l'articolo trovato ha un'altra unità
  non propone niente: decide la persona, invece di creare un doppione. Le scelte fatte a mano
  restano. Sopra il tasto: «Proposta: N su articoli esistenti, M nuovi, K servizi».
- **Bancali** esclusi anche dal carico al salvataggio (prima diventavano articoli di magazzino).
  La regola è stretta apposta: «Calcestruzzo – sacco 25kg (bancale in legno a rendere)» resta merce.
- **Stato della bolla** calcolato: `ddt_stato_conferma(azienda)` (migrazione `20290816130000`,
  security invoker) → caricata / da_confermare / confermata / fatturata / senza_righe, con le righe
  aperte contate come `ddt_conferma_consegna`. Provata impersonando un utente: 265 bolle della sua
  azienda (235 da confermare, 480 righe), zero dell'altra, 0,7 s.
- **Elenco bolle**: «N bolle con merce da confermare», un tasto che filtra solo quelle.

**Fatto il 07/12/2026, seconda parte:**
- **Dopo il salvataggio** di una bolla si apre la sua pagina con `?conferma=1`: la sezione
  «Conferma consegne» viene in vista e la proposta è già fatta, da controllare e confermare.
- **Conferma in blocco** dall'elenco filtrato «Con merce da confermare» (`lib/ddt/confermaInBlocco.ts`,
  `ConfermaInBloccoDialog`): prima l'anteprima bolla per bolla, poi un tasto. Entra solo ciò che non
  chiede una scelta (articolo trovato con la stessa unità, articolo nuovo, servizio o bancale); restano
  fuori le bolle legate a un ordine d'acquisto, senza commessa o senza magazzino, e le righe con unità
  diversa o mancante. Una `ddt_conferma_consegna` per bolla: se una fallisce, le altre restano.
  Non decide da sola niente (§10.5 resta aperta): è la persona che preme.

**Prove in locale del 07/12/2026** (logica del ramo sui dati veri di Azienda A, scritture provate in
transazione annullata impersonando il titolare):
- **La conferma era rotta per tutti dal 30/11.** `ddt_conferma_consegna` chiede a
  `commercial_rpc_restricted` se l'utente è «ristretto» senza passargli l'azienda; l'id della bolla
  non era un'entità che il risolutore sapesse ricondurre a un'azienda, e il ramo «senza azienda»
  risponde «ristretto» a chiunque non sia amministratore di tutte le aziende con regole commerciali
  (ce n'è una). La chiamata passava così alla versione coi permessi dell'utente, che si ferma
  sull'INSERT in `ddt_operazioni_consegna`: 42501. Ultima conferma riuscita il 30/11.
  Correzione: `20290818200000_risoluzione_azienda_bolle` (bolla e riga di bolla risolvono la loro
  azienda, come le fatture in `20290808110000`). Provata: cantiere, servizio, magazzino (articolo
  esistente 10 → 30, 4 nuovi, 5 movimenti) e utente di un'altra azienda respinto.
  **Applicata in produzione il 07/12/2026** e registro riallineato; verificata subito dopo come
  titolare, in transazione annullata: risolutore «non ristretto», conferma riuscita.
  Lo stesso controllo senza azienda c'è in **569 funzioni**: da censire a parte.
- **Articoli doppi.** In magazzino «crea articolo» inserisce sempre: due bolle (o due righe) con lo
  stesso materiale nuovo creavano due articoli (15 righe, 8 doppioni su Azienda A). Ora la proposta
  segna «nuovo» solo la prima riga uguale, e la conferma in blocco ricalcola la proposta prima di
  ogni bolla: sui dati veri 292 articoli creati invece di 394, nessun doppione in magazzino.
- Le 186 bolle per il cantiere di Azienda A vanno su commesse senza alcun materiale: quasi tutte le
  righe diventano materiali nuovi della commessa, ed è giusto così.
- **Batteria di 20 casi** (stessa transazione annullata, risolutore corretto): tutti come atteso.
  | Caso | Esito |
  |---|---|
  | utente di un'altra azienda | respinto 42501 |
  | titolare, cantiere, 3 materiali nuovi | 3 materiali in commessa |
  | stesso invio ripetuto (stesso id operazione) | «già registrata», niente doppio |
  | stesso id, contenuto diverso | respinto 42501 |
  | nuovo id su righe già confermate | 409 «la consegna è cambiata» |
  | materiale + servizio sul cantiere | 1 materiale in commessa, servizio registrato senza articolo |
  | riga mandata a un'altra commessa della stessa azienda | accettata (si può dividere una bolla) |
  | magazzino 5 di 20, poi 15 di 15 | giacenza 10 → 30 |
  | residuo atteso vecchio (20 invece di 15) | 409 |
  | 1 oltre la bolla | respinto |
  | mq su articolo a pezzi | chiede di confermare l'unità |
  | materiale nuovo su due bolle, la seconda sull'articolo creato dalla prima | 1 articolo, 33 + 15 = 48 |
  | riga senza abbinamento su bolla con ordine | chiede di abbinarla all'OdA |
  | riga di un'altra bolla | respinto 42501 |
  | utente col solo permesso magazzino, su magazzino e su cantiere | accettato in entrambi |
  Da decidere: chi ha solo «Magazzino» oggi può confermare anche verso il cantiere (crea materiali
  in commessa). Coerente con «chi riceve la merce la smista», ma è una scelta.

**Seconda giornata di prove (07/12/2026, sera):**
- *Riga senza quantità*: la proposta di conferma in blocco la saltava in silenzio come «già
  fatta», e il server l'avrebbe rifiutata. Ora resta fra le saltate con «manca la quantità»
  (`confermaInBlocco.ts`, test).
- *Articolo doppio creato dalla conferma*: con «crea articolo», il server inseriva sempre una
  riga nuova in `warehouse_stock`. Due bolle dello stesso materiale → due articoli; stesso codice
  con unità diversa → `23505 duplicate key` crudo. Correzione scritta e provata in transazione
  annullata (migrazione `20290820200000`, **applicata in produzione il 07/12/2026**, riprovata dopo con gli stessi esiti): prima di creare cerca
  l'articolo per codice (o barcode) nello stesso magazzino con la stessa unità, poi per nome;
  se il codice è già di un articolo con altra unità o in altro magazzino, lo dice in italiano
  invece di esplodere. Esiti: 33 + 15 = 48 su un articolo solo; cartongesso stesso codice e
  nome diverso 427,2 → 580,8; unità diversa → messaggio chiaro.
- *Test della lettura OCR*: il controllo doppioni senza P.IVA (L0) chiama una rpc che il finto
  database del test non aveva: 500 invece di 200. Aggiunta al finto database.

**Simulazione su tutte le bolle aperte vere (07/12/2026, pomeriggio).** Il codice dell'app
(`pianoBolla`) sulle 319 bolle aperte senza OdA di 8 aziende (837 righe), poi quello che l'app
manderebbe, inviato al server vero azienda per azienda, impersonando un utente autorizzato, in
transazioni annullate. Trovato e corretto:
- *Note dell'autista contate come righe da guardare*: 90 delle 95 righe «manca la quantità» erano
  note («materiale caricato da…», «.», «commessa n. …»), senza quantità, unità né codice. Ora si
  segnala solo la riga che ha unità o codice.
- *Bolla per il magazzino senza magazzino*: se l'azienda ne ha uno solo è quello (19 bolle); se non
  ne ha nessuno (2 aziende) il motivo lo dice: «l'azienda non ha un magazzino: crealo, o manda la
  bolla al cantiere».
- *Commessa nel cestino*: l'app proponeva la bolla, il server la rifiutava («Scegli una commessa
  attiva»). Ora la bolla si ferma prima, col motivo.
- *Materiali doppi in commessa fra bolle diverse*: la proposta evita i doppioni dentro una bolla, non
  fra bolle: 11 gruppi doppi nella simulazione. Migrazione `20290820210000` (gemella di
  `20290820200000`): «crea materiale» riusa il materiale nato da un'altra bolla, stessa commessa,
  stessa unità, stesso codice o nome. Riprovata: 66 bolle su 66 confermate, 0 doppi, nessun
  materiale ricevuto oltre la quantità. **Applicata in produzione il 07/12/2026**: tre bolle di calcestruzzo
  sulla stessa commessa → un materiale, 10 + 10 + 8 = 28 mc. Corregge anche il messaggio del codice
  già usato, che ora nomina gli articoli a numeri di serie.
Esiti invariati e giusti: 0 doppi in magazzino, reso oltre la consegna rifiutato, barcode riconosciuto,
utente senza permessi respinto, utente col solo «Magazzino» accettato.
Da decidere: con più magazzini lo stesso codice non può stare in due magazzini (indice unico per
azienda su `internal_code`): oggi nessuno lo usa (i secondi magazzini sono vuoti).

**Resta per L1:**
- decisione §10.1 sull'arretrato (confermarlo in blocco o chiuderlo senza giacenza);
- *verifica dal vivo* dopo la pubblicazione: righe da confermare per azienda, prima e dopo.

### L2 — Un lettore AI solo

- Tutte le porte (ufficio, magazzino, WhatsApp, email) passano da `ddt-documenti-processa`.
- Cache sull'impronta del file: la stessa foto non si paga due volte.
- La misura vera della lettura: righe corrette a mano su righe lette.
- *Verifica:* stessa foto da due porte → stessa lettura, una sola riga di addebito.

### L3 — Il dizionario del fornitore

- Ogni conferma insegna (codice, descrizione normalizzata, unità → articolo).
- La conferma successiva propone l'articolo; con tutte le righe note e destinazione
  unica, conferma da sola (A3).
- Normalizzazione delle descrizioni; conversioni di unità per fornitore.
- **B9**: unione dei fornitori doppi, poi indice unico sulla P.IVA.
- *Verifica:* % di righe con articolo proposto e accettato senza modifica.

### L4 — Aggancio acceso e completo

- **B3**: interruttore acceso di partenza (decisione §10); rilancio sulle fatture già
  arrivate, a lotti.
- **B8**: rilettura degli XML in casa per l'unità di misura.
- S11: le righe che la bolla illeggibile non ha, le porta la fattura.
- *Verifica:* bolle agganciate / bolle citate, per azienda.

### L4b — La fattura carica il magazzino (F12)

Dipende da L0 (indice delle bolle corretto), L1 (conferma), L3 (dizionario), L4 (aggancio).
- **B16**: la voce «a magazzino» nella ripartizione crea la bolla dalla fattura e la
  consegna, nello stesso gesto (FR2, FR5).
- La bolla vera che arriva dopo si fonde (FR3, A9); quantità confrontate.
- Classificazione delle righe: merce, servizio, sconto, trasporto, cauzione (FR6).
  **Fatta il 07/12/2026, prima parte** (`_shared/tipoRigaFattura.ts`, regole fisse, niente AI):
  il lettore XML scrive su ogni riga `tipo_riga` e `tipo_riga_motivo`, più `tipo_cessione`
  (SC/PR/AB/AC) e `quantita_assente` quando il file non porta la quantità: `quantita` resta 1
  per chi ci fa i conti, ma il confronto con le bolle la legge come assente. Le righe salvate
  prima ricavano il tipo al volo. Nel confronto fattura↔bolle una riga che non è merce e non ha
  né bolla né ordine è «Non è merce» e non conta fra quelle da verificare; se qualcuno l'ha
  abbinata, si confronta come prima.
  Misura su 800 fatture vere (5.746 righe, 1.400 senza quantità): merce 35%, merce probabile 6%,
  descrittive 24%, spese 18% (bollette, canoni, carburante, incasso), servizi 7%, sconti 3%,
  cauzioni 0,4%, **da decidere 6%** (ristoranti, prodotti senza unità né bolla, testi liberi).
  Falsi positivi trovati rileggendo le righe non-merce con unità da materiale, e corretti:
  «distanziatore a incasso» e «filtro gasolio» (pezzi, non spese), «kit di servizio» (prodotto),
  «sale … *sconto particolare*» (prodotto in sconto, non uno sconto).
  Resta: le righe «da decidere» al dizionario del fornitore (L3), e l'uso del tipo nella
  ripartizione e nel carico a magazzino (sotto).
- **Fatta il 07/12/2026, seconda parte: «Crea la bolla dalla fattura»** (`fattura_crea_bolle`,
  migrazione `20290822110000`). Misura di partenza: delle fatture scartate dalla coda dei
  prezzi, 600 citavano un DDT mai caricato e 395 (lette da PDF, senza XML) citavano i DDT solo
  nel testo delle righe; nessuno di quei DDT era in casa.
  - È un **gesto**, mai automatico, dal riepilogo DDT della fattura, accanto a «Collega DDT»,
    quando il motivo è «il DDT citato non è in casa». Crea la bolla (`source='fattura'`) con le
    sole righe di merce e il prezzo della fattura, la collega e registra i prezzi come conferma
    di chi ha fatto il gesto. **La merce non entra**: la bolla resta da confermare e passa per la
    conferma di sempre (FR2). Diverso da FR5 di proposito: un clic non carica il magazzino.
  - I DDT si leggono dall'XML (`DatiDDT` / `RiferimentoNumeroLinea`); se l'XML li elenca senza
    righe, dalle intestazioni nel testo («Riferimento: DDT Nr. 004548 del 09/03/26»), ma solo se
    ogni DDT letto nel testo è anche nell'XML; senza XML, dal testo, anche quando il DDT è scritto
    dentro la riga («… BOLLA 2026002632 DATA 04/03/26»).
  - Rifiuta invece di indovinare: DDT citato ma illeggibile («Costi Trasporto Spedizione Nr.
    DDT25-007767», senza data); più DDT senza sapere a quale va ogni voce (**X7: qui si rifiuta,
    non si creano bolle vuote**); fattura differita TD24 senza un DDT leggibile; DDT che
    corrisponde a più bolle; note di credito, autofatture, fatture con ODA.
  - Una bolla che c'è già (stesso fornitore, numero, data vicina) si collega, non si ricrea:
    il secondo clic collega.
  - Trasporto, spese, sconti, cauzioni, bancali, canoni, posa, smaltimenti restano fuori.
  - Fattura accompagnatoria (nessun DDT citato in nessuna riga, e non TD24): la bolla prende
    numero e data della fattura (**§10.8 deciso**).
  - Prova su 130 fatture vere in coda, in transazioni annullate: 101 create, 13 rifiutate per
    DDT illeggibile, 2 per più DDT senza attribuzione, 3 senza voci di merce. Fattura da 99
    righe e 20 DDT: 3 secondi (il limite del browser è 8). Le righe si scrivono con un INSERT
    solo, e i prezzi senza passare riga per riga da `ddt_valorizza_applica`.
  - Simulazione su Demo 2 dal browser: fattura differita con due DDT nel testo e una riga di
    trasporto → due bolle (901: cemento e sabbia; 905: blocchi), trasporto escluso, prezzi
    «confermata»; conferma della consegna della 901 → carico a magazzino a 6,50 € e 45 €.
- **Il piano dei prezzi dice il motivo vero** (07/12/2026):
  - senza XML: «ddt_mancante» se la bolla non è in casa, non più «serve l'XML»
    (`20290822110000`);
  - XML senza `DatiDDT` che cita i DDT solo nel testo: «ddt_mancante», non «riferimento_ddt»
    (`20290822130000`, 65 fatture su 82);
  - bolla mai confermata: «consegna_da_confermare» («La bolla non è ancora confermata»), separato
    da «consegna», che resta per la consegna confermata ma diversa dalla riga
    (`20290822140000`; le 58 fatture ferme su «consegna» erano tutte del primo tipo);
  - bolle collegate con tutte le righe valorizzate da questa fattura, e nessun DDT citato che
    manca: «confermata» (o «aggiornata» se i prezzi li ha messi il sistema), anche quando l'XML
    non dice a quale DDT va ogni riga (`20290822120000`). Su 1.000 fatture in coda non cambia
    nessun esito di oggi.
- Interfaccia: la ripartizione mostra, voce per voce, «entra in magazzino» accanto
  all'importo. **Fatta il 07/12/2026** (`20290822160000_ripartizione_voci_entra_in_magazzino`):
  - `fattura_voci_merce(fattura)` dice per ogni voce di quale bolla è e che fine ha fatto la
    merce: entrata in magazzino, consegnata in cantiere, divisa, bolla da confermare, senza
    bolla, bolla non attribuita (più bolle senza legame riga per riga), non è merce. Conta solo
    la consegna confermata (FR4). Le righe salvate prima della classificazione si classificano
    nel browser con `tipoRigaFattura`.
  - Il dialogo «A quale commessa va?» lo scrive sotto ogni voce e ogni bolla, e avvisa quando la
    ripartizione contraddice la bolla («La bolla 901 l'ha consegnata in cantiere: non entra in
    magazzino»; «Non è merce: a magazzino va solo il costo»).
  - `fattura_crea_bolle(uuid)` scrive il numero di linea della fattura nelle valorizzazioni:
    le voci si ritrovano riga per riga anche quando la fattura cita più DDT.
  - Difetto trovato provando: una bolla creata dalla fattura e confermata nel Magazzino
    Principale risultava a «più destinazioni» (magazzino senza id + magazzino con id) e fermava
    la ripartizione automatica. Ora per il costo il magazzino è uno solo.
  - B16: se una voce di merce va a magazzino e la fattura non ha bolle, il dialogo propone
    (spunta già messa) «Crea anche la bolla dalla fattura»: dopo il salvataggio la crea, e la
    merce entra quando si conferma la consegna.
- *Verifica:* i dieci intrecci X1-X10 provati uno per uno, in transazione annullata, nei
  due ordini di arrivo: la giacenza finale è la stessa qualunque documento arrivi prima.

### L5 — Discordanze ed elenchi

- F7 riga per riga, con la differenza in euro; tolleranze configurabili.
- F8: i tre elenchi, e la sezione nel rapporto del mattino (A6).
- S7: il reso collegato alla nota di credito.
- *Verifica:* su Azienda A le discordanze trovate si controllano a mano una per una.
- **Fatto il 07/12/2026** (`20290820310000_discordanze_bolla_fattura`):
  - `ddt_discordanze(azienda, bolla)` confronta, per fattura e per articolo, la quantità della
    bolla (al netto dei resi) con quella fatturata (al netto delle note di credito sulle stesse
    bolle), e il prezzo fatturato con quello netto dell'ordine o, senza ordine, della bolla (S9,
    il rincaro). Esclude righe descrittive e non merce, fatture che citano bolle non caricate,
    bolle divise fra più fatture (per la quantità), unità diverse.
  - Soglie: `discordanze_scarto_pct` (2%), `discordanze_scarto_euro` (5 €) e
    `attesa_fattura_giorni` (60) in `platform_settings`, sovrascrivibili per azienda in
    `company_acquisti_impostazioni` con `discordanze_impostazioni_salva`.
  - `ddt_arrivate_non_fatturate(azienda)`: bolle confermate senza fattura oltre l'attesa, con
    la fattura dello stesso fornitore che le cita senza esserci collegata («da collegare»).
  - Leggono solo «Costi» o «Acquisti» (o l'amministratore); `anon` e le altre aziende 42501.
  - Interfaccia: nell'elenco bolle i filtri «N bolle non tornano con la fattura» e «N bolle
    arrivate e mai fatturate», con la differenza in euro sotto il numero; nella bolla il
    riquadro riga per riga accanto alla fattura.
  - A6: lo strumento di Silvio `controlli_bolle_fatture` entra nel brief del mattino.
  - S7: il reso e la nota di credito si compensano nel conto delle quantità (la bolla scende col
    reso, la fattura con la nota): non resta una discordanza. Vale per come è scritto il
    calcolo; un caso vero con reso e nota insieme, nei dati, ancora non c'è.
  - Misure del 07/12: su cinque aziende vere 1 discordanza vera (6 €, quantità) e 8 bolle mai
    fatturate; i 39 falsi positivi della prima versione (righe descrittive, bolle non caricate,
    trasporto) tolti uno per uno.
  - Soglie: Impostazioni → Acquisti e materiali → «Bolla e fattura che non tornano» (vuoto = vale
    quella di piattaforma). Se un controllo non trova niente, l'elenco vuoto offre «Mostra tutte le bolle».

### L6 — Una strada sola per la giacenza e per il costo

- **B5**: le bozze WhatsApp/email diventano bolle e passano dalla conferma.
- **B6**: niente costo dalla bolla agganciata; solo per il fornitore «senza fattura».
- La procedura vecchia resta leggibile, nessun codice nuovo la scrive.
- *Verifica:* nessuna funzione scrive `warehouse_movements` da una bolla fuori da
  `ddt_conferma_consegna`; doppio clic e doppio invio non raddoppiano.

**Fatto il 07/12/2026** (migrazione `20290821200000_bolla_strada_unica_giacenza`):
- «Registra la bolla» sulle bozze WhatsApp/email non carica più il magazzino: trova la
  bolla con lo stesso numero (normalizzato, stesso fornitore e anno) o la crea, ne copia
  le righe lette e segna la bozza col legame `email_ddt_carico.ddt_ricezione_id`. La
  merce si conferma poi dalla bolla, riga per riga. Se la merce di quella bolla era già
  arrivata con un'altra strada, le righe non si copiano e il messaggio lo dice.
  Seconda pressione: «già confermata», nessun effetto.
- Bolla con righe sue: la procedura vecchia («Ricevi» in fondo alla bolla,
  `ricezione_ddt_legacy_guard`, ricevimento merce agganciato) rifiuta con PT409 e
  rimanda a «Conferma consegna»; il pulsante non compare più.
- B6 era già chiuso: `warehouse_register_carico_v2` rifiuta costo e bolla insieme e il
  vincolo `ddt_ricezione_costo_una_volta_sola` tiene un costo per bolla.
- Le due righe demo arrivate con la procedura vecchia sono state segnate come ricevute,
  così la conferma non le carica una seconda volta.

### L7 — Prezzo vero e quota a magazzino

- **B7**: la ripartizione assegna da sé a magazzino la quota delle consegne a magazzino.
- F4 sulla giacenza: medio ponderato da provvisorio a vero; avviso di rincaro (S9).
- *Verifica:* `sum(quota_magazzino)` > 0; il margine di commessa non cambia per uno
  spostamento dello stesso importo.

**Fatto il 07/12/2026** (migrazioni `20290821210000_magazzino_prezzo_vero_quota`,
`20290821220000_magazzino_prezzi_fatture_mai_verificate`). I pezzi c'erano quasi tutti
(`fattura_ddt_allinea` calcola la quota, `ddt_prezzo_stock` ricostruisce il medio,
`magazzino_annota_rincaro` segna i rincari); tre difetti li tenevano fermi:
- il piano dei prezzi rifiutava ogni riga consegnata **solo** a magazzino («consegna»):
  delle 55 consegne a magazzino nessuna aveva mai preso il prezzo della fattura. Nello
  stesso piano, le righe di testo con quantità «0» erano scambiate per merce senza prezzo;
- il medio non si ricostruiva se la bolla era confermata in un giorno diverso dall'arrivo:
  ora si sospende solo se l'articolo ha avuto uscite fra l'arrivo e la conferma;
- il rincaro si valutava solo all'inserimento del carico: ora anche quando il prezzo vero
  cambia il costo del carico (e sparisce se il prezzo vero lo smentisce).

B7: 14 fatture tutte a magazzino, mai ripartite perché le bolle erano state completate con
operazioni massive, ora hanno la loro quota (7.264,67 €). **Non** riallineate: 18 fatture
della stessa azienda che andrebbero su commesse (circa 55.000 €), perché cambierebbero il
margine di commesse vive; e 1.303 fatture (12 aziende) che la coda dei prezzi non ha mai
visto, perché porterebbero il prezzo sulle voci di commessa. Si accodano con una decisione.

Decisione presa lo stesso giorno (`20290821230000_fatture_ripartizione_e_prezzi_arretrati`):
le 18 fatture sono state ripartite sulle commesse e le fatture mai verificate accodate
(1.355 in coda; il cron ne lavora 12 al minuto, circa due ore).

### L7b — L'abbinamento impara, le differenze si chiudono

**Fatto il 07/12/2026** (`20290821240000_abbinamento_imparato_e_decisioni_discordanze`).
Il margine d'errore stava nell'abbinamento per descrizione esatta: la stessa voce scritta in
un modo in bolla e in un altro in fattura non si abbinava, e le differenze sparivano in
silenzio oppure il prezzo restava da scrivere a mano.
- **Dizionario del fornitore imparato solo dalle persone.** Quando qualcuno sceglie a mano
  la riga della fattura per una riga della bolla, `ddt_valorizza_applica` registra
  l'equivalenza in `fattura_equivalenze_fornitore` (per fornitore, descrizioni
  normalizzate, mai descrizioni sotto gli 8 caratteri o generiche come «materiale vario»).
  La usano il piano dei prezzi (`ddt_piano_prezzi_riferimento`), le discordanze e la
  proposta sullo schermo, **sempre** con le guardie di prima: candidato unico, unità
  compatibile, quantità e prezzo validi. Un'equivalenza sbagliata si spegne con
  `fattura_equivalenza_disattiva`. L'automatismo non insegna mai a sé stesso.
- **Ogni differenza si chiude con una decisione** (`discordanza_decidi`,
  `ddt_discordanze_decisioni`): «Accetta il rincaro» la toglie da elenchi e conteggi;
  «Nota chiesta» la lascia in vista, segnata con la data, finché la nota di credito non
  la compensa. Le accettate si vedono e si riaprono, con chi e quando.
- Riquadro ridisegnato: il collegamento alla fattura una volta sola, una riga per voce
  con confronto e differenza allineati, e l'elenco dei prezzi già presi dalla fattura
  ridotto a una riga di riepilogo apribile.

### L8 — La pagina del magazzino e le rimanenze

- F10: la pagina sulle quattro domande del titolare; **B12**; **B13**.
- F11: rimanenze nel controllo di gestione a fine periodo.

**Fatto il 07/12/2026.**
- **F10.** La fascia in testa al magazzino risponde alle quattro domande: *cosa ho*
  (articoli a stock), *quanto vale* (valore inventario), *cosa è arrivato e non è fatturato*
  (nuovo riquadro «Arrivata, non fatturata»: le bolle di `ddt_arrivate_non_fatturate`, col
  valore), *cosa non torna* (nuovo riquadro «Bolla e fattura non tornano»: le righe di
  `ddt_discordanze`, con la differenza in euro). I due riquadri nuovi aprono l'elenco dei DDT
  già filtrato (`ddt_focus=non_fatturate` / `non_tornano`); si vedono solo con il permesso dei
  controlli (costi, acquisti o amministratore). Entrano anche nelle scelte dei riquadri già
  salvate, una volta sola. Su Demo 2: 2 bolle e 252,00 € (41+44+103+26+8+30), gli stessi
  numeri dell'elenco DDT. Con sei riquadri la fascia va a capo invece di sovrapporre le
  cifre; sul telefono i numeri stanno sotto il titolo, due per riga.
- **B12** era già chiuso il 17/11/2026: «sotto scorta» è uno solo (`isSottoScorta`, il
  disponibile sotto il minimo), nel riquadro e nella lista acquisti.
- **F11.** `cg_rimanenze_magazzino` non era vuota per un difetto: si riempie quando si
  registrano le rimanenze di fine anno in contabilità (`contabilita_rimanenze`), e nessuno
  l'ha ancora fatto. Il difetto vero era la **proposta**: la giacenza di oggi, non quella al
  31/12. Chi chiude il 2026 a febbraio si vedeva proporre il magazzino di febbraio. Ora la
  proposta viene da `magazzino_valore_al(azienda, data)`: quantità alla data = giacenza di
  oggi − movimenti successivi (i movimenti ricostruiscono la giacenza di 196 articoli su
  196); costo medio = quello di oggi se l'articolo non si è più mosso, altrimenti il medio
  ponderato rifatto sui carichi fino alla data. Misurato: alla data di oggi il valore è
  identico a quello attuale in tutte e 6 le aziende con giacenza; Demo 2 al 31/12/2025 dà
  43.217,20 € (9 articoli, 6 col medio ricostruito), al 31/12/2026 174.137,50 €.
- **B13**, misurato: le quattro tabelle sono vuote, ma tre hanno dietro una funzione vera
  dell'app mai usata dalle aziende (`warehouse_transfers` → pannello trasferimenti,
  `warehouse_lot_batches` → lotti, `inventory_audits` → inventario fisico): non sono schema
  morto e non si tolgono. Solo `material_consumption_daily` non è citata da nessun codice:
  si può togliere in una pulizia a parte, dopo aver controllato catalogo del backup e purga.

**Ordine e dipendenze**

```
L0 difese ──► L1 conferma ──► L3 dizionario ──► L4b fattura carica ──► L7 prezzo e quota ──► L8 pagina
                  │                                ▲
                  └──► L5 discordanze              │
L4 aggancio ───────────────────────────────────────┘   (indipendente; serve a L4b e L5)
L2 lettore unico   (indipendente)
L6 una strada      (dopo L1)
```

L0, L2 e L4 non dipendono da niente e si possono fare in parallelo.

---

## 10. Da decidere

1. **Arretrato**: si propone la conferma in blocco delle bolle vecchie (Azienda A 571 righe),
   o si parte dalle nuove?
2. **Aggancio automatico**: acceso di partenza per tutte, o scelta dell'azienda?
3. **Discordanza**: blocca qualcosa (pagamento, valorizzazione) o segnala soltanto?
4. **Riga per il cantiere senza articolo in commessa**: si crea l'articolo da sola
   (com'è oggi) o resta in sospeso?
5. **Conferma automatica (A3)**: accesa di partenza quando il dizionario è sicuro, o solo
   su richiesta dell'azienda?
6. **Tolleranza delle discordanze**: in percentuale, in euro, o tutte e due?
7. **Fattura che carica il magazzino**: sempre disponibile, o solo per le aziende che
   dichiarano di tenere un magazzino?
8. ~~**Fattura accompagnatoria senza DDT citati**: la bolla dalla fattura prende il numero
   della fattura (proposta), o un numero proprio?~~ **Deciso il 07/12/2026**: il numero e la
   data della fattura. Mai per una differita (TD24), che senza DDT leggibili si rifiuta.
