# Esperienza completa Silvio e preventivi — collaudo locale

## Percorso

Avvio guidato con descrizione, foto o disegno senza invio automatico; stessa azione di trasferimento nella tabella in main e popup. Menu contestuali senza opzioni che rinviano soltanto all’editor. Header con titolo del lavoro, meno azioni duplicate; ultima versione salvata distinta dalla conversazione locale. Testo e allegati di una nuova richiesta non vengono ignorati per riprendere una sessione esistente.

## Correzioni emerse dalle simulazioni

- False modifiche dopo ripresa dalla memoria: confronto per valori e non ordine delle proprietà; opzionali normalizzati secondo contratto.
- Costi privati della riga nativa conservati anche con vere modifiche a quantità/prezzi, senza accettare costi privati dalla chat.
- Titoli delle righe più leggibili, con dettaglio completo ancora disponibile in modifica e ricerca.
- Ripristina su una voce preesistente deve tornare alla baseline completa e conservare undo; le nuove proposte conservano il reset precedente.
- Titolo della prima generazione in una main vuota da mantenere significativo invece del segnaposto; titoli esistenti personalizzati protetti.

## Coordinamento

ux_native_state: adapter, confronto, conservazione costi e titoli righe. ux_workspace_flow: avvio, composer, trasferimento e ripristino. Coordinatore: main, titoli registro, conferma salvataggio, simulazioni browser e integrazione. ux_total_review: revisione indipendente sola lettura. Modelli ereditati dalla sessione, metriche costo non esposte.

## Evidenze finali

Suite integrata finale: 267/267 test passati, zero fallimenti. TypeScript mirato passato senza errori, lint dei file coinvolti senza errori o avvisi. Sono inclusi regressioni native, memoria, capitoli, costi privati, wrapper/main, foto, reset/undo, titolo first-generation, readonly vision e precedenti controlli Economia.

Browser finale: riapertura di 856739e9-5646-4213-b597-bcc5067289be senza modifiche false; prezzo voce1 da300 a310 segnala una sola variazione; Ripristina torna a300 e a zero modifiche, con applicazione disabilitata. Analisi costi distingue ricavi1190€ dai costi/margini ancora mancanti. Il documento originale rimane revisione2 e imponibile1190€.

Nuova simulazione AI reale con dati inventati: due lavorazioni bagno6m²×25€ e6m²×80€, scelta delle lavorazioni, revisione e salvataggio senza uscire dalla chat. Documento finale 829d0b4d-6b01-4ed5-992c-7e670507b155, titolo «Rinnovo bagno QA UX finale», revisione1 e imponibile630€. Audit indipendente del payload SQL locale:150+480=630€. Header e registro ricevono il titolo riconoscibile e il link alla versione salvata; nessuna CTA Riprendi duplicata mentre la chat è aperta.

Il collaudo ha anche rilevato e corretto il vecchio reset che cancellava prezzi manuali e il titolo generico di un avvio vuoto. Analizza immagini è protetto come turno di sola lettura: non cambia titolo o lavorazioni. Revisione indipendente del codice e dei test completata senza blocchi. Un’interruzione del collegamento CUA è stata risolta reimpostando il solo collegamento; server e SQL locale lasciati attivi. Solo localhost e database QA locale; nessun push o deployment preview. Browser desktop; mobile completo non dichiarato. Build completa non ripetuta per questa iterazione.


Verifica aggiuntiva finale di sola lettura visiva: su una riga manuale esistente il provider di prova tenta di modificare quantità, titolo ed esclusioni. Il documento resta identico e non compaiono né confronto protetto, né approvazione, né esclusione. La lista proposte viene svuotata prima di derivare queste azioni e le esclusioni da componenti sono disabilitate nel turno visivo. Revisione indipendente finale positiva su questo residuo.


## Conferma finale del ciclo salvataggio e ripresa

La prova reale ha individuato anche la differenza tra righe chat e proiezione nativa già salvata. La riconciliazione confronta ora i dati persistenti equivalenti (testo completo, unità normalizzata, quantità, prezzo, capitolo, fonte, provenienza e progressione), conservando veri cambi e costi. La tabella usa gli stati della riconciliazione valida; mantiene il confronto di ripiego quando una proposta è bloccata. Nessun rebase che perda modifiche non salvate.

Test aggiunti con ComputoSilvioAi reale: generazione → selezione esplicita → VoceEditor → lettura memoria → nuova baseline → riapertura, con dati completi e incompleti. Verificati anche variazione reale, provenienza cambiata e proposta non selezionata ancora protetta. Esito finale: **267/267**, TypeScript mirato senza errori, lint dei file coinvolti pulito, revisione indipendente positiva.

Browser sulla versione finale: ripresa della chat «Rinnovo bagno QA UX finale» senza errori né falsi stati Modifica. Variazione prezzo della prima voce 25 → 30: una sola modifica; Ripristina → 25: zero modifiche e salvataggio disabilitato. Uscita alla chat generale e successiva ripresa conservano il documento e la conversazione. Nessuna nuova richiesta AI alla ripresa. Audit SQL dopo queste prove: stesso ID, revisione 1 e imponibile 630,00 €, nessuna scrittura nativa involontaria. Pagina lasciata aperta nella chat principale.
