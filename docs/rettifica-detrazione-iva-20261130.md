# Rettifica della detrazione e beni sotto sorveglianza (lotto L13)

30 novembre 2026. Incarico L13 del piano `piano-liquidazione-iva-completa-20261130.md`,
descritto in `conformita-iva-normativa-20261130.md` §L13 e alla riga 21 della tabella §1.3.

Un'impresa edile compra fabbricati, capannoni e macchine. L'art. 19-bis2 DPR 633/72 impone di
sorvegliarli cinque anni (beni ammortizzabili) o dieci (fabbricati) e di rettificare la
detrazione quando il pro-rata varia di oltre dieci punti. Prima di questo lotto non ne
tenevamo traccia in nessun modo.

---

## 1. La norma verificata su fonte primaria

L'analisi di conformità dichiara essa stessa, al §3.9, di essersi fermata a fonti secondarie.
Ho rifatto la verifica. Esito:

**Normattiva non è stato raggiungibile per l'articolo.** Gli URN restituiscono la pagina di
navigazione dell'atto, non il testo dell'articolo; l'endpoint `caricaArticolo` risponde con
«Errore nel caricamento delle informazioni»; `def.finanze.it` ha un certificato TLS non
verificabile; `www1.finanze.gov.it` risponde 404. Per l'**art. 19-bis2 nel testo vigente oggi**
resto quindi su fonte secondaria (Brocardi, aggiornato al 12/08/2026).

**La Gazzetta Ufficiale sì.** Il PDF del Supplemento ordinario n. 4/L alla GU n. 24 del
30 gennaio 2026 contiene il D.Lgs. 19 gennaio 2026 n. 10 (Testo unico IVA). L'ho scaricato ed
estratto il testo. Da lì vengono, **su fonte primaria**:

| Punto | Esito | Dove |
|---|---|---|
| Testo integrale dell'**art. 59** («Rettifica della detrazione») | verificato | GU, Suppl. ord. 4/L alla GU 24 del 30/01/2026, pp. 48-50 |
| L'art. 59 è la trasposizione dell'art. 19-bis2 DPR 633/72 | verificato: lo dice la rubrica stessa dell'articolo | ivi |
| **Decorrenza del Testo unico: 1° gennaio 2027** | verificato — art. 171: «Le disposizioni del presente testo unico si applicano a decorrere dal 1° gennaio 2027» | ivi |
| Quattro anni successivi all'entrata in funzione; dieci anni per i fabbricati | verificato | art. 59 c. 2 e c. 7 |
| Soglia della variazione: «superiore a dieci punti» | verificato | art. 59 c. 3 |
| Soglia di costo unitario e coefficiente del 25% | verificato | art. 59 c. 4 |
| Cessione nel periodo di rettifica | verificato | art. 59 c. 5 |
| Le rettifiche si fanno **nella dichiarazione annuale** | verificato | art. 59 c. 8 |

Siccome il Testo unico è dichiaratamente compilativo e la sua rubrica rinvia all'art. 19-bis2,
e siccome il testo dell'art. 59 coincide parola per parola con quello dell'art. 19-bis2 letto
sulla fonte secondaria, considero i **numeri** (4 anni, 5 anni, 10 anni, 10 punti, 25%)
verificati su fonte primaria. Resta non verificata su fonte primaria la *lettera* dell'art.
19-bis2 come vige nel 2026.

### 1.1 Tre cose che l'analisi riportava diversamente

**a) La sorveglianza dei beni ammortizzabili decorre dall'entrata in funzione, non
dall'acquisto.** L'incarico e l'analisi parlano di «quattro anni successivi
all'acquisizione». Il testo dice: «in rapporto al diverso utilizzo che si verifica nell'anno
della loro **entrata in funzione** ovvero nei quattro anni successivi» (c. 2), e «in ciascuno
dei quattro anni successivi a quello della loro **entrata in funzione**» (c. 3). Per i
fabbricati invece il decennio decorre «da quello di acquisto o di ultimazione» (c. 7), e per
le aree fabbricabili «dalla data di ultimazione dei fabbricati insistenti sulle aree
medesime». Sono tre decorrenze diverse, non una.

Conseguenza sul prodotto: il registro tiene **tre date distinte** (acquisto, entrata in
funzione, ultimazione) e la decorrenza la calcola da sé. Un bene ammortizzabile senza data di
entrata in funzione **non produce rettifiche**: sta nel registro con la sorveglianza «non
iniziata». L'entrata in funzione non si presume dalla data di acquisto, perché presumerla
sposterebbe tutto il quinquennio.

