# I tre incarichi bloccanti del motore acquisti: cosa è fatto, cosa resta aperto

30/11/2026 · ramo `claude/iva-motore-acquisti-b5120a`, tagliato da
`claude/iva-motore-vp3-54568f` (`b8c36b3df`) · **nessun push**

Tre commit, uno per incarico, separabili:

| | Incarico | Commit | Migrazione |
|---|---|---|---|
| L25 | Aliquota del reverse charge | `2c0975fc4` | `20290723100000_iva_reverse_charge_aliquota_non_presunta` |
| L11 | Termine di detrazione | `5be1b7268` | `20290723110000_iva_termine_detrazione_due_anni` |
| L6 | Regola del 15 del mese successivo | `2fde887ea` | `20290723120000_iva_regola_del_quindici_e_movimenti_a_cavallo` |

Tutte e tre applicate con `apply_migration` e con la riga del registro riallineata subito
dopo, in una chiamata MCP a parte. Le correzioni di `b8c36b3df` — VP3 senza il fuori campo
(N2.2) e identificativo software nell'XML — non sono state toccate: il VP3 di ottobre resta
128.509,66, come prima.

---

## 1. Quello che ho riletto su fonte primaria

Normattiva, letto il 30/11/2026. Dove scrivo «alla lettera» ho il testo del comma, non una
parafrasi.

### Verificato, e conferma quello che il piano diceva

**Art. 1 c. 1 DPR 100/1998** — testo consolidato in vigore dal 06/08/2024, nessuna modifica
successiva sulla pagina. Il comma ha **tre** periodi; il secondo dice alla lettera: «può
essere esercitato il diritto alla detrazione dell'imposta relativa ai documenti di acquisto
ricevuti e annotati entro il 15 del mese successivo a quello di effettuazione
dell'operazione, fatta eccezione per i documenti di acquisto relativi ad operazioni
effettuate nell'anno precedente».
→ [Normattiva, DPR 100/1998 consolidato](https://www.normattiva.it/eli/id/1998/04/16/098G0158/CONSOLIDATED)

**D.Lgs. 7 agosto 2026 n. 148** — esiste: GU n. 185 dell'11/08/2026, suppl. ord. n. 30,
entrata in vigore 12/08/2026. L'art. 12, intitolato «Detrazione», dispone alla lettera:
- c. 1 lett. a): all'art. 19 c. 1 secondo periodo, «all'anno» → «al secondo anno successivo
  a quello»;
- c. 1 lett. b): all'art. 25 primo comma, «all'anno di ricezione della fattura e con
  riferimento al medesimo anno» → «al secondo anno successivo a quello di ricezione della
  fattura».
Il c. 2 fa le stesse due sostituzioni nel Testo unico IVA (artt. 56 e 88 del D.Lgs. 10/2026),
che è il testo che vale dal 1° gennaio 2027.
→ [Normattiva, D.Lgs. 148/2026 art. 12](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2026;148~art12)

Il §3.9 dell'analisi normativa avvertiva di essersi fermata alle pagine Brocardi. **Il testo
letterale le conferma su tutti e tre i punti**: non c'era niente da correggere nel piano.

### Non verificabile, e lo dico

