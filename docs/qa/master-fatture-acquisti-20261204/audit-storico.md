# Audit storico aggregato — 4 dicembre 2026

Eseguito in produzione esclusivamente con transazioni READ ONLY e statement_timeout di 3 secondi. Nessun aggiornamento aziendale. I numeri sono osservazioni al momento del controllo, non un elenco di errori certificati.

| Controllo importate attive | Conteggio |
|---|---:|
| Fatture ordinarie | 5.354 |
| Stato storico paid con residuo rispetto al totale netto delle note | 298 |
| Di queste, senza movimenti invoice_payments locali | 298 |
| paid_amount maggiore del lordo | 48 |
| Somma dei movimenti diversa da paid_amount | 7 |
| Di questi, con note di credito collegate | 3 |
| Data ultima registrazione diversa da payment_date | 5 |
| Registrazioni future | 0 |
| Registrazioni antecedenti emissione | 0 |

La vista unificata conferma i 298 casi storici importati. Non sono stati trasformati in nuovi crediti da incassare e non è stata generata alcuna prima nota: lo stato può provenire da una fonte esterna senza dettaglio locale. Il candidato visualizza la necessità di verifica. Anche i 48 superamenti e le 7 divergenze richiedono provenienza e confronto analitico prima di qualunque rettifica: non sono stati eliminati o compensati automaticamente.

Nelle righe native della vista unificata: nessun importo pagato negativo, nessuna fattura pagata con residuo, nessuno scaduto incoerente con data/residuo. Nei documenti importati nessun pagato negativo o scaduto incoerente; resta l'anomalia storica sopra descritta.

Le proiezioni di stato SDI non sono prove di pagamento. Le query di controllo sono conservate separatamente; ogni eventuale futura bonifica deve avere prova di origine, perimetro di azienda, anteprima e transazione reversibile. Questo rilascio non esegue bonifiche automatiche dei dati storici.
