# Scenari di accettazione · Operational Experience 2.0

Esiti del laboratorio locale al 13 dicembre 2026. Gli identificativi dei file di test si riferiscono a src/test. «Verificato» riguarda il comportamento indicato e il livello di prova riportato. Le prove del calendario non sono prove di compilazione del rapportino. Per i casi parziali l'ultima colonna precisa il controllo residuo.

| ID | Scenario | Stato | Prova e limite |
|---|---|---|---|
| T01 | Rapportino semplice | Parziale | campoRapportinoModulo, manca cronometraggio completo fino alla ricevuta |
| T02 | Rapportino completo | Parziale | Componenti di materiali e fasi separati, manca ciclo con firma |
| T03 | Regole personalizzate | Parziale | campoRapportinoModulo copre sezioni spente e conservazione dati, manca confronto con aziende attive |
| T04 | Creazione smartphone | Non completato | Verificato solo calendario su Chromium e WebKit |
| T05 | Creazione tablet | Non completato | Verificato solo calendario a 768 px |
| T06 | Recupero bozza | Parziale | whatsappOperativoFlussi recupera una bozza simulata, manca riavvio del browser |
| T07 | Copia selettiva | Non completato | Verificare esclusione di quantità contabilizzate |
| T08 | Rettifica ore | Verificato | hrMensileDatabase, registro personale da 4 a 3 ore in attesa con 4 approvate invariate, SQL isolato |
| T09 | Rimozione operaio | Verificato | hrMensileDatabase, rimozione delle 3 ore in attesa senza toccare le approvate |
| T10 | Due cantieri | Parziale | SQL e pagina separati, 4 più 4 ore attribuite al membro di squadra, da controllare il riparto economico in commessa |
| T11 | Presenze da rapporto | Parziale | campoPresenzeRegistro e hrMensileDatabase, manca il percorso autenticato dal caposquadra al calendario HR |
| T12 | Presenze da timbratura | Parziale | Pagina con dati simulati, intervallo 08:00–14:15, manca timbratura da dispositivo |
| T13 | Modalità mista | Parziale | 6 ore e 15 prevalgono su 8 ore del registro, manca prova con impostazioni reali |
| T14 | Modifica approvato | Parziale | whatsappRapportinoSafety blocca la modifica, hrMensileDatabase protegge il mese chiuso, da verificare riapertura da UI |
| T15 | Annullamento | Parziale | Ore eliminate dal registro e bozza non riscrivibile da WhatsApp, manca storno dei costi in un ciclo unico |
| T16 | Crea rendiconto | Parziale | rendicontiGiornalieri, anteprima e invio con API simulate |
| T17 | Rendicontazione parziale | Parziale | contabilitaLavoriPubblici, 40 + 20 su 100 m², prezzo 50, SAL periodo 1.000, cumulato 3.000, residuo 40. Manca prova di rendiconto parziale salvato |
| T18 | Doppia rendicontazione | Parziale | Importazione e salvataggio concorrenti nel componente, da provare periodi sovrapposti |
| T19 | Costi commessa | Parziale | rendicontoAppaltoTotali, margine diretto 3.000 su 10.000 e bozza separata. Manca verifica delle fonti del periodo |
| T20 | Elenco, dettaglio, export | Non completato | Confrontare lo stesso documento e revisione |
| T21 | WhatsApp testo | Parziale | whatsappRapportinoSafety verifica la scrittura da input strutturato, provider escluso |
| T22 | WhatsApp vocale | Parziale | whatsappOperativoFlussi usa trascrizione simulata e una sola bozza, audio reale escluso |
| T23 | Più fotografie | Non completato | Mancano sequenze sulla stessa bozza |
| T24 | Conversazione | Parziale | whatsappFrozenConfirmation e whatsappMetaBatch, da verificare scadenza e ripresa con provider |
| T25 | Webhook ripetuto | Parziale | Replay della proposta vocale, da verificare doppia consegna HTTP contemporanea |
| T26 | Errore database | Parziale | Lettura fallita, nessun reinserimento e timeout dopo salvataggio simulati |
| T27 | Connessione persa | Parziale | Nessun totale fittizio se fallisce la lettura delle assenze, manca ripresa upload |
| T28 | WhatsApp non autorizzato | Non completato | Verificare numero revocato prima della conferma |
| T29 | Permessi ridotti | Parziale | hrMensileExport e rapportiniCommesse, mancano tutti i ruoli e i canali |
| T30 | Isolamento aziende | Parziale | Nessuna lettura del registro con azienda discordante e cache circoscritta, manca prova completa RLS |
| T31 | Modifica configurazione | Non completato | Verificare salvataggio e applicazione su tutti i canali |
| T32 | Storico | Parziale | Profilo senza dipendente simulato, dati preesistenti preservati al reinvio, manca confronto su snapshot completo |
| T33 | PDF | Parziale | modelliRapportinoPdf, mancano verifica visiva e confronto cliente/interno |
| T34 | Export presenze | Parziale | hrMensileExport separa ore e costi, manca download autenticato e confronto paghe |
| T35 | Dashboard | Parziale | Stato, giorno e arretrati verificati nella pagina, manca aggiornamento da sessione esterna |
| T36 | Concorrenza | Parziale | Versione e annullamento cambiati tra lettura e scrittura simulati, mancano due utenti reali |
| T37 | Doppio salvataggio | Parziale | Salvataggio bloccato durante importazione, manca doppio clic a rete lenta |
| T38 | Modifica web dopo WhatsApp | Non completato | Necessario collaudo con identità distinte |
| T39 | Cantiere non autorizzato o archiviato | Non completato | Provare revoca tra proposta e conferma |
| T40 | Costo infrastrutturale | Bloccato | Misurato numero di letture simulate, mancano metriche e tariffazione effettive |