- **Gli artt. 19 e 25 del DPR 633/72 nel testo di oggi.** Le pagine Normattiva dei due
  articoli caricano, ma il testo leggibile si ferma all'indice, e quel che se ne ricava li dà
  per «ARTICOLO ABROGATO DAL D.LGS. 19 GENNAIO 2026, N. 10 — testo in vigore dal 1-1-2027»:
  è una versione **futura**, non quella di oggi. Il contenuto della modifica l'ho quindi
  preso dal testo che la dispone (l'art. 12 del correttivo), non dall'articolo consolidato.
  Per il risultato non cambia nulla, ma la catena della prova è questa.
- **`def.finanze.it` non risponde**: errore di certificato TLS. Nessuna fonte secondaria è
  stata messa al suo posto.
- **Il 30 aprile come termine della dichiarazione IVA annuale** (art. 8 DPR 322/1998) non
  l'ho riletto su Normattiva. È l'unica data di questi tre incarichi che resta su memoria, e
  sta scritta nel commento di `iva_detrazione_scadenza` perché chi la rilegge sappia dove
  guardare. Se quel termine fosse diverso, cambia di un pezzo la scadenza calcolata, non la
  regola dei due anni.

### Resta aperto, e non l'ho deciso io

**§3.2 — la norma transitoria del D.Lgs. 148/2026 non c'è, negli articoli letti.** L'art. 12
non ne contiene; il Titolo XII («Disposizioni di coordinamento e finali») ha gli artt. 35
(coordinamento, parla d'altro), 36 (disposizioni finanziarie) e 37 (sola entrata in vigore).
Non sono stati letti gli artt. 2-11 e 13-34. Quindi per un diritto sorto **fino al 2025**, il
cui termine vecchio era già scaduto il 12 agosto 2026, nessuno qui può dire se il termine
nuovo lo recuperi. Il codice **non** lo dichiara scaduto e **non** lo dichiara salvo: lo mette
in `termine_incerto`, con l'avvertenza scritta accanto. Dal 2026 in poi il dubbio non c'è,
perché il termine vecchio di un diritto 2026 scadeva il 30/04/2027, cioè era ancora aperto
quando il correttivo è entrato in vigore.

**§3.1 — la finestra del 15 per i trimestrali: il comportamento NON è cambiato.** Il comma
1-bis dell'art. 1 DPR 100/1998 estende ai trimestrali su opzione «le disposizioni di cui al
comma 1, **ultimo** periodo». Ma l'ultimo periodo del comma 1 non è quello sulla detrazione:
è il terzo, che comincia «Il contribuente, qualora richiesto dagli organi
dell'Amministrazione finanziaria, fornisce gli elementi…». La frase sulla detrazione è il
**secondo** periodo. Letto alla lettera, il comma 1-bis **non** estende ai trimestrali la
retro-detrazione; le fonti professionali, sulla scorta di una risposta dell'Agenzia del
23/01/2019, dicono il contrario e spostano la finestra al 15 del **secondo** mese successivo
al trimestre. Il testo non scioglie il dubbio e io non l'ho sciolto: i trimestrali continuano
a usare la regola mensile, che è la lettera della norma. Va chiesto al commercialista prima
di toccarlo, e Edilizia Scavolo è mensile, quindi i suoi dati non rispondono alla domanda.

---

## 2. L25 — L'aliquota del reverse charge: basta presumere

Il difetto era `coalesce(a.aliquota_reverse_charge, 22)` nella CTE `rc` del motore. Ora
l'aliquota si **prende**, in quest'ordine:

1. `fatture_ricevute.aliquota_reverse_charge`, se indicata;
2. l'aliquota della riga del riepilogo, se maggiore di zero (alcuni fornitori compilano il
   campo anche con natura N6);
3. il codice IVA fermo sulla riga (`codice_iva` o `codice`), risolto sull'anagrafica
   `iva_codici` del lotto 1: è lì che vivono 4RE, 10RE e 22RE.

Dove resta ignota, la riga **non viene integrata**: imposta zero, il documento esce per nome
in `documenti.reverse_charge_da_chiedere` e la liquidazione resta bloccata col motivo
scritto, che non dice più «aliquota presunta» ma chiede l'aliquota. La nuova funzione è
`iva_rc_aliquota(azienda, aliquota_documento, riga)`; la chiave di uscita
`reverse_charge_aliquota_ignota` ha il nome giusto, e `reverse_charge_aliquota_presunta`
resta come alias perché il cancello di `liquidazione_iva_righi` la legge.

**Accettazione: raggiunta, al centesimo.** Sui dati veri di Edilizia Scavolo, ottobre 2026,
in transazioni annullate:

| | VP4 (IVA esigibile) | |
|---|---|---|
| prima | 32.815,76 | i 7.480,00 inventati al 22% |
| senza aliquota, dopo | **25.335,76** | i 7.480,00 non ci sono più; i due documenti escono per nome |
| col 4% sul documento | **26.695,76** | = **26.695,76** trasmesso all'Agenzia |
| col solo codice 4RE sulla riga | **26.695,76** | IVA reverse charge 1.360,00 = 34.000 × 4% |

Lo scarto di 6.120,00 è sparito. I due documenti sono le fatture GRASSI VINCENZO nr. 40 del
02/10 (14.000,00) e nr. 41 del 12/10 (20.000,00): natura N6.3, aliquota «0» sul riepilogo,
`aliquota_reverse_charge` NULL. L'aliquota, su quei documenti, **non c'è**: il sistema adesso
lo dice invece di inventarla.

### Quanto pesava, su tutta la produzione

Il difetto non era di Edilizia Scavolo. Contando tutte le righe in reverse charge (natura N6)
delle fatture ricevute non-integrazione, al 30/11/2026:

| | |
|---|---|
| documenti senza aliquota ricavabile | **544**, su **9 aziende** |
| imponibile interessato | **4.575.213,44** |
| IVA che veniva integrata al 22% su entrambi i lati | **1.006.546,96** |
| documenti in cui l'aliquota si trova già oggi | **0** |

Un milione di imposta inventata, e nessun documento in produzione ha oggi l'aliquota
indicata né il codice IVA sulla riga. **Questa è la conseguenza operativa da dire al
titolare**: la regola è giusta, ma perché quelle 544 fatture entrino in liquidazione qualcuno
deve indicare l'aliquota — sul documento, o caricando i codici 4RE/10RE/22RE
nell'anagrafica del lotto 1 e mettendoli sulle righe. Nessuna azienda, però, viene bloccata
oggi che prima non lo fosse: il cancello si chiudeva già sullo stesso conteggio (la
condizione era identica, `aliquota_reverse_charge IS NULL`), e col codice nuovo quel
conteggio può solo scendere. Cambia il numero che la persona legge in anteprima, non
l'esito del controllo.

---

## 3. L11 — Il termine di detrazione

- `iva_detrazione_scadenza(anno)` → l'ultimo giorno utile: 30 aprile del terzo anno dopo
  quello in cui il diritto è sorto (dichiarazione del secondo anno successivo). Diritto 2026
  → 30/04/2029.
- `iva_detrazione_stato(anno, oggi)` → `in_termine` / `in_scadenza` (ultimi 90 giorni) /
  `fuori_termine` / `termine_incerto`.
- `iva_detrazione_termini(azienda, oggi)` → l'elenco dei documenti non in termine, con la
  norma e l'avvertenza sulla transitoria mancante scritte dentro la risposta.
- Il motore conta `acquisti_fuori_termine_detrazione` e
  `acquisti_termine_detrazione_incerto`, e un periodo che contiene un acquisto fuori termine
  non si conferma in silenzio: il cancello di `liquidazione_iva_righi` dice perché.

L'anno del diritto è quello della **data della fattura** (art. 19, effettuazione), che non è
mai posteriore all'anno di ricezione dell'art. 25: fra i due termini è il più prudente.

**Sui dati veri di produzione, al 30/11/2026**, la regola classifica così le fatture ricevute
con imposta:

| Stato | Documenti | Aziende | Imposta |
|---|---|---|---|
| in termine | 6.224 | 14 | 2.220.729,89 |
| **fuori termine** | **3.060** | 3 | **1.163.316,39** |
| **termine incerto** | **7.445** | 8 | **3.291.436,90** |

Su Edilizia Scavolo l'elenco è vuoto: le sue fatture sono tutte del 2026. I 7.445 a termine
incerto sono esattamente il motivo per cui il §3.2 va chiuso con un commercialista prima di
mostrare al titolare un numero come «perso».

---

## 4. L6 — La regola del 15 del mese successivo

### Cos'era sbagliato

`data_detrazione_iva` guardava **solo la ricezione**. La norma chiede che il documento sia
«ricevuto **e** annotato» entro il 15: una fattura ricevuta il 10/04 ma annotata il 20/04
veniva detratta a marzo, e non si può. Adesso conta il **più tardo** dei due momenti.

### Due date per ogni acquisto, dedotte finché nessuno le conferma

- **competenza** = `data_competenza_iva`, altrimenti la data della fattura;
- **registrazione** = `data_registrazione_iva`, altrimenti la data del protocollo IVA
  (`iva_protocolli`), altrimenti la ricezione (SdI o dichiarata), altrimenti la data della
  fattura.

Entrambe escono dalla vista `fatture_ricevute_periodo_iva` come `data_competenza` e
`data_registrazione`, insieme a `competenza_confermata`.

### Nessuna migrazione di dati, e l'ho misurato

Le quattro colonne nuove (`data_competenza_iva`, `data_registrazione_iva`,
`competenza_iva_confermata_da`, `competenza_iva_confermata_at`) nascono **nullable e senza
default**: solo metadati, nessuna riscrittura delle 19.950 righe / 438 MB di
`fatture_ricevute` — che è la trappola della sezione «Migrazioni che toccano i dati» del
`CLAUDE.md`. `lock_timeout` a 3 s e `statement_timeout` a 60 s comunque impostati.

Con le colonne vuote e senza protocollo la registrazione dedotta **è** la ricezione, cioè
esattamente quello che la vista faceva prima. Verificato su **tutte** le 19.950 fatture
ricevute di produzione: **zero** documenti cambiano mese di detrazione. Ottobre 2026 di
Edilizia Scavolo resta VP3 128.509,66 e VP5 20.309,76, identici a prima.

La competenza si **salva** solo quando qualcuno la conferma, con
`iva_competenza_salva(fattura, competenza, registrazione)`: chiede
`contabilita_puo_scrivere`, rifiuta una competenza lontana più di 800 giorni dalla data della
fattura, rifiuta una registrazione anteriore alla competenza, e rifiuta se il periodo da cui
il documento esce o quello in cui entra è **già dentro una LIPE confermata**. Passando NULL
si torna al valore dedotto. Provato su Demo 2, settembre 2026 già `reviewed_commercialista`:
rifiutato con 42501.

### Il prospetto dei movimenti a cavallo

`iva_movimenti_a_cavallo(azienda, dal, al)` dà i due elenchi che lo studio stampa:
- `competenza_dentro_registrazione_fuori`
- `registrazione_dentro_competenza_fuori`

Per ogni documento: numero, fornitore, data della fattura, competenza, registrazione, **la
data in cui la detrazione cade davvero**, imponibile e imposta. In coda a ciascun elenco il
riepilogo per numerazione IVA (sezionale), e dentro la risposta il testo della norma.

### Accettazione: raggiunta su dati SINTETICI, e lo dico chiaramente

**I dati veri non bastano**, come il referto del 30/11 aveva già previsto: le 69 fatture di
marzo 2026 di Edilizia Scavolo sono gusci senza riepilogo IVA (526 documenti così da gennaio
a luglio) e la liquidazione di marzo torna tutta a zero. Nessun codice può riprodurre i
totali di un registro che non c'è.

Quindi i totali dello studio sono stati riprodotti con documenti sintetici, inseriti in una
transazione annullata su Edilizia Scavolo:

| Elenco | Nostro | Studio |
|---|---|---|
| competenza nel periodo, registrazione fuori (12 fatture del 31/03 annotate il 15/04) | 12 doc — **122.589,14** — **26.969,63** | 12 doc — 122.589,14 — 26.969,63 |
| registrazione nel periodo, competenza fuori (9 fatture del 20/02 annotate il 10/03) | 9 doc — **109.051,31** — **23.553,46** | 109.051,31 — 23.553,46 |

Entrambi al centesimo. Dello studio conosciamo il numero di documenti solo per il primo
elenco (12, e torna); del secondo abbiamo i totali, e tornano. Le 69 fatture vere di marzo
non inquinano gli elenchi, perché la loro registrazione dedotta cade dentro il periodo.

**La prova sui dati veri resta impossibile** finché i riepiloghi IVA di gennaio-luglio non
vengono caricati: è l'incarico di bonifica dei dati, non questo, e tocca dati di un cliente
vero.

---

## 5. Prove automatiche

`src/test/logic/ivaRegoleAcquisti.test.ts` — 20 prove, tutte verdi. Gira su un Postgres vero
(PGlite) e prende il codice SQL **dalle migrazioni**, non da una copia: se una migrazione
cambia, la prova cambia con lei. Copre le funzioni pure, quelle che decidono: l'ordine delle
fonti dell'aliquota del reverse charge (compresi il codice disattivato, quello di un'altra
azienda e l'aliquota «0» che non è un'aliquota), i quattro stati del termine di detrazione
con la riga del `termine_incerto`, e i casi della finestra del 15 — annotata il 15, annotata
il 16, ricevuta dentro ma annotata fuori, e il salto d'anno.

