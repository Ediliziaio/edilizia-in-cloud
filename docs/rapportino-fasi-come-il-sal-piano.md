# I rapportini e le fasi, con la logica del SAL

Piano di disegno, 9 dicembre 2026. Nasce da quattro schermate: l'app di cantiere che
chiede le fasi lavorate, l'elenco delle lavorazioni in ufficio, e la finestra del verbale
SAL. La domanda è una sola: **perché sul SAL si vede quanto si è fatto, e sul rapportino no?**

---

## 1. Cosa succede oggi, schermata per schermata

**Nell'app di cantiere** (prima schermata) il capo sceglie le fasi con le pastiglie in alto,
e sotto gli compaiono le voci del computo di quella fase — «Estintore a polvere…»,
«Bagno chimico…», «Riunioni di formazione…». Per ognuna due pulsanti: **Lavorata** e
**Finita**. Due pulsanti, e basta. Il contratto dice 26 estintori; lui può dire «ci ho
lavorato», non «oggi ne ho messi 6».

Per la verità il posto per il numero c'è già: toccando «Lavorata» si apre la quantità
(`SottofasiRapportino`, `avanzate[] = {quantita | percentuale}`). Ma è nascosta dietro un
secondo gesto, non ha accanto né il contratto né il residuo, e chi guarda la schermata
pensa che il rapportino sia una spunta.

**In ufficio** (seconda e terza schermata) la commessa elenca le 28 voci della fase, con
la quantità a contratto (26 cad, 360 h, 260 cad…) e lo stato: **Da fare**. Le colonne
«Dal» e «Al» sono trattini. L'avanzamento della fase è 1%. Quel numero non viene dai
rapportini: viene da un'altra parte.

**Nel verbale SAL** (quarta schermata) c'è esattamente quello che manca: una riga per
voce, **Quantità a oggi** (30 su 30 ora, 13 su 13 cad, 0 su 26 cad), **% a oggi**,
**Contrattuale €** e **Eseguito €**, con le fasi a sinistra e il totale che si aggiorna
mentre scrivi. Lì il cantiere si misura. Nel rapportino no.

---

## 2. Il problema vero: due registri che non si parlano

Non è una questione di grafica. Sotto ci sono **due contabilità dell'avanzamento**, nate
in momenti diversi, che non si vedono fra loro.

**Registro A — dentro il rapportino.** `campo_rapportini.fasi_lavorate`: per ogni fase una
percentuale, l'elenco delle sottofasi spuntate come finite, e `sottofasi_avanzate` con la
quantità o la percentuale di oggi. Lo scrive l'app di cantiere. Vive dentro il documento:
ogni rapportino porta il suo pezzetto, e nessuno li somma in un posto solo.

**Registro B — `avanzamento_movimenti`.** Un movimento per lavorazione per documento:
risalvare lo stesso giorno sostituisce, mettere zero cancella, giorni diversi si sommano.
Il conto lo tiene il registro, non la pagina. È quello che alimenta la griglia del
rendiconto giornaliero e la bozza del verbale SAL.

In produzione, oggi: **2.272 movimenti con origine `apertura`** (il computo che apre il
cantiere) e **3 con origine `rendiconto`**. Dai rapportini, **zero**.

E qui sta la cosa che cambia tutto il piano: la colonna `origine` di
`avanzamento_movimenti` prevede già i valori **`rapportino`** e **`campo`**. Il database è
già pronto. La griglia è già scritta (`AvanzamentoDelGiorno`, `src/components/orders/`),
è la stessa del verbale SAL (`SalDraftPhases`), con lo stesso foglio di stile
(`fasi-griglia.css`), e accetta già `origine="rapportino"`. **Non è stata collegata al
rapportino, e basta.** Oggi la usa solo `RendicontoGiornalieroEditor`.

Quindi non si tratta di inventare un impianto: si tratta di attaccare il rapportino a
quello che esiste, e di far sparire il doppione.

---

## 3. Il modello da copiare, in tre regole

Il SAL funziona perché rispetta tre regole. Sono le stesse che devono valere sul
rapportino.