**b) La base del quinto e del decimo è l'imposta sull'acquisto, non l'imposta detratta.** Il
testo: «in ragione di un quinto della differenza tra l'ammontare della **detrazione operata** e
quello corrispondente alla **percentuale di detrazione dell'anno** di competenza» (c. 3). La
differenza fra quei due ammontari è `imposta × (percentuale d'origine − percentuale
dell'anno)`.

**Questo cambia il caso di accettazione scritto nel piano.** Il piano dice: fabbricato con
100.000 € di IVA detratta all'80%, pro-rata che scende al 65% → rettifica di **1.500 €**, cioè
un decimo di 100.000 × 15 punti. Ma 100.000 detratti all'80% vogliono dire 125.000 € di
imposta sull'acquisto, e la norma prende quella: 125.000 × 15% = 18.750, un decimo =
**1.875 €**. Il prodotto calcola 1.875 € e il test lo fissa con la spiegazione accanto. Se il
commercialista conferma la lettura del piano invece della mia, cambia una riga di formula —
ma la lettera della norma dice 1.875.

**c) Il comma «per masse» (mutamento di regime) non è abrogato dalla norma che l'analisi
cita.** L'analisi lo attribuisce al d.l. 200/2025 art. 4 c. 12-octies con effetto dal
1/1/2027. L'abrogazione è invece dell'**art. 9 del D.Lgs. 4 dicembre 2025 n. 186** (GU n. 288
del 12/12/2025), e il milleproroghe 2026 ne ha **differito l'effetto al 1° gennaio 2027**. Le
due affermazioni si compongono: il comma c'è ancora per il 2026 e sparisce dal 2027. Nell'art.
59 non c'è più. **Questo lotto non tratta il mutamento di regime**, quindi la cosa non ci
riguarda oggi, ma la citazione nell'analisi va corretta.

### 1.2 Una divergenza da un centesimo

Il DPR 633/72 scrive la soglia in lire: «beni di costo unitario non superiore ad un milione di
lire» — 1.000.000 / 1.936,27 = 516,4569…, cioè 516,46 €. Il Testo unico la scrive in euro:
«non superiore a euro **516,45**». La soglia è «non superiore a», quindi un bene di costo
esattamente 516,46 € è **escluso** sotto il DPR e **incluso** sotto il Testo unico. Il
prodotto usa 516,46 e tiene l'altro valore come costante dichiarata
(`SOGLIA_COSTO_UNITARIO_TESTO_UNICO`). Non ho appianato la differenza da solo.

### 1.3 Quello che il testo aggiunge, e che l'incarico non chiedeva

- **Sotto i dieci punti la rettifica è facoltativa, non vietata**: «può essere eseguita anche
  se la variazione non è superiore a dieci punti a condizione che il soggetto passivo adotti
  lo stesso criterio per almeno cinque anni consecutivi e ne dia comunicazione con la
  dichiarazione annuale». È un'opzione per bene, nel registro (`opzione_sotto_soglia`).
- **Se acquisto ed entrata in funzione cadono in anni diversi**, la prima rettifica «è
  eseguita, per tutta l'imposta relativa al bene, in base alla percentuale di detrazione
  definitiva di quest'ultimo anno **anche se lo scostamento non è superiore a dieci punti**».
  Non un quinto: tutta l'imposta, e senza soglia. È il caso che sbaglia più facilmente, e ha
  un tipo a sé (`prima_rettifica_entrata_funzione`) e un test.
- **Dieci punti esatti non bastano**: la norma dice «superiore a dieci punti». Un test lo fissa.
- **Cessione nel periodo di sorveglianza** (c. 5): rettifica in unica soluzione per gli anni
  residui, percentuale al 100% se la cessione è imponibile, col tetto dell'imposta sulla
  cessione. Implementata e testata, anche se l'incarico non la chiedeva: senza, un bene venduto
  resterebbe a produrre quinti per anni.

---

## 2. Le domande per il commercialista

