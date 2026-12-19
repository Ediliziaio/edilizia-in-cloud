# Scheda subappaltatore e app cantiere

## Percorsi da provare

| Ruolo | Percorso | Risultato atteso |
| --- | --- | --- |
| Ufficio | Panoramica → Gestisci SAL | Apre il contratto associato o chiede di sceglierlo. Un contratto esaurito mostra un avviso. |
| Ufficio | Nuovo SAL a importo → Importi → Verifica → Riepilogo | Mostra lordo del periodo, progressivo, ritenuta e netto prima degli acconti. Un SAL contestato richiede una motivazione e resta escluso dal progressivo. Il PDF è facoltativo dopo la registrazione. |
| Ufficio | Tieni in bozza → altra scheda interna → Riprendi bozza SAL | Conserva i campi per utente, ditta e contratto nella pagina aperta. Ricaricando la pagina si perde la bozza. |
| Tecnico | Prepara SAL da misure → Rivedi SAL → Modifica selezione | Restano selezionate solo le misure scelte. La conferma è separata dalla preparazione del verbale. |
| Ufficio | Contratti → Variante | Confronta totale iniziale, differenza e totale nuovo con oneri. Date incoerenti e importi non validi vanno corretti. |
| Ufficio | Modifica contratto → Completato | Mostra il riepilogo registrato prima delle modifiche. Chiudere i lavori lascia separati pagamenti e svincoli. |
| Sicurezza | Panoramica → Apri nel fascicolo | Mostra il documento scelto. Tornando all’elenco si possono filtrare richieste, verifiche e scadenze. |
| Capocantiere | Pianifica squadra → giorno della settimana | Conta ogni persona una volta al giorno. Segnala la presenza in più cantieri, anche se le ore potrebbero essere compatibili. |
| Ditta | Home → Apri richieste | Considera solo l’ultimo evento di ogni richiesta. Una consegna chiude l’avviso e una richiesta di integrazione lo riapre. Il preavviso si imposta in Documenti. |
| Ditta | Contratto e pagamenti → contratto attivo → Nuova proposta | La proposta inviata compare presso l’ufficio sotto lo stesso contratto. Nessuna registrazione automatica. |
| Ufficio | Contabilità → SAL e verbali → Esamina proposta | Può chiedere un’integrazione, prendere in carico o archiviare con risposta. In sola lettura può soltanto consultare. |

## Attivazione e verifiche

- Il promemoria interno usa gli scambi della migrazione `20291215163000_richieste_app_ditta.sql`. Non invia email o messaggi esterni.
- Per proposte, importi parziali e riferimenti fatture serve `20291215170000_proposte_sal_ditta.sql`. La vista app rispetta la visibilità dei pagamenti. Le fatture sono limitate al contratto, all’azienda e alla partita IVA italiana corrispondente. Non include allegati o note interne.
- Prima della pubblicazione collaudare in staging con due aziende, un utente in sola lettura, un account ditta attivo e uno disattivato. Verificare anche la disattivazione della visibilità dei pagamenti e il passaggio da un’azienda all’altra.
- `node scripts/verifica-proposte-sal.mjs` usa PostgreSQL in memoria, uno schema minimo e identità simulate. Controlla la migrazione senza collegarsi al database dell’azienda. Non sostituisce la verifica delle configurazioni degli account reali.

## Attivazione remota del 15 dicembre 2026

Il registro remoto assegna versioni diverse da quelle dei file locali. Confrontare i nomi prima di una futura sincronizzazione. Le sei migrazioni sono già applicate al progetto collegato.

| File locale | Versione remota |
| --- | --- |
| 20291215163000_richieste_app_ditta | 20261215152735 |
| 20291215170000_proposte_sal_ditta | 20261215152736 |
| 20291215180000_profilo_ingressi_ditta | 20261215153026 |
| 20291215183000_contestazioni_misure_ditta | 20261215153529 |
| 20291215194500_permessi_squadre_ditta | 20261215160330 |
| 20291215200000_firma_otp_verbali_ditta | 20261215162543 |

## Controlli aggiuntivi