1. **Ogni riga dice il contratto e il fatto, uno accanto all'altro.** «0 su 26 cad» non è
   la stessa cosa di «Da fare»: il primo è un numero da cui esce un residuo, il secondo è
   un'opinione.
2. **Si scrive una cosa sola, il resto è un conto.** Nel verbale si scrive il cumulato;
   nel giorno si scrive **oggi**, e «a oggi», «%» e «residuo» vengono da sé. Mai due campi
   che possono contraddirsi.
3. **I soldi sono un contorno, e si vedono solo a chi spetta.** Contrattuale ed Eseguito
   arrivano dalle viste protette; a chi non ha «Venduto e importi» restano due trattini, e
   la griglia funziona lo stesso.

A queste ne aggiungo una quarta, che il cantiere impone e l'ufficio no:

4. **In cantiere si lavora con un dito, al sole, con i guanti.** La tabella a quattro
   colonne dell'ufficio sul telefono non si usa. Stessa sostanza, forma diversa.

---

## 4. Il disegno proposto

Una sola verità — il registro dei movimenti — e tre modi di vederla.

### 4.1 In cantiere: la voce diventa una riga che si misura

La pastiglia della fase resta. Cambia la riga della voce: da due pulsanti a **una riga che
dichiara**.

```
Estintore a polvere, omologato secondo le normative vigenti…
a contratto 26 cad · già fatti 0 · restano 26
┌──────────┐
│   oggi   │  cad        [ Finita ]
└──────────┘
```

- Il campo «oggi» è il solo che si scrive, grande, con la tastiera numerica.
- Sotto, in grigio, le tre cifre che servono a non sbagliare: contratto, già fatto,
  residuo. Oggi non ci sono, e senza residuo nessuno sa se sta sforando.
- **Finita** resta, e vale come scorciatoia: significa «porta il residuo a zero». Chi
  tocca Finita non deve scrivere il numero — il numero lo mette il sistema.
- **«Lavorata» sparisce come pulsante.** Un numero scritto *è* aver lavorato. Il pulsante
  serviva solo perché non c'era dove scrivere. (L'inizio reale della lavorazione, che oggi
  «Lavorata» registra, lo dà la prima quantità scritta: stessa informazione, un gesto in
  meno.)
- Le fasi **senza** voci di computo restano a percentuale, come oggi, e lo dicono.

### 4.2 In ufficio, sul rapportino: la griglia del SAL, tale e quale

Nella scheda del rapportino — dove oggi c'è solo «Avanzamento 0%» — si innesta
`AvanzamentoDelGiorno` con `origine="rapportino"` e `documentoId` uguale all'id del
rapportino. Stesse colonne del verbale, stesso foglio di stile, stesso comportamento sui
soldi. Chi approva vede cosa ha dichiarato il cantiere, in che fase, su quali voci, e lo
può correggere prima di approvare.

Da decidere, ed è la scelta che pesa di più: **il movimento si scrive all'invio o
all'approvazione?** La proposta è **all'approvazione**, come già fa il costo della
manodopera: finché il rapportino è da approvare, quello che ha scritto il cantiere è una
dichiarazione, non un avanzamento. Altrimenti un rapportino rifiutato avrebbe già mosso
il cantiere.

### 4.3 Nell'elenco delle lavorazioni: lo stato smette di essere un'opinione

Nella terza schermata, al posto di «Da fare», la colonna Stato diventa quello che già è
nel SAL: **«0 su 26 cad»**, con la barretta della percentuale. «Da fare» resta solo dove
non c'è una quantità. E le colonne «Dal» e «Al», oggi vuote, si riempiono da sé: la prima
data è il primo rapportino che ha dichiarato qualcosa su quella voce, l'ultima è quello
che l'ha chiusa.

---

## 5. I lotti, in ordine di quanto rendono

