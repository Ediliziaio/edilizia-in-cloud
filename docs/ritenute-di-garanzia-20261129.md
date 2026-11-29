# La ritenuta di garanzia, com'è adesso (29/11/2026)

Censimento di tutto quello che nel gestionale tocca la ritenuta di garanzia — quella che il
committente trattiene sui SAL e che si restituisce a fine lavori — più quello che ho visto
provando i tre modi di lavorare (`simulazioni-rendiconto-sal-20261129.md`).

**Prima una precisazione di parole.** Nel gestionale «ritenuta» vuol dire tre cose diverse: la
**ritenuta di garanzia** (questa), la **ritenuta d'acconto** fiscale del 20% sulle fatture dei
professionisti, e la **ritenuta dell'11%** dei bonifici parlanti. Non si confondono mai nei conti,
ma conviene saperlo quando si cerca una parola nelle schermate.

## Dove si imposta, oggi

| Dove | Campo | Chi lo riempie |
|---|---|---|
| Preventivo / computo | «Ritenuta %», «su quali pagamenti», «si svincola al collaudo / dopo N mesi» | chi fa il preventivo |
| Commessa | `orders.ritenuta_garanzia` | **nessuno a mano**: arriva dal preventivo con un trigger |
| Contratto col committente | «Ritenuta a garanzia %» (default 0) | la pagina del contratto |
| Commessa generale / appalto pubblico | «Ritenuta %» (default **0,5%**, come negli appalti pubblici) | il contratto, o l'AI dal capitolato |
| Contratto di subappalto | «Ritenuta di garanzia %» (default 5%) + «durata garanzia mesi» | la scheda del subappaltatore |
| Impostazioni azienda | `companies.sal_ritenute_garanzia_pct` | **colonna morta**: nessuna schermata la scrive e nessun calcolo la legge |

## Quello che funziona da capo a fondo

1. **Ai subappaltatori.** È il pezzo più solido: la % sta sul contratto, il SAL la calcola, e nella
   stessa transazione nasce la riga nel **registro delle ritenute** con la data di svincolo
   prevista (fine lavori + mesi di garanzia). Lo svincolo si documenta con un riferimento scritto,
   il verbale SAL del subappaltatore stampa il quadro delle garanzie e segnala se il registro e il
   SAL non coincidono.
2. **Al committente, sui SAL della commessa.** Preventivo → commessa → certificato di pagamento
   (cumulativo, «a tutto oggi») → verbale e certificato in PDF → riga nel registro → «Fattura lo
   svincolo» nel dialogo della fattura. Dal 29/11 il certificato prende la % anche dal contratto
   col committente, e la trattenuta segue la percentuale invece di restare a zero.
3. **Sulla commessa generale (appalti pubblici).** Contratto con lo 0,5% di default — l'AI lo legge
   dal capitolato e avvisa se è diverso —, calcolo sul SAL, registro, PDF, rendiconto ed Excel.
4. **In previsionale.** Ogni ritenuta trattenuta diventa una riga di cassa alla data di svincolo:
   entrata se la trattengono a te, uscita se la devi al subappaltatore. Con la fideiussione al
   posto della trattenuta non compare nulla, giustamente.
5. **In fattura.** La trattenuta è una riga in negativo con il riferimento di legge, non una
   ritenuta d'acconto; e se il certificato SAL l'ha già tolta, la clausola non la toglie una
   seconda volta.

## I buchi, in ordine di quanto costano

1. **Il rendiconto al committente non ricorda la sua ritenuta.** Nel lavoro a chiamata il
   rendiconto del periodo ha trattenuto 166,10 € (5% di 3.322): l'importo è giusto nel documento,
   ma **non entra nel registro**. Nessun promemoria, niente in previsionale, nessuno svincolo. È il
   buco più grosso per chi lavora a chiamata, perché lì i rendiconti sono il documento principale.
2. **Lo svincolo non muove soldi.** Documentarlo cambia lo stato nel registro e basta: non nasce un
   incasso atteso, non nasce un debito verso il subappaltatore, non compare niente in tesoreria né
   nello scadenzario. La riga sparisce dal previsionale senza che nessuno abbia incassato.
3. **«Al collaudo» non esiste come fatto.** Se lo svincolo è legato al collaudo, la data prevista
   resta vuota: quelle ritenute non entrano nel previsionale e non compaiono nei filtri «scadenza
   raggiunta». Non c'è un collaudo, uno stato finale o un certificato di regolare esecuzione che le
   faccia scattare.
4. **Nessun avviso alla maturazione.** Gli avvisi automatici coprono le cauzioni e le fideiussioni,
   non le ritenute: la data di svincolo passa in silenzio, e la si vede solo aprendo il registro.
5. **Niente pagamento della quota svincolata al subappaltatore.** Lo svincolo passivo si documenta,
   ma per pagarlo bisogna fare un movimento a mano, scollegato.
6. **La trattenuta di una fattura ricevuta non entra nel registro.** Si legge dall'XML (le righe
   negative che parlano di garanzia) e abbassa il netto a pagare, ma resta lì: non diventa una
   ritenuta da svincolare, e non si può scrivere a mano se la fattura non la espone.
7. **Una scorciatoia che aggira il controllo.** Un punto del codice svincola con una scrittura
   diretta, senza il riferimento documentale obbligatorio né il controllo di versione che il
   percorso corretto impone. Da chiudere.
8. **La ritenuta attiva nata da una clausola di fattura** (non dal certificato SAL) non crea nessuna
   riga nel registro.

## Cosa farei, nell'ordine

1. La ritenuta del **rendiconto al committente** entra nel registro come quella dei SAL: stessa
   riga, stessa data di svincolo, stesso promemoria (buco 1).
2. Un **avviso alla maturazione** e una voce nello scadenzario: «ritenuta di X € da farsi
   restituire», con il committente e la commessa (buchi 2 e 4).
3. Lo **svincolo che propone il movimento**: incasso atteso da noi, pagamento dovuto al
   subappaltatore (buchi 2 e 5).
4. La **fine lavori** come evento che fissa la data di svincolo quando il contratto dice «al
   collaudo» (buco 3).
5. Chiudere la **scorciatoia** e far nascere la riga anche dalla clausola di fattura (buchi 7 e 8).
