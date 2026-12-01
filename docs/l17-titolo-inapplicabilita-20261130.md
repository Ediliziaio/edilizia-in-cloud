# L17 — Il titolo di inapplicabilità nel registro IVA (30/11/2026)

Incarico L17 di `docs/conformita-iva-normativa-20261130.md` (riga 3 della tabella §1.1).
Ramo `claude/iva-titolo-inapplicabilita-e6543c`, tagliato da `3f69e9dae`. Nessun push.

## 1. Che cosa ho letto su fonte primaria

Normattiva, DPR 633/1972, con **vigenza esplicita al 30/11/2026** (URN `…1972-10-26;633~artNN!vig=2026-11-30`).
Senza `!vig` le pagine mostrano gli articoli già come «abrogati dal D.Lgs. 19 gennaio 2026, n. 10»,
con effetto dal 1/1/2027: il testo di oggi si vede solo chiedendo la data.

| Articolo | In vigore (dichiarato dalla pagina) | Che cosa chiede alla registrazione |
|---|---|---|
| art. 23 | dal 24/10/2018 al 31/12/2026 | annotazione nell'ordine di numerazione entro il 15 del mese successivo; **numero progressivo e data di emissione**; **imponibile e imposta distinti per aliquota**; ditta, denominazione o ragione sociale del cessionario o committente (o del cedente/prestatore nei casi dell'art. 17 c. 2), nome e cognome se persona fisica; per le operazioni dell'art. 21 c. 6 e 6-bis, «in luogo dell'ammontare dell'imposta, il titolo di inapplicabilità di essa» e, eventualmente, la relativa norma (modifica L. 228/2012, dal 1/1/2013) |
| art. 25 | dal 12/08/2026 al 31/12/2026 | annotazione prima della liquidazione in cui si detrae, entro la dichiarazione del secondo anno successivo a quello di ricezione; **data della fattura**; ditta, denominazione o ragione sociale del **cedente o prestatore** (nome e cognome se persona fisica); **imponibile e imposta distinti per aliquota**; **lo stesso titolo di inapplicabilità** per le fatture dell'art. 21 c. 6 e 6-bis. Nessun numero progressivo di ricezione nel testo vigente |
| art. 24 | dal 01/01/2013 al 31/12/2026 | corrispettivi giornalieri per aliquota; le operazioni dell'art. 21 c. 6 e 6-bis «distintamente per ciascuna tipologia» |
| art. 21 c. 6 e 6-bis | dal 21/04/2026 al 31/12/2026 | le annotazioni in fattura: «operazione non soggetta», «operazione non imponibile», «operazione esente», «regime del margine – …», «inversione contabile», con l'eventuale norma comunitaria o nazionale |

**Nessuna divergenza** dall'analisi (che citava Brocardi): i dati richiesti coincidono. Due precisazioni
che l'analisi non aveva:
- il titolo di inapplicabilità è chiesto **anche nel registro acquisti** (art. 25), non solo nelle vendite;
- la **data di registrazione** non è fra i contenuti che la norma elenca: è una scelta nostra, utile, come
  il protocollo.

La pagina Normattiva non numera i commi: «c. 2» e «c. 3» dell'art. 23 sono dedotti dall'ordine dei capoversi.
Il testo integrale non è riportato qui (lettura con limiti di citazione): chi deve citarlo in un documento
lo riapre dall'URN sopra.

## 2. Che cosa ho fatto

- **`iva_codici.norma`** (migrazione `20290722100000_iva_codici_norma`, applicata, registro riallineato):
  testo libero ≤ 160, NULL = nessuna norma. Il set standard sta ora in `iva_codici_standard()`, che
  `iva_codici_precarica` usa e che completa la norma sui codici standard già caricati e non modificati.
  `iva_codice_salva` ha `p_norma`: NULL lascia quella che c'è (un client vecchio non la cancella), stringa
  vuota la toglie. Provato dal vivo su Demo 2 in transazione annullata.

  | Codice | Norma |
  |---|---|
  | ES10 | art. 10 DPR 633/1972 |
  | EL15 | art. 15 DPR 633/1972 |
  | 4RE, 10RE, 22RE | art. 17, c. 6, lett. a) e a-ter), DPR 633/1972 |
  | CE22 | artt. 46 e 47 D.L. 331/1993 |
  | CS22 | art. 17, c. 2, DPR 633/1972 |
  | FCI | **nessuna** (vedi §4) |
  | 4, 10, 22, ND4, ND10, ND22 | nessuna: c'è l'imposta, non serve un titolo |