### Lotto 1 — La griglia del SAL dentro il rapportino d'ufficio
**Cosa cambia:** chi approva vede le voci, le quantità e i residui, e può correggere.
**Cosa c'è già:** tutto. `AvanzamentoDelGiorno` accetta `origine="rapportino"`, il
database ha già il valore nell'enum, la griglia e il CSS sono scritti.
**Cosa manca:** innestarla in `LaborApprovalDialog` / `DettagliRapportino`, e decidere il
momento della scrittura (§4.2).
**Grandezza:** piccolo. È il lotto che rende di più per quello che costa.
**Rischio:** il rapportino deve essere già salvato (la griglia si appoggia al suo id) — sul
rapportino esiste sempre, quindi il problema del rendiconto nuovo qui non c'è.

### Lotto 2 — Il campo «oggi» in cantiere, al posto di «Lavorata»
**Cosa cambia:** il capo dichiara quanto, non se.
**Cosa c'è già:** `SottofasiRapportino` sa già tenere `{quantita}` per sottofase e
`quantitaDi` porta già quantità e unità.
**Cosa manca:** tirare fuori il campo dal secondo gesto, mostrare contratto/fatto/residuo,
togliere «Lavorata», riscrivere «Finita» come «porta a zero il residuo».
**Grandezza:** medio, tutto di interfaccia.
**Rischio:** è la schermata che gli operai usano ogni giorno. Va tenuta la vecchia strada
per le fasi senza voci, e il cambiamento va spiegato con una riga nell'app.

### Lotto 3 — Un registro solo
**Cosa cambia:** `fasi_lavorate` smette di essere una seconda contabilità e diventa la
fotografia di quel giorno; i numeri della commessa vengono tutti dai movimenti.
**Cosa manca:** alla conferma del rapportino, scrivere i movimenti da `sottofasi_avanzate`
e `sottofasi_fatte`; e una bonifica che porti nel registro quello che i rapportini già
approvati hanno dichiarato, azienda per azienda, a lotti.
**Grandezza:** grande. È quello che toglie il doppione.
**Rischio:** il più alto di tutti. Va fatto con `lock_timeout` e `statement_timeout`, una
azienda alla volta, e con un confronto prima/dopo che dimostri che nessuna percentuale si
muove per caso.

### Lotto 4 — Lo stato che dice il numero
**Cosa cambia:** «Da fare» diventa «0 su 26 cad» nell'elenco delle lavorazioni, e le date
«Dal/Al» si riempiono dai rapportini.
**Grandezza:** piccolo, ma ha senso **dopo** il lotto 3: prima, il numero sarebbe vero
solo per chi passa dal rendiconto.

---

## 6. Cosa non deve succedere

**Impresa Vulcano** usa i rapportini e i rendiconti tutti i giorni. Nessuno dei lotti deve
cambiarle il modo di lavorare senza che se ne accorga:

- il capo che oggi tocca «Finita» deve poter continuare a toccare «Finita» e basta;
- una fase senza voci di computo deve continuare a misurarsi a percentuale;
- un rapportino di sole ore non deve pretendere nessun numero;
- i rendiconti già chiusi non si devono muovere di un centesimo.

Il lotto 3 è l'unico che tocca i dati, ed è l'unico che va fatto con la rete sotto.

---

## 7. Come si prova che funziona

- **Lotto 1 e 2:** sul server locale, con un rapportino vero di Demo Azienda 2 su una
  commessa con il computo, prima e dopo; e con le prove che montano la pagina vera
  dell'operaio (`campoRapportinoModulo.test.tsx` è già lì e copre il contorno).
- **Lotto 3:** in transazione annullata sul database di produzione, impersonando un utente
  vero: si approva un rapportino, si contano i movimenti, si confrontano le percentuali
  delle fasi prima e dopo, e si annulla. Su Vulcano **solo letture**.
- **Lotto 4:** un confronto fra quello che dice l'elenco e quello che dice il verbale SAL
  sulla stessa commessa: devono dire lo stesso numero.

---

## Da dove partire

Il **lotto 1**: è mezza giornata, non tocca nessun dato, e mette davanti a chi approva
esattamente la schermata del SAL. Da lì si capisce subito se la strada è quella giusta
prima di mettere mano all'app di cantiere.