1. **Quale percentuale confrontare, e per quali beni** (§3.3 dell'analisi: la domanda aperta
   che tocca direttamente questo lotto). Il pro-rata riguarda gli acquisti a utilizzo
   promiscuo. Oggi il prodotto confronta la percentuale d'origine del bene col **pro-rata
   aziendale dell'anno** letto dalle impostazioni IVA, e lo fa per ogni bene marcato
   «promiscuo». Il valore predefinito è «promiscuo» perché è il prudente, **non perché sia la
   risposta**: un bene specificamente afferente a operazioni imponibili non va rettificato per
   variazione del pro-rata, e si spegne con un interruttore sulla scheda del bene.
   **Domanda**: per Edilizia Scavolo, quali categorie di acquisto sono afferenza specifica e
   quali promiscue? E chi, in azienda, può cambiare quella classificazione?
2. **La base del quinto**: 1.875 € o 1.500 € nel caso del §1.1b? Io leggo la norma come
   1.875 €.
3. **Il pro-rata definitivo dell'anno**: oggi è un campo compilato a mano
   (`fiscalita_impostazioni_iva.pro_rata_percentuale`), non calcolato dalle nostre operazioni.
   Finché resta a mano, la rettifica dipende da un numero che nessuno verifica. È il lotto L12.
4. **Il testo dell'art. 19-bis2 come vige nel 2026** va riletto su Normattiva o in Gazzetta da
   chi vi riesce: io ho verificato in Gazzetta solo l'art. 59 del Testo unico, che si applica
   dal 2027.

---

## 3. Che cosa è stato fatto

| Pezzo | Dove |
|---|---|
| Tabella `iva_beni_sorvegliati`, trigger della decorrenza, RPC di scrittura e di uscita, prospetto e totale dell'anno | `supabase/migrations/20290722110000_iva_beni_sorvegliati_rettifica_detrazione.sql` |
| Calcolo puro: quinto, decimo, soglia, prima rettifica, cessione, anni residui, beni rilevanti | `src/lib/contabilita/rettificaDetrazione.ts` |
| Lettura del registro, prospetto, candidati fra le fatture d'acquisto | `src/hooks/useBeniSorvegliati.ts` |
| Pagina: elenco denso, numeri in vista, scheda del bene, uscita dalla sorveglianza | `src/components/contabilita/BeniSorvegliati.tsx` |
| Linguetta «Beni sorvegliati» in Fatture → Fiscalità | `src/pages/azienda/ContabilitaFiscale.tsx` |
| 25 test sul calcolo, 5 sull'interfaccia | `src/test/logic/rettificaDetrazione.test.ts`, `src/test/ui/beniSorvegliati.test.tsx` |

### 3.1 Come un bene entra nel registro

**Solo per scelta esplicita di chi tiene la contabilità.** Nessun trigger sulle fatture
ricevute, nessuna regola che indovini: un bene messo in sorveglianza per sbaglio produce
rettifiche sbagliate per dieci anni, e nessuno se ne accorge.

Due strade, entrambe con l'ultima parola all'utente:

1. **A mano**, dalla scheda del bene: descrizione, natura, le date, il costo, l'imposta, la
   percentuale applicata allora.
2. **Partendo da una fattura d'acquisto**: il pulsante «Cerca fra le fatture d'acquisto»
   elenca le fatture dell'anno sopra 516,46 € di imponibile non ancora nel registro, e
   precompila la scheda con importo, IVA e percentuale di detraibilità del documento. L'elenco
   è dichiarato come elenco di **candidati**: il filtro guarda importo e classificazione
   automatica, e non sa distinguere l'acquisto di un bene strumentale dal suo noleggio.

Non c'è un campo «bene strumentale» su `fatture_ricevute` da cui dedurre il resto, e non l'ho
aggiunto: dedurlo da `categoria_ai` sarebbe l'indovinello che l'incarico chiedeva di evitare.

### 3.2 Verifica fatta

- **25 test sul calcolo**, verdi: il quinto (−528 € su 17.600 di imposta, 15 punti, cinque
  anni), il decimo (−1.875 € sul caso del piano), la soglia dei dieci punti nei due versi
  (dieci esatti no, dieci e un centesimo sì), l'opzione sotto soglia, il bene che esce di
  sorveglianza, il fabbricato a dieci anni con e senza ultimazione, l'area senza ultimazione,
  la prima rettifica da entrata in funzione, la cessione col tetto e senza.
- **La formula SQL dà gli stessi numeri della formula TypeScript**, provato sul database in
  una transazione annullata: capannone −1.875,00, escavatore −528,00, gru entrata in funzione
  l'anno dopo −2.970,00 (tutta l'imposta, tipo `prima_rettifica_entrata_funzione`), furgone del
  2018 assente perché la sorveglianza è finita nel 2022. Dopo il rollback il database è pulito
  (0 righe, impostazioni intatte).
