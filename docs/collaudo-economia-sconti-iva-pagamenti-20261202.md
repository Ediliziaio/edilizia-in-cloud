# Collaudo locale Economia: sconti, IVA e pagamenti

2 dicembre 2026, branch `codex/collaudo-preventivi-locale-20261201`, modifiche locali non pubblicate. Nessuna preview, push o modifica remota. Scenari e clienti inventati, nessuna nuova chiamata AI.

**Verdetto: collaudo superato nel perimetro locale di Economia.**

## Copertura delle simulazioni

| Flusso | Ambiente e ruolo | Risultato osservato e calcolo indipendente | Evidenza |
|---|---|---|---|
| Bagno, 10% sconto e IVA22 | Browser localhost, Demo Azienda2 admin | 6890−689=6201; IVA1364.22; totale7565.22; rate2269.57+3026.09+2269.56 | Interazione UI, riepilogo e tabella rate |
| Stesso bagno, IVA10 e due SAL | Browser locale admin | IVA620.10; totale6821.10; acconto/saldo1364.22 ciascuno, 60% a misura | UI distingue importi fissi e SAL da determinare |
| Bagno, sconto500€ e saldo unico | Browser locale admin | Netto6390; IVA10%=639; totale7029; rata unica7029 | UI riepilogo e piano |
| IVA non applicabile | Browser locale admin | Netto6390, IVA0, totale6390 | UI |
| IVA da definire | Browser locale admin | Netto6390 noto, IVA/totale/rate non definitivi | UI |
| Rate90% e110% | Browser locale admin | Errori espliciti e quota mancante10%; normalizzazione torna100% senza cambiare totale7029 | UI |
| Appartamento sconto5%, IVA22 | Browser locale admin | 23340−1167=22173; IVA4878.06; totale27051.06; costi14490; margine7683 | UI commerciale e margini |
| Tre rate33.33/33.33/33.34 | Browser locale admin | 9016.12+9016.12+9018.82=27051.06 | UI |
| Sconto invalido10000 su6890 | Browser locale admin e testUI | Prima mostrava totale7579 con IVA10 nonostante errore; corretto sospendendo importi | Regression UI e retest finale |
| Sicurezza non scontabile, IVA4/0, omaggio100%, SAL, ritenute, centesimi | 25 simulazioni automatiche | Valori attesi espliciti indipendenti; cassa finale coerente con margine | economiaScontiIvaPagamenti.test.ts |

Le bozze96 e97 sono state ripristinate senza sconto dopo le prove. Il bagno mantiene il piano30/40/30 già presente; l’appartamento torna senza rate come all’avvio. La bozza originale23 non è stata modificata.

## Problemi e correzioni

| Gravità | Difetto | Causa | Correzione |
|---|---|---|---|
| Media | Sconto invalido mostrato come importo definitivo | Errore sconto assente dal guard totalecliente e dai riepiloghi | Totale/rate sospesi; errore in alto, testata Da correggere, export già bloccato |
| Media | Rate negative compensate da percentuali oltre100 risultavano valide | Parser percentuali senza limiti | Range0–100 per ogni rata |
| Media | Ritenuta invalida ignorata o calcolata come percentuale normale | Stessa validazione incompleta | Errore esplicito, niente cassa con piano invalido |
| Bassa | Centesimi persi nelle stime SAL | Arrotondamento uguale per ogni SAL | Residuo esatto ripartito in centesimi |
| Bassa | Cassa finale differente dal margine dopo ritenuta | Ritenute calcolate prima dei conguagli o con basi diverse dallo svincolo | Stesse quote nette rettificate per trattenute, incassi e svincolo |
| Media | Rata negativa o importo su rata0% nel conguaglio | Tutto il resto attribuito all’ultima rata anche se nulla o troppo piccola | Ultima rata positiva e ripartizione pesata nei casi che darebbero negativo; include piano misto con residuo SAL minimo |

La revisione indipendente ha individuato e fatto chiudere il caso50/50/0 su100.01€ e il residuo misto su0.02€. Ha anche verificato il mantenimento della ritenuta prevista dei SAL in una mappa interna, senza trasformarla in un importo contrattuale o sottrarla al totale delle sole rate fisse.

## Prestazioni e perimetro

Nessun nuovo caricamento, dipendenza o chiamata remota introdotti. Calcoli in memoria sulle rate. Non è stato svolto un nuovo benchmark prestazionale, poiché l’intervento riguarda correttezza contabile; i tempi del precedente layout restano documentati separatamente. Revisione dei permessi e dei contratti privata/statica, prova browser con solo ruolo admin. Nessun test di fiscalità normativa: aliquote scelte esclusivamente per verificare l’aritmetica.

## Miglioramento proposto all’utente

Rendere visibili al momento dello sconto il risparmio cliente in euro e il margine che rimane; distinguere il totale contratto dagli importi fissi già determinati e dai SAL futuri; mostrare chiaramente quanto resta da distribuire quando le rate non raggiungono100%. Alcune informazioni esistono già: migliorarne la vicinanza alle decisioni senza aggiungere nuovi pannelli.

## Verifica finale

- Prima suite integrata finale:298 casi,296 verdi e2 fallimenti esclusivamente dovuti alla distinzione JavaScript tra−0 e+0 nei nuovi assert della cassa a un centesimo. Normalizzato il solo saldo arrotondato; rieseguiti tutti25 scenari numerici,25/25 verdi. Le altre273 verifiche includono nuovo testUI sconto, nuova regressione testata e suite precedente.
- Report dell’ultima riesecuzione25/25: `work/preventivi-simulazioni-20261202/test-economia-simulazioni-finale.json` (sovrascrive il precedente report integrato dello stesso nome). Esiti intermedi48/48 e292/292 registrati nelle verifiche della sessione; la prima suite da292 riguardava lo stato precedente agli ultimi casi limite.
- ESLint finale6file modificati, exit0 e0warning.
- Retest browser sulla versione riavviata: sconto10000 su6890 sospende i3importi in testata, i3importi del riepilogo, le3rate e disabilitaPDF; sconto500 ripristina6390+1405.80=7795.80 conIVA22. Rate−10% e ritenuta105% espongono errori specifici.
- Audit finale dei dati persistiti: bagno6890/4360/2530 e8405.80 totale; appartamento23340/14490/8850 e28474.80 totale. Costi privati separati. Entrambe senza sconto dopo il ripristino.
- Revisione indipendente finale positiva, inclusa normalizzazione−0. Nessun finding aperto nel perimetro.

- TypeScript finale: exit0, configurazione `work/preventivi-simulazioni-20261202/tsconfig-economia-simulazioni.json`,210file espliciti e dipendenze; nessuna build completa ripetuta.
