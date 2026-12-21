# Fatture estere — piano di completamento

## Obiettivo e perimetro

L’operatore carica i documenti una sola volta, controlla le eccezioni, prepara le bozze e ritrova originale, allegati, debito e cantieri in un unico fascicolo. Sviluppo e prove solo nella demo isolata. Nessun accesso ai dati operativi dei clienti, invio SdI, servizio OCR esterno, sincronizzazione bancaria reale o pubblicazione. Usare dati sintetici per tutte le scritture di prova e la copia autorizzata del lotto per le letture locali. Tenere file, identificativi ed esportazioni fuori da Git.

## Punto di partenza

Il [rapporto di collaudo](COLLAUDO-APP.md) documenta due operatori, 542 test nella suite mirata e 19 coppie PDF/XML per 44.423,37 €. Le assegnazioni di prova dei tipi TD erano simulate. I 249 file hanno 246 impronte distinte. I 211 file fuori dalle coppie comprendono i 68 PDF già riscontrati tecnicamente. Il confronto delle impronte con la coda conferma la sovrapposizione. Per i due PDF provati separatamente ripetere il controllo nello stesso rapporto. Nessuna approvazione fiscale dedotta dai test.

## Ordine di lavoro

### 1. Integrità contabile, permessi e recupero dopo errori

- [ ] Inventariare gli ingressi da Fatture ricevute, Documenti, editor manuale e ritorno simulato. Confrontare lo schema pilota con le migrazioni reali e preparare modifiche additive reversibili. Segnalare collisioni storiche senza modificare lo storico.
- [ ] Controllare duplicati per azienda, fornitore, tipo, numero e data, mantenendo gli zeri iniziali. Usare l’impronta per le copie identiche. Far verificare le corrispondenze ambigue. Consentire le rettifiche legittime.
- [ ] Riprodurre doppio clic, creazione manuale e automatica concorrenti, perdita della risposta dopo il salvataggio, modifica tra anteprima e conferma e bozza annullata. Dopo un errore rileggere il registro prima di proporre il nuovo tentativo.
- [ ] Verificare su interfaccia, database e allegati amministratore, dipendente abilitato, sola lettura, commercialista delegato, piano solo import, provider esterno e seconda azienda con stesso fornitore.
- [ ] Misurare separatamente avvio a freddo, schema pronto, attesa delle query, OCR e aggiornamento Realtime. Ripetere tre volte con due sessioni. Simulare 503, query interrotta, riconnessione e risposta persa. Controllare che la sincronizzazione conservi le modifiche locali e segnali conflitti.

**Per passare oltre** occorrono zero accessi indebiti, zero doppie registrazioni e recupero verificato dopo le interruzioni. Documentare tempi mediani e 95° percentile, distinguendo gli errori simulati da quelli inattesi.

### 2. Chiudere la coda dei 211 file

Usare il registro locale Piano-riesame-211.csv. Conservare una riga per file anche quando più file rappresentano la stessa fattura. Per i PDF multipli associare più pratiche alla stessa fonte.

| Ordine | File | Azione e prova richiesta |
|---|---:|---|
| Possibili duplicati | 38 | Confrontare copie, scansioni, ricevute e bozze. Indicare il documento riutilizzato o il motivo della distinzione. |
| Da separare | 27 | Controllare intervalli di pagine, eventuali allegati e ricomposizione. Conservare il file originale. |
| PDF da controllare | 70 | Riutilizzare i 68 riscontri. Ricontrollare gli altri due. Confermare intestazione, natura, data e pagamento. |
| Acconti e cambi | 51 | Ricostruire catene di anticipi, saldi e rettifiche. Confrontare valuta originale, cambio, data, fonte e arrotondamento. |
| Altre verifiche | 25 | Distinguere proforme, documenti esterni, pagamenti non riusciti e dati insufficienti. Richiedere solo le informazioni mancanti. |

**Per passare oltre** ciascun file deve avere un esito motivato fra importato, riutilizzato, escluso o sospeso. Ogni sospeso deve indicare cosa manca e chi può deciderlo. Riconciliare i 38 file delle coppie con i 211 della coda. Contare file, fatture e bozze separatamente.

### 3. Regole fiscali e generazione XML

- [ ] Versionare la matrice di decisione con fonti ufficiali aggiornate, data di verifica e approvazione del referente fiscale. Per ciascun caso esplicitare dati richiesti, proposta, motivazione, eccezione e percorso manuale.
- [ ] Provare servizi UE ed extra UE, beni spediti o già in Italia, posa, dogana, IVA estera, operazioni non territoriali, fine mese e anno, date ignote, più aliquote, valute e rettifiche. Mantenere invariato TD16. Evitare proposte automatiche basate sul solo Paese.
- [ ] Riaprire ogni bozza supportata e generare il relativo XML con il generatore condiviso. Validare schema, destinatario, riferimenti, date, progressivi, imponibile, imposta e arrotondamenti. Confrontare con esiti attesi indipendenti. Bloccare i casi ambigui.

**Per passare oltre** ogni bozza supportata deve superare i controlli tecnici e avere una classificazione motivata. La validazione XSD da sola non certifica il trattamento fiscale.

### 4. Pagamenti, cantieri e simulatore SdI

- [ ] Ripetere nei due browser le prove SQL su anticipi multipli, rate, rettifiche parziali e totali, storno dopo pagamento e credito residuo. Verificare il caso 1.000 meno 150 meno 300 uguale 550 e il saldo finale a zero.
- [ ] Verificare costi, scadenzario, prima nota, registri IVA, margini e riparti 60/40 prima e dopo riapertura. Simulare riconciliazioni in valuta e un pagamento su più fatture. Controllare che l’integrazione non raddoppi debito o costo.
- [ ] Collegare esclusivamente un simulatore locale al percorso di trasmissione. Riprodurre attesa, scarto, correzione, consegna, mancata consegna, eventi tardivi o duplicati e ritorno XML. Controllare che lo stato finanziario rimanga indipendente dalla consegna.

**Per passare oltre** importi coerenti al centesimo, nessun invio esterno e un solo effetto contabile per evento.

### 5. Interfaccia e chiusura del collaudo

- [ ] Unificare i due ingressi. Mostrare prima gli elementi da correggere, poi le bozze pronte e le ricevute già collegate. Ricerca e filtri, anteprima affiancata, riepilogo prima della conferma e ripresa del lotto da un altro operatore autorizzato.
- [ ] Registrare decisioni, autore e modifiche. Aggiungere suggerimenti per fornitore con conferma esplicita, promemoria locali ed esportazione per il commercialista. Verificare tastiera, schermi piccoli, traduzioni e allegati dopo nuovo accesso.
- [ ] Ripetere il lotto da zero e poi sul registro popolato in Chromium e WebKit. Aggiungere un lotto sintetico con file corrotto, OCR indisponibile e crediti esauriti. Misurare tempo attivo e totale, richieste AI, costi simulati, correzioni per TD, scarti e sospesi.
- [ ] Consegnare rapporto atteso/osservato, schermate anonime, XML sintetici, elenco modifiche, migrazioni, prova di ripristino, lint, TypeScript, build e test. Ogni anomalia critica blocca il percorso interessato. Tenere il pilota disattivato fuori dalla demo.

## Decisione finale

Preparare una valutazione separata per ogni percorso. Un caso pronto può essere proposto per un pilota successivo. I percorsi dubbi rimangono manuali. Pubblicazione e invio reale restano fuori da questo piano.