`liquidazione_iva_periodo` **non** è in quella prova: l'impianto PGlite del progetto ne monta
una versione del 2028, mentre le mie migrazioni correggono per sostituzione testuale il corpo
di produzione (lo stesso idioma di `20290721170000`, con la guardia che **ferma** la
migrazione se il punto da sostituire non c'è più, invece di passare in silenzio). Il motore è
stato provato in transazioni annullate sui dati veri, e i numeri sono quelli delle tabelle
qui sopra.

Le prove IVA preesistenti restano verdi: `ivaCalcolo.test.ts` e
`ivaRicezioneImpostazioni.test.ts`, 25 su 25 — tiene anche l'asserzione su
`reverse_charge_aliquota_presunta`, che continua a esistere come alias.

Collaudo più largo, in transazione annullata: `liquidazione_iva_periodo` su **otto aziende**
diverse, ottobre 2026 in mensile **e** terzo trimestre in trimestrale — `calcolabile: true`
su tutte, nessun errore, VP3 e VP4 coerenti. È la prova che le tre migrazioni non hanno rotto
il motore per nessuno, non solo per Edilizia Scavolo.

---

## 6. Due cose per chi pubblica

- **Non ho fatto push.** Tre commit sul ramo, il push lo lancia il titolare.
- **Il registro delle migrazioni, da solo, il mio ramo non lo chiude.** Il database ha
  applicate anche `20290720100000_iva_codici_anagrafica`,
  `20290720110000_iva_riepilogo_registri`, `20290722100000_iva_codici_norma` e
  `20290722110000_iva_beni_sorvegliati_rettifica_detrazione`, i cui **file stanno su altri
  rami** e non nel mio. La mia L25 **dipende** da `iva_codici` (la migrazione si ferma con un
  messaggio esplicito se la tabella manca). I rami vanno pubblicati insieme, o il controllo
  Supabase Preview resta rosso perché il registro e la cartella non coincidono.
- **I tipi del database non sono stati rigenerati.** Le quattro colonne nuove di
  `fatture_ricevute` non sono in `src/integrations/supabase/types.ts`, e non servono: nessun
  codice TypeScript le legge ancora. Chi costruirà la scheda del prospetto le rigenererà
  allora, in blocco, come dice la nota sulla catena TS2589.
