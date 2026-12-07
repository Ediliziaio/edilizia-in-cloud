# Piano: il registro delle distinte Ri.Ba.

07/12/2026. Nasce da una domanda del titolare: *«se Vulcano vuole vedere le
Ri.Ba. che sono state pagate, con i riferimenti, come fa?»*

## Com'è adesso, verificato nel codice

Quattro posti, e nessuno risponde a quella domanda.

| Dove | Cosa fa | Perché non basta |
|---|---|---|
| **Scadenzario**, linguetta «Pagate» + filtro «Modalità: RiBa» | le righe pagate, con colonne Scadenza · Cliente/fornitore · Descrizione · **Documento · commessa** · Modalità · Importo · Residuo · Stato, ed export CSV/Excel/PDF | dà le **righe**, non le distinte: nessuna pagina dice «il 30/09 la banca ha ritirato 148.321,05 € e dentro c'erano queste 83» |
| **Tesoreria → «RiBa ai fornitori»** | cosa la banca addebiterà e se sul conto c'è | **esclude le pagate di proposito** (`.neq("stato","pagata")`): risponde a «ci sono i soldi?», non a «cosa ho pagato» |
| **Tesoreria → «Distinte da abbinare»** | le distinte che nessuno ha abbinato | **scompare quando non c'è più niente da abbinare**: è una coda di lavoro, non uno storico |
| **Movimento di banca → banco di lavoro** (01/12) | la distinta con i suoi effetti, uno per uno | **un movimento per volta**, e bisogna sapere quale cercare |

E manca un pezzo di **dato**, non solo di pagina: una rata pagata non dice in
quale distinta è uscita. Il legame esiste (`bank_reconciliations.scadenza_id`,
1.068 righe), ma non è una colonna dello scadenzario né un campo del dettaglio.

## Il fatto che decide il piano

`bank_reconciliations` legate a un movimento Ri.Ba.: **25**. Ri.Ba. segnate
pagate in tutto: **139**. Su Impresa Vulcano quattro distinte per 386.663,68 €
non sono ancora abbinate.

Quindi un registro costruito sui **legami** sarebbe vuoto, e sembrerebbe rotto.

**Il registro non è «le Ri.Ba. pagate»: è «le distinte», abbinate o no** — una
riga per addebito della banca, con il suo stato. È anche più onesto: la distinta
esiste perché la banca l'ha ritirata, non perché noi l'abbiamo registrata.

## Dove va

**Tesoreria → nuova linguetta «Distinte»**, accanto a «Transazioni».

Perché lì e non nello Scadenzario: una Ri.Ba. non la paghi tu, la banca la
addebita in blocco — è un fatto bancario. In Tesoreria ci sono già l'estratto
conto, «RiBa ai fornitori» e «Distinte da abbinare», e il banco di lavoro si
apre da un movimento. Lo Scadenzario resta il posto delle **righe**: scadenza
per scadenza, con i suoi filtri.

Le linguette diventano: Panoramica · Conti · Transazioni · **Distinte** ·
Previsioni · Note spese · Impostazioni.

## Cosa si vede

**L'elenco** — una riga per distinta, dalla più recente:

| | |
|---|---|
| data del ritiro | 30/09/2026 |
| addebitato | 148.321,05 € |
| nostre Ri.Ba. | 83 · 148.802,72 € |
| scarto | +481,67 € |
| stato | abbinata · da abbinare · con scarto |
| strumento | Ri.Ba. / RID |

Filtri: periodo, stato, strumento. E il totale del periodo in testa, perché la
domanda vera è spesso «quanto è uscito in Ri.Ba. a settembre».