- **`src/lib/contabilita/titoloInapplicabilita.ts`**: il titolo viene dal **regime** del codice (le parole
  dell'art. 21 c. 6), o dalla natura SDI se la riga non ha codice (è una categoria, non un articolo); la
  **norma** solo dal codice IVA dell'azienda o dall'insieme standard, **mai dalla sola natura**. Un codice
  RE dedotto per un rottame (N6.1) non prende la norma dell'edilizia.
- **Registro stampato** (`registroIva.ts`): nuova colonna «Titolo di inapplicabilità» («Operazione esente —
  art. 10 DPR 633/1972») accanto ad «Aliq./Nat.», che continua a stampare la natura. La colonna compare se
  almeno una riga ne ha uno; con la colonna il foglio esce in orizzontale. In fondo, due righe di controllo:
  «Senza imposta e senza titolo di inapplicabilità: N righe» e «Titolo senza norma di riferimento: N righe —
  completare la norma del codice IVA (FCI, …)». Nell'Excel: colonne «Titolo di inapplicabilità» e «Norma».
- **Pagina** `RegistroIVA.tsx`: passa i codici dell'azienda alla stampa e all'Excel (senza codici, lo standard).
- **Codici IVA** (`CodiciIVA.tsx`, `useIvaCodici.ts`): campo «Norma» nel modulo, mostrata accanto alla
  descrizione nell'elenco.
- **Test** `src/test/logic/titoloInapplicabilita.test.ts` (12): esente → art. 10, escluso → art. 15,
  reverse charge → art. 17 c. 6 (con e senza integrazione), codice senza norma → campo vuoto e segnalato,
  riga senza natura → «Titolo da indicare», rottami N6.1 senza norma edile, aggancio per data, Excel, e
  confronto fra le norme in TS e quelle della migrazione.

## 3. Il confine con L10 (riferimenti datati)

La sessione dei riferimenti datati tiene i riferimenti in un modulo TS (`shared/fiscale/riferimentiNormativiIva.ts`
sul suo ramo, non ancora committato) con versioni DPR / Testo unico per data. Non l'ho duplicato:
- le norme che salvo hanno **lo stesso testo** delle sue versioni DPR («art. 10 DPR 633/1972»,
  «art. 17, c. 6, lett. a) e a-ter), DPR 633/1972»), così la corrispondenza è diretta;
- `titoloInapplicabilita(riga, { normaAllaData })` riceve codice, norma salvata e **data dell'operazione**:
  è il punto in cui L10 si aggancia per stampare «art. 37 D.Lgs. 10/2026» sulle operazioni dal 2027. Oggi
  nessuno lo passa, e si stampa la norma salvata. **Dal 1/1/2027, finché L10 non è agganciato, il registro
  citerà il DPR anche per le operazioni del 2027.**

## 4. Dove la norma non è chiara (non ho deciso io)

1. **Un solo codice RE per due lettere.** Lo standard 4RE/10RE/22RE copre il subappalto (lett. a, N6.3) e il
   completamento di edifici (lett. a-ter, N6.7): stampo tutte e due le lettere. Il dato per riga c'è (la
   natura): L10 ha le due voci separate e potrebbe scegliere la lettera giusta; oppure l'azienda si crea due
   codici. Da decidere col commercialista.
2. **Fuori campo (FCI, N2.2).** «Non soggette – altri casi» non ha un articolo unico (artt. 2, 3, 4, 5, 7-bis…):
   la norma resta vuota e il registro lo segnala. Se lo studio vuole un articolo, va scelto per azienda.
3. **Escluso art. 15.** Le esclusioni dalla base imponibile non sono fra le annotazioni dell'art. 21 c. 6; il
   titolo «Esclusa dalla base imponibile» è nostro, la norma è certa.
