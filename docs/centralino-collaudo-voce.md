# Collaudo di call center, centralino e agenti vocali

## Ordine di rilascio

1. Eseguire la migrazione 20300208153000_centralino_affidabilita. Il controllo della versione interrompe la migrazione se la coda commerciale ha una struttura inattesa. Verificare che siano aggiornate sia la versione con RLS sia quella ordinaria.
2. Distribuire le funzioni che dipendono dai moduli condivisi modificati, comprese telnyx-webhook, initiate-outbound-call, agent-tools, elevenlabs-proxy, fish-agent-tools e fish-agent-proxy. Pubblicare l’interfaccia dopo il database.
3. Risincronizzare in ambiente di prova gli strumenti vocali di Fish ed ElevenLabs per includere nome e indirizzo. I vecchi strumenti senza parametri non ottengono dati sulle pratiche. Verificare anche la configurazione delle variabili del chiamante. Il confronto con la scheda è un controllo di corrispondenza, non una prova forte di identità.
4. Su una linea pilota controllare ingresso, uscita, occupato, trasferimento, caduta della rete e ritorno alla riserva. Solo dopo l’esito verificato registrare il collaudo di ciascun canale. Il test locale del microfono controlla il segnale e non chiama il gestore.

## Criteri di accettazione

- Due operatori provano a prendere lo stesso contatto. Solo il primo apre il compositore. Dopo il salvataggio o il rilascio il contatto torna gestibile se ancora idoneo. La prenotazione scade dopo 15 minuti. Una chiamata da un’app esterna alla coda non acquisisce la prenotazione.
- Controllare numeri errati, opposizioni, richiamo futuro e appuntamento già fissato. I tentativi senza risposta rispettano la pausa di quattro ore e il limite di cinque. La durata inserita manualmente è dichiarata dall’operatore.
- Ripetere gli eventi Telnyx con lo stesso identificativo e invertire l’ordine di risposta e chiusura. Una tratta produce una sola riga. Per il trasferimento SIP manuale la risposta alla prima tratta non basta a confermare il collegamento. Verificare sul pilota che call.bridged arrivi sulla tratta di origine. Un errore del comando deve comparire nella supervisione.
- La pagina In diretta ordina i passaggi in attesa di Fish per anzianità. La posizione annunciata al telefono dipende dalla coda Asterisk. Verificare sul PBX pilota la consultazione privata, il rifiuto, la mancata risposta, il tempo di pausa e la destinazione interna di riserva con browser chiuso. L’esportazione non installa né attiva il PBX.
- Per ogni flusso Fish eseguire le simulazioni pertinenti con strumenti dimostrativi. Il punteggio richiede tutti e sei i criteri. Un errore di consenso, una conferma senza azione o un test fallito impedisce il superamento. I test precedenti senza i criteri non hanno voto. Una prova testuale non misura audio, latenza o interruzioni.
- Il registro unificato mostra gli eventi ammessi dalle policy di ogni sorgente. Controllare con due aziende, un operatore limitato e un Superadmin. I costi derivano dagli addebiti registrati e la stima di autonomia presuppone consumo costante. Il costo per appuntamento usa il conteggio storico disponibile e non attribuisce causalità.

## Prima di assegnare 9,5/10

Richiedere almeno 95/100 sulle prove applicabili, nessuna divulgazione a chiamanti non verificati, nessuna doppia prenotazione o falsa conferma, prove reali riuscite sui canali configurati e confronto fra minuti, addebiti e fattura del provider. Conservare separatamente il risultato delle simulazioni e il risultato operativo della linea.