**Il dettaglio**, aprendo una riga: gli effetti, con **fornitore · numero della
fattura · commessa · importo · scadenza**, più i documenti caricati (l'Excel
dell'ufficio, la contabile della banca) e le correzioni fatte, con chi e quando.
Da qui si stampa e si esporta: è il documento da dare al commercialista, o da
allegare quando un fornitore chiede conto di un pagamento.

**E l'aggancio inverso**: nello Scadenzario una colonna «Distinta» (spenta di
serie, come «Tipo») e, nel dettaglio di una scadenza pagata, la riga «uscita
nella distinta del 30/09/2026» che porta lì.

## I dati: quasi tutto c'è

| Serve | Da dove |
|---|---|
| l'elenco delle distinte con addebito, nostro importo e scarto | `riba_quadratura_distinte(company)` — già scritta, già usata dalla quadratura |
| gli effetti di una distinta | `distinta_proposta(movimento)` |
| i documenti e gli effetti letti | `distinta_documenti`, `distinta_effetti_documento` (01/12) |
| le correzioni e il loro perché | `distinta_correzioni` (01/12) |
| il legame rata ↔ addebito | `bank_reconciliations` (c'è, ma va letto al contrario: da `scadenza_id` al movimento) |

Da scrivere, in SQL:
1. **`distinte_registro(company, dal, al, stato, strumento)`** — l'elenco
   paginato con i totali. Riusa `riba_quadratura_distinte` invece di rifare il
   confronto: una verità sola, o la pagina e la quadratura diranno due numeri
   diversi.
2. **`distinta_dettaglio(movimento)`** — gli effetti con fornitore, fattura,
   commessa, più documenti e correzioni. Oggi `distinta_proposta` serve a
   *scegliere* le rate: qui serve a *leggere* quelle già abbinate, e sono due
   domande diverse.
3. **`scadenza_distinta(scadenza)`** oppure una colonna nella fonte dello
   scadenzario, per l'aggancio inverso. Attenzione al costo: lo scadenzario è
   già una funzione pesante, e una sottoquery per riga su 900 righe si sente —
   meglio un `left join` dentro la fonte che una chiamata per riga.

Tutte chiuse a `PUBLIC` e `anon`, con il `GRANT` esplicito, e dietro il permesso
che protegge già la Tesoreria (`puo_riconciliare_banca` per le azioni,
la lettura con quello delle scadenze).

## Ordine di lavoro

| | Pezzo | Perché in quest'ordine |
|---|---|---|
| 1 | `distinte_registro` + la linguetta con l'elenco | da sola risponde già alla domanda del titolare: «quanto è uscito in Ri.Ba. a settembre, e in quali blocchi» |
| 2 | il dettaglio con gli effetti, stampabile ed esportabile | è il documento da dare a un terzo, ed è il pezzo che il commercialista chiede |
| 3 | la colonna «Distinta» nello scadenzario e il rimando nel dettaglio | chiude il giro nell'altro verso |

Il primo e il secondo sono un lotto solo: un elenco che non si apre serve a
metà. Il terzo è a sé e può aspettare.

## Due trappole da tenere a mente

**La distinta senza nessuna rata va mostrata, non nascosta.** Su Vulcano ce ne
sono: il ritiro del 07/09 da 14.623,73 € (la terza Ri.Ba. di CAME, da noi una
rata sola), il finanziamento Mercedes-Benz da 1.593,87 € che si ripete ogni
mese, e dal 01/12 una distinta nuova da 6.483,08 €. Sono le righe più utili del
registro, perché sono quelle che nessuno sa spiegare: un registro che mostra
solo le distinte abbinate le farebbe sparire di nuovo.

**Non ricalcolare lo scarto in un secondo modo.** La finestra di ritiro (una
Ri.Ba. appartiene alla distinta che la ritira entro sette giorni dalla scadenza)
sta in `riba_quadratura_distinte`. Se la pagina rifà il conto per scadenza
invece che per ritiro, dirà numeri diversi dalla quadratura e dal brief del
mattino — è l'errore che ho fatto io il 01/12, 11.498 € contro 481,67 € sulla
stessa distinta.
