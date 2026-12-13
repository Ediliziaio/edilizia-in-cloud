# Collaudo locale di tabella, costi e margini

Demo Azienda 2, frontend 8080, database privato di collaudo 8084. Nessuna preview, pubblicazione o push; nessuna modifica al documento originale di 2D. Le risposte AI sono reali tramite il provider già configurato; i lavori e i costi della bozza 077 sono inventati.

## Dieci lavori e due salvataggi reali

La bozza a1000000-0000-4000-a000-000000000077 contiene demolizione bagno, tinteggiatura, massetto, cartongesso, punti elettrici, serramenti, ripristino, copertura, tracce e oneri percentuali. Nella UI sono stati modificati quantità e prezzi di tutte le dieci righe, compresi decimali a tre cifre, quantità zero, prezzo zero, unità ml/cm e %. Modificata anche cad in pz, senza conversioni.

Prima conferma: ricavo netto 5.671,33 €. Salvato nel database locale e verificato dopo ricarica. Inseriti dieci costi con basi unitarie e totali e due zeri espliciti: costo 4.623,80 €, margine 1.047,53 € (18,47%). Obiettivo 30%: costo massimo 3.969,93 €, superamento 653,87 €. Verificata anche la perdita della tinteggiatura: −293,87 €.

Seconda conferma, dopo il salvataggio dei costi: quantità della prima voce 9 e prezzo 50 €. L’analisi mostra in anteprima ricavo di riga 450 €, costo 270 € e margine 180 € (40%): il costo unitario si scala, i costi totali delle altre voci restano fermi. Salvato: ricavo generale 5.761,35 €, costi 4.638,80 €, margine 1.122,55 €. Entrambi gli stati sono stati ricalcolati indipendentemente con Decimal leggendo i dati persistiti.

## Miglioramenti della schermata costi

- Inserisci costo direttamente sulla riga, con scelta esplicita per unità o per intera lavorazione e totale prima del salvataggio. Completa un costo apre questa scelta manuale; le composizioni già presenti aprono le risorse. Un costo aggregato non sovrascrive una composizione dettagliata.
- Percentuale del margine accanto all’importo. Simulazione dell’obiettivo sul ricavo netto con limite di costo complessivo, inclusi i costi comuni. Gli importi mancanti non diventano zero e i margini generali incompleti restano tali.
- Chiedi a Silvio prepara una domanda sulla lavorazione senza invio automatico e senza trasferire i valori dei costi interni nella conversazione. Le domande già scritte vengono conservate. Risposta richiesta breve, pratica, senza quantità o prezzi inventati.
- I costi percentuali vengono inseriti come importo totale: niente moltiplicazione per cento implicita. Il costo percentuale legacy viene normalizzato prima di mostrarlo nel nuovo editor.
- Salvataggi di costi superati, cambio azienda, revisione cambiata e modifiche alle voci non ancora applicate vengono spiegati e impediscono conferme sui dati precedenti.

## Correzioni emerse dalle simulazioni

Le unità composte già presenti in un computo nativo, come ml/cm e %, sono conservate quando si modifica il prezzo e non vengono richieste nuovamente come dati mancanti. Una nuova unità arbitraria rimane da verificare. Cambiando da corpo a misura viene aggiornato anche il criterio di calcolo. Le unità incompatibili con costi già presenti richiedono di verificare i costi e non li reinterpretano automaticamente. I valori economici interni non entrano nel documento commerciale della chat per eseguire questo controllo.

Quando una modifica del computo non è applicabile, l’analisi costi mostra il motivo: non ripresenta silenziosamente i vecchi valori come anteprima della modifica.

Durante l’integrazione è stato accidentalmente sostituito il file obiettivoMargine.ts esistente. È stato ripristinato dal contenuto originale; il nuovo calcolo è in budgetMargineNetto.ts. I test precedenti per obiettivi e tempi passano e il file originale non presenta differenze.

## Importazione e fonti prezzo

Bozza 078: Excel originale di 2D, 63 voci e 40.239,48 € netti. Bozza 079: PDF originale di 2D, stessi 63 elementi e stesso totale. Importazione eseguita nel browser, senza AI, con le segnalazioni e le quattro unità mancanti conservate.

Sono stati provati anche una planimetria sintetica e un computo con dati parziali. Non hanno una tabella completa leggibile dal percorso deterministico e passano al lettore AI. Il profilo QA blocca la creazione del lavoro remoto: queste due estrazioni non vengono riportate come completate né aggirate con scritture esterne. La planimetria non è un elenco di voci già prezzato.

Confronto della copia Excel con listino aziendale e Lombardia 2026, senza applicare prezzi. Il listino aziendale non ha restituito corrispondenze per queste descrizioni. La prova Lombardia ha individuato falsi positivi: deumidificatori citavano un termostato di sbrinamento tra gli accessori. Ora l’oggetto principale esclude tali accessori e il punto termostato completo è distinto dal solo apparecchio. Query specifiche precedono i termini generici. Test di regressione anche sul codice reale LOM261.MM.10.100.0020.d (86,65 €/cad); nessuna di queste proposte è stata applicata.

## Verifiche

64 test di tabella, persistenza, costi, obiettivi e integrazione della chat; 68 del gruppo chat/fonte; 110 del gruppo residui/costi; 100 del gruppo prezzari e corrispondenze. I gruppi hanno casi sovrapposti, non sono da sommare come test unici. TypeScript sul grafo interessato, ESLint e controllo degli spazi nel diff. Non è un collaudo dell’intero gestionale né una certificazione tecnica dei prezzi.

## Verifica finale nel browser

Dopo la correzione, Lombardia 2026 restituisce zero equivalenze selezionabili per queste 63 descrizioni generiche: non viene proposto il deumidificatore come punto termostato. Basilicata restituisce 26 voci con candidati da verificare e 37 da chiarire. Sette precedenti candidati per punti termostato erano apparecchi, non punti completi, e ora richiedono la definizione del perimetro. Il controllo positivo sul punto luce continua a trovare D3.07.001.01 a 53,69 €/cad. Nessun prezzo di questi confronti viene applicato alla copia importata né all’originale.

Provato il nuovo aiuto di Silvio sul massetto con 4,125 mc già dichiarati: risposta breve con distinzione fra fornitura/posa, margine/ricarico e richiesta delle specifiche mancanti, senza modifiche. I numeri dei costi rimangono nel calcolo locale.

L’ultima apertura conferma 10/10 costi completi e i valori persistiti della seconda conferma: ricavo 5.761,35 €, costo 4.638,80 €, margine 1.122,55 €. La simulazione dell’obiettivo è temporanea e non applica prezzi né diventa automaticamente una condizione del preventivo.