- In Operai e squadre e in I miei operai aprire Foto e ingressi. La foto viene ritagliata al centro e ridotta a 224 px. Controllare l'anteprima prima del salvataggio. Gli ingressi nuovi registrati dal capocantiere vengono collegati per identificativo. Gli ultimi 30 sono consultabili. Le ore di lavoro e le uscite non si deducono dagli ingressi.
- In Misure scegliere Contesta misura, motivare e condividere. Controllare la risposta in Contratti dall'app. Nessuna modifica automatica del SAL.
- Nei verbali archiviati controllare prima il PDF e gli eventuali allegati incorporati. Condividere solo con la ditta collegata. L’app e la funzione `firma-verbale-ditta` verificano SHA-256. La pagina di firma segue la configurazione aziendale. Il servizio registra la conferma sul verbale solo dopo la verifica della sessione OTP e dell’impronta del PDF.
- Nei documenti singoli si confronta il testo delle prime due pagine dei PDF fino a 20 MB con le espressioni tipiche di ogni categoria. Se il tipo è incerto si può avviare il riconoscimento locale italiano della prima pagina o di una foto. Controllare la proposta prima di applicarla. L’utente può interrompere la lettura o inserire i dati a mano.
- Le prove SQL con dati temporanei e ruoli simulati sono state annullate con rollback. Hanno coperto anche rifiuto di un'impronta diversa, isolamento delle letture, ritiro della richiesta e risposta alla proposta. Rimangono da provare il trasferimento effettivo dei file e il percorso su telefono con login della ditta.

## Prove dell’app del 15 dicembre

- Le schermate di contratti, documenti, addetti e ordini sono state provate con dati simulati in un ambiente separato. Un DURC sintetico, sia in PNG che in PDF senza testo, ha restituito la data attesa del 14 febbraio 2027. La simulazione non trasferisce documenti al server.
- Nel modulo degli addetti inserire anche la mansione. Una ditta disattivata non può leggere né aggiornare le squadre. Una ditta in sola lettura può consultarle. Il test locale si esegue con `node scripts/verifica-permessi-squadre.mjs`.
- Dopo una proposta SAL inviata, scegliere una nuova data. La data già impegnata è bloccata finché resta una proposta aperta.
- Per la prova reale usare una sessione dedicata della pagina `/lavori-login`. L’amministratore viene reindirizzato all’area azienda. Non usare dati di produzione per accettare verbali di prova.

## Firma dei verbali

1. Dall’ufficio aprire l’ultimo verbale di un SAL verificato o pagato. Scegliere **Richiedi firma con codice** e condividere in app.
2. Dall’account della ditta collegata aprire **Contratto e pagamenti**, scaricare e controllare il PDF, confermare di poter firmare e inserire il nominativo.
3. Nella pagina di firma controllare il destinatario, dare il consenso e richiedere il codice di sei cifre. Il codice corretto avvia la firma. In alternativa è possibile rifiutare.
4. Verificare la disponibilità della copia e riaprire lo storico dall’ufficio. Una firma con codice è distinta dalla registrazione manuale. Per ripartire dopo un rifiuto ritirare la richiesta e crearne una nuova.

Il 15 dicembre il PDF sintetico `TEST_APP_DITTA_151226.pdf` è stato caricato come Altro e riaperto nell’account demo. Il file remoto misura 989 byte come l’originale. Al primo controllo il profilo demo non aveva un contratto collegato. La prova della firma ha usato servizi simulati nel browser di test e dati temporanei sul database con rollback. Restano da verificare la consegna email e la copia finale con un verbale di collaudo e il suo firmatario.

### Collaudo con contratto collegato

La scheda dedicata **DEMO · Collaudo firma SAL 151226** è collegata al profilo di prova. Il contratto `SUB-DEMO-OTP-151226` sul cantiere `ORD-DEM-RIS01` contiene il SAL 1 del 15 dicembre 2026 per 0,01 €. L’app mostra il SAL e nessun pagamento registrato. Il valore simbolico partecipa ai totali demo. Evitare pagamenti e fatture per questo test.

Il verbale di due pagine con riferimento `76a3a65c` è stato archiviato con la nota «COLLAUDO SENZA OBBLIGHI — NESSUN PAGAMENTO DOVUTO» e senza allegati operativi. La versione online mostrava l’accettazione manuale. Per il collaudo la richiesta di firma è stata inserita direttamente nel database, collegandola al profilo demo e all’originale. Non generare un duplicato.

Il bucket dei verbali consente solo la lettura server. L’app richiede il file a `firma-verbale-ditta` con azione `pdf`, identificativi di contratto e richiesta e impronta SHA-256. Il server ricava il percorso dal verbale verificato e lo restituisce come file solo al destinatario autorizzato. Il download non crea sessioni di firma e non invia codici. Alla riapertura confrontare l’esito nell’app e nell’ufficio e verificare che il saldo resti invariato.