- **5 test sull'interfaccia**, verdi. Attenzione: i test dei componenti **non girano in un
  worktree** (due copie di React: `node_modules/react` del worktree e quello della radice).
  L'ho provato: `src/test/ui/liquidazioniIVA.test.tsx`, che in CI è verde, fallisce qui allo
  stesso modo. I miei girano allineando gli alias di `react` e `react-dom` e mettendo in
  `deps.inline` React, testing-library e TanStack. In CI, che gira su un checkout normale,
  non serve nulla.
- **Permessi**: la RPC di lettura rifiuta chi non ha `contabilita_puo_leggere` — verificato per
  errore, perché il primo tentativo di prova dal database è stato respinto con 42501. Tabella
  in RLS con `contabilita_puo_leggere`, scritture solo dalle RPC `SECURITY DEFINER` con
  `contabilita_puo_scrivere` e `utente_bloccato()`, `REVOKE ALL … FROM PUBLIC, anon` su tabella
  e funzioni. Niente aperto ad `anon`.
- **Registro delle migrazioni allineato**: `20290722110000` nel registro e nel nome del file.
  Il timestamp `20290722100000` che avevo scelto per primo l'aveva già preso un'altra sessione
  fra l'`apply_migration` e il riallineamento, come previsto: ricontrollato e cambiato.

---

## 4. L'aggancio alla liquidazione: pronto, non cablato

**La rettifica non entra nella liquidazione periodica.** L'art. 59 c. 8 (art. 19-bis2 c. 9) dice
che le rettifiche «sono effettuate nella dichiarazione relativa all'anno in cui si verificano
gli eventi che le determinano». `liquidazione_iva_periodo` non è stata toccata, e non va
toccata.

Il totale dell'anno è pronto in due forme:

- **SQL**: `iva_rettifica_detrazione_totale(p_company, p_anno)` → `numeric`. Negativo = detrazione
  da restituire, cioè imposta in aumento.
- **TypeScript**: `totaleRettificaAnno(beni, anno, percentuale)` in
  `src/lib/contabilita/rettificaDetrazione.ts`.

**Dove va chiamato**, quando qualcuno costruirà la dichiarazione IVA annuale: nel quadro VF
della dichiarazione, al rigo delle rettifiche della detrazione (VF70 nei modelli recenti), che
confluisce nell'IVA detraibile dell'anno. Oggi non generiamo la dichiarazione annuale — il
prodotto si ferma alla liquidazione periodica e alla LIPE — quindi non c'è un punto esistente
in cui innestarlo: **il lotto che costruirà la dichiarazione annuale è il chiamante**. Fino a
quel momento la pagina mostra i numeri da portare al commercialista, che è quanto l'incarico
chiede.

Una cosa da sapere: **la formula esiste due volte**, in SQL e in TypeScript, perché la pagina
calcola nel browser e la dichiarazione avrà bisogno del totale dal database. Le due versioni
sono state confrontate sui numeri (§3.2) e ciascuna rinvia all'altra in commento. Se si cambia
una, va cambiata l'altra; chi unifica, tenga la versione TypeScript come riferimento, perché è
quella coperta dai test.

---

## 5. Quello che non c'è

- **La rettifica per mutamento di regime** (art. 19-bis2 c. 3, «per masse»): fuori perimetro,
  e dal 2027 il comma non esiste più.
- **Il calcolo del pro-rata dalle nostre operazioni**: è il lotto L12. Qui si legge il numero
  che l'azienda ha impostato. Se non è impostato, la pagina elenca i beni e **non calcola**,
  invece di dare zero per buono.
- **La ripartizione per parametri unitari** dei fabbricati acquistati o ristrutturati
  unitariamente (art. 59 c. 7, ultimo periodo: metro quadro, metro cubo). Chi ha un edificio da
  spezzare in unità immobiliari deve inserire le righe già ripartite. Non l'ho inventata: la
  norma chiede che i parametri «rispettino la proporzionalità», e quale parametro usare è una
  scelta tecnica, non un calcolo.
- **I beni acquisiti per fusione, scissione o conferimento** (c. 6): la tabella li accetta
  (la fattura d'acquisto è facoltativa, c'è un campo di riferimento libero), ma le date vanno
  messe a mano con riferimento all'acquisto del dante causa, e nessun controllo lo verifica.
