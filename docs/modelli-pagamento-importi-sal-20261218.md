# Modelli di pagamento: importi liberi e tutti i momenti del SAL (18/12/2026)

## Da dove nasce

Un'impresa che lavora a misura ha provato a farsi in Impostazioni → Modelli di pagamento un modello
«a misura» per il computo metrico. Si è fermata: ogni rata era una percentuale, le percentuali
dovevano fare 100, e dei SAL c'era solo «al SAL n°». La richiesta: «il metodo di pagamento non deve
essere in % ma libero, con il rigo dell'importo», e poter scegliere le varie modalità dei SAL.

Il computo (passo Economia) sapeva già dire importi fissi, rate a misura, «al X% dei lavori», «a
completamento di una fase» e il collaudo. Il modello dell'azienda da cui parte no, e importandolo si
perdeva tutto: il difetto era a monte, nel modello.

## Cosa cambia

Ogni rata del modello sceglie **come si calcola**:

| Base | Cosa vuol dire |
| --- | --- |
| % del totale | come prima: una parte del totale IVA inclusa |
| Importo fisso € | una cifra in euro, IVA inclusa («5.000 € alla firma») |
| A misura (dal SAL) | si paga quello che misura il SAL; nella commessa l'importo è una previsione (`importo_da_misurare`) |
| Il resto | solo il saldo: tutto quello che manca al totale |

E **quando** si incassa: ai momenti di prima si aggiungono «al raggiungimento di una percentuale di
lavori» (con la soglia), «a completamento di una fase» (col nome della fase) e «al collaudo». Resta
fuori solo «stato della commessa», che dipende da uno stato scelto sulla singola commessa.

## Le regole del piano

Uguali nel codice (`controllaPiano`, `src/lib/orders/modelliPagamento.ts`) e nel database
(`salva_modello_pagamento`, migrazione `20291218120000`):

- le percentuali non superano mai 100;
- un modello di sole percentuali fa 100, come prima: i modelli esistenti non cambiano;
- con rate a misura o un saldo «il resto», e senza importi fissi, le percentuali lasciano qualcosa;
- «a misura» e «il resto» insieme no (chi prenderebbe il resto?): con rate a misura il saldo ha la
  sua percentuale o il suo importo;
- una rata a misura sta su un momento con un SAL che misura (SAL n°, % di lavori, fase).

Con importi fissi il conto dipende dal totale della commessa: lo dice l'anteprima («gli importi fissi
superano il totale: il saldo resta a zero»).

## Dal modello agli importi

`rateDaModello` (TypeScript) e `rate_da_modello` (SQL, la usa `commessa_avvia`) fanno lo stesso conto:
percentuali al centesimo, importi fissi così come sono; le rate a misura si dividono in parti uguali
quello che resta (le prime prendono il centesimo in più); il saldo «il resto», o l'ultima rata di un
modello di sole percentuali, chiude al totale. Nella nuova commessa, se cambia il totale, le rate a
misura ridividono la loro parte (`ricalcolaRatePercentuali`).

## Dove arriva

- **Commessa** (nuova commessa, «Cambia il piano», `commessa_avvia`): importo, soglia, fase e
  «da misurare» passano a `order_installments`.
- **Computo**: rate a importo (`base: "importo"`), a misura (`avanzamento`), soglia, fase e collaudo
  arrivano interi; «il resto» diventa la percentuale che manca, contando gli importi fissi se il totale
  del cliente si sa.
- **Gli altri otto preventivatori** (`PianoPagamentoCard`) ragionano in percentuali: un importo fisso
  diventa la sua percentuale del totale del preventivo, «a misura» resta a misura, «il resto» è quello
  che manca a 100. La soglia e la fase lì non hanno ancora un campo: resta il momento generico.

## Prova

In produzione, in una transazione annullata, come utente di Demo 2: modello «5.000 € alla firma · SAL 1
a misura · al 50% dei lavori a misura · 10% a completamento delle Strutture · saldo 10% al collaudo»
salvato; su 100.001,01 € le rate fanno 5.000 · 37.500,41 · 37.500,40 · 10.000,10 · 10.000,10;
il formato vecchio si salva ancora; le 126 righe esistenti rispettano i vincoli nuovi.