4. **CE22 e CS22**: la norma (artt. 46-47 DL 331/1993; art. 17 c. 2) **non l'ho riletta su Normattiva** in
   questa sessione. Hanno l'imposta, quindi il titolo non è dovuto per legge: è un'informazione in più.

## 5. Contenuto legale della registrazione: che cosa c'è e che cosa manca

| Dato richiesto | Norma | Nel registro stampato |
|---|---|---|
| numero progressivo e data di emissione (vendite) | art. 23 | sì: «Numero», «Data doc.» |
| data della fattura (acquisti) | art. 25 | sì: «Data doc.» |
| controparte: ditta/denominazione/ragione sociale, o nome e cognome | artt. 23, 25 | sì, con un'eccezione da verificare (punto 3 sotto) |
| imponibile e imposta distinti per aliquota | artt. 23, 25 | sì: una riga per riepilogo IVA della fattura |
| aliquota | artt. 23, 25 | sì: «Aliq./Nat.» |
| titolo di inapplicabilità al posto dell'imposta | artt. 23, 25 | **sì, da oggi**; le righe senza titolo sono contate in fondo |
| norma di riferimento («eventualmente») | artt. 23, 25 | sì dove il codice ce l'ha; le righe senza sono contate |
| data di registrazione | non richiesta | sì, se assegnata (scelta nostra) |

**Ancora mancante, non aggiunto** (non sta solo nel registro o tocca file di altri):
1. **Il doppio passaggio nel registro vendite.** L'art. 23 prevede in vendite anche il cedente/prestatore «nei
   casi dell'art. 17 c. 2» (autofatture, integrazioni del reverse charge). Il registro stampato mostra queste
   integrazioni solo come «Proiezione RC» negli acquisti, non come registrazioni nel registro vendite. Il
   riepilogo per registri (`iva_riepilogo_registri`, lotto 2) le conta; la stampa riga per riga no.
2. **Natura persa su due fatture emesse.** In `documenti_fiscali.riepilogo_iva` due righe hanno la chiave
   `natura_iva` invece di `natura`, e `fiscalBucket` (`src/lib/fatturazione/fiscalWorkspace.ts`) legge solo
   `natura`: quelle righe escono senza natura e quindi «Titolo da indicare». Il controllo in fondo al foglio
   le fa vedere; la correzione è in `fiscalWorkspace.ts`, che non ho toccato.
3. **Cedente persona fisica negli acquisti.** Il registro acquisti stampa `cedente_ragione_sociale`; non ho
   verificato che l'import XML la riempia con nome e cognome quando il cedente è una persona fisica.
4. **Il riferimento normativo scritto in fattura dal fornitore** (`RiferimentoNormativo` dell'XML) è salvato
   solo su 16 righe ricevute e non viene usato: il titolo viene dal nostro codice, non da quello che la
   fattura dichiara.
5. **Termini** (15 del mese successivo; secondo anno per gli acquisti): non sono contenuto della
   registrazione, stanno in L1/L11 della tabella.

## 6. Prove

- `npx vitest run` su `titoloInapplicabilita`, `registroIvaStampa.rc`, `registroIva`, `fattureTerzaRevisione`,
  `security/ivaCodici`, `contabilita/ivaCodiciDeduzione`: tutti verdi.
- Dal vivo (Demo 2, `demo2@azienda.srl`, transazione annullata): precarica 14 codici con le 7 norme; un
  salvataggio senza `p_norma` lascia la norma; con stringa vuota la toglie. `anon` non esegue né
  `iva_codice_salva` né `iva_codici_precarica`; resta una sola versione di `iva_codice_salva`.
- `typecheck:ci`: 2 errori, **nessuno di L17**. Sono i due TS7011 del lotto 1 (`const invalida = () => void …`
  in `useIvaCodici.ts:57`, `const precarica = () => void …` in `CodiciIVA.tsx:70`), arrivati col cherry-pick;
  la sessione del lotto 1 li corregge sul suo ramo, e qui sono lasciati come sono per non creare un conflitto.
- Il componente `CodiciIVA` non l'ho provato coi test React: nel worktree falliscono tutti (due copie di React).
