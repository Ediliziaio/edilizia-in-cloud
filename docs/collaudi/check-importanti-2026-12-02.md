# Controlli aggiuntivi dopo il recupero

Lavoro recuperato e conservato. Il codice locale contiene il main `c555bbd947d9fe186b3e1b90f15310aa07eb663c`; nessun push o modifica del database di produzione.

| Controllo | Esito |
| --- | --- |
| Integrità del backup precedente | Gli undici file di controllo e gli archivi corrispondono ai rispettivi SHA256. |
| Allineamento Git | Nuovo main integrato senza conflitti; nessun commit remoto mancante rispetto al main verificato. |
| Numeri delle migrazioni | Due collisioni potenziali evitate. Quattordici bozze rinumerate dopo main, SQL identico, riferimenti dei test aggiornati; nessuna versione duplicata. |
| Test mirati | 748 superati e uno non eseguito, su 67 file. |
| Tipi | 146 file controllati senza errori. |
| Quote, incassi e storni | Prove PostgreSQL con le nuove funzioni di main superate: pipeline ammessa, pipeline negata, note riservate, amministratore e percorso senza regole commerciali. |
| Portale cliente | Confronto con orders RLS e prove di piano misto superati: nessun importo di una rata riservata, piano indicato da verificare. |
| Produzione | Le nuove correzioni restano locali. Non eseguito un collaudo completo del gestionale online. |

Non è ancora corretto dichiarare concluso il rilascio: restano la riconciliazione verificata delle copie dello stesso documento, la copertura dei percorsi contabili storici, l’applicazione completa delle migrazioni e i privilegi necessari sulla policy Storage. I blocchi delle bozze incassi e collisioni restano attivi. Un passaggio riuscito nei test locali non li rimuove.

## Aggiornamento serale verificato

Il [collaudo approfondito](collaudo-approfondito-2026-12-02.md) documenta il successivo allineamento a main39f588aaf, i difetti corretti, i test di integrazione e le prove PostgreSQL/browser. La fotografia9340ac6cf ha superato il controllo completo dei tipi con zero errori e la build di produzione. Le nuove bozze conservano i blocchi di rilascio indicati nel rapporto.
