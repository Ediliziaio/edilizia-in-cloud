# Costi · Spese e ricevute

## Percorso operativo

Apri Costi → Spese e ricevute, anche dal telefono (`/azienda/costi?tab=ricevute`). La scheda è dedicata alle uscite senza fattura. La panoramica di Costi rimane il quadro complessivo. Una bolla di consegna va in Bolle / DDT e una fattura nel registro dei fornitori.

1. Scegli Nuova spesa, scatta la foto, usa la galleria oppure inserisci i dati a mano. Lo scatto guidato compare sui browser compatibili. Il ritaglio serve alla lettura. Controlla importo, giorno, esercente e categoria.
2. Seleziona Spese generali per l’ufficio o l’azienda, Commessa per un lavoro specifico o Automezzo per una spesa pagata dall’azienda su un veicolo. Le tre scelte sono alternative. Tornare a Spese generali cancella il precedente collegamento.
3. Con carta o contanti aziendali, registra una sola uscita già pagata. Il totale dello scontrino non implica un’aliquota IVA deducibile. Per anticipi personali scegli Ho anticipato io e attendi l’approvazione. La pratica del personale non supporta l’attribuzione diretta a un mezzo.
4. Chi può approvare trova in Da verificare la stessa coda di Personale. L’approvazione genera il costo e, se necessario, la nota spese in Tesoreria. Il rifiuto non genera un costo. Il pagamento del rimborso continua in Tesoreria.
5. Seleziona il mese, filtra le destinazioni, cerca per descrizione, categoria o commessa e apri una riga per gli allegati e il costo. I riquadri mostrano l’intero mese. Un costo già suddiviso fra più commesse compare una volta fra le commesse. Il mese usa la data del documento oppure, se manca, la scadenza.
6. Se la foto aziendale non arriva dopo il salvataggio, riprova dal pannello allegati. Non registrare una seconda uscita. Se un invio è incerto riprova a modulo invariato. L’avviso di possibile doppione confronta data, descrizione e importo esatti fra le righe accessibili. Non impedisce due inserimenti simultanei da dispositivi diversi.

## Piano di verifica

| Fase | Casi | Risultato da verificare |
|---|---|---|
| Acquisizione | Galleria, foto ruotata, ritaglio, lettura lenta o non riuscita | Correzioni manuali conservate e nessun invio automatico |
| Classificazione | Generale, commessa, mezzo, cambio scelta, unico cantiere assegnato | Nessun collegamento residuo o automatico alla commessa |
| Registrazione | Carta, contanti, anticipo, errore server, cambio azienda, foto non caricata | Una sola scrittura economica, recupero allegato separato |
| Ufficio | Richiesta, rifiuto, approvazione concorrente, storico e rimborsi | Nessun costo prima della decisione e nessuna rimozione della foto già approvata |
| Archivio | Totali, filtro, cambio mese, permessi, ratei fra commesse | Uscite non annullate, importi lordi, accesso secondo il ruolo |
| Dispositivi | Chromium e WebKit da 320 a 1160 px | Nessun debordo, campi e pulsanti raggiungibili |
| Prima del rilascio | Collaudo con utenti aziendali e dipendenti demo su ambiente isolato | Validare permessi reali, OCR del server, archiviazione e scritture prima di pubblicare |

I test automatici usano dati simulati. Non contattare persone né bot e non creare movimenti reali per questi test.
