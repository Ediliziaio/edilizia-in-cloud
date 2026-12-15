# Assistenti personali e preventivi per intervento

## Accesso

In Impostazioni → Integrazioni l’amministratore abilita i collegamenti del personale. Ogni utente interno abilitato apre Impostazioni → Mio profilo, copia l’indirizzo e collega il proprio account in ciascun client OAuth. Claude e ChatGPT possono coesistere. Una nuova autorizzazione dello stesso utente e client sostituisce il precedente ambito, anche se il client è usato su un’altra impresa. Le chiavi API restano amministrative.

Il profilo elenca solo i consensi dell’utente per l’impresa corrente. La gestione aziendale mostra gli intestatari nei limiti dei profili leggibili. La revoca chiude il collegamento in EIC e sul profilo personale tenta anche di rimuovere il consenso OAuth del client. Con personale disabilitato rimane il collegamento dell’amministratore.

Consulente legge. Proponi accoda le modifiche compatibili con l’esecuzione differita. Operativo abilita le azioni personali, nei limiti di ruolo, permessi, sola lettura, dati assegnati e piano. Alcuni strumenti rimangono riservati all’amministratore, inclusi gli invii reali. Con visibilità solo sui dati assegnati, le operazioni prive di filtro individuale sono indisponibili.

## Procedura di rilascio

1. Verificare in staging le definizioni delle RPC rispetto alle migrazioni del repository. Applicare prima i due file 20291215151000 e 20291215151100. Il secondo aggiorna i consensi per accettare Proponi senza riattivare consensi revocati. Applicare poi 20291215160000 e 20291215160100 per preavvisi DDT e stato delle proposte.
2. Se cambiano i modelli del wizard, rigenerare il modulo condiviso con `node scripts/build-mcp-fv.mjs` e verificare la parità con il test mcpModelliFv.
3. Pubblicare platform-mcp con modelloFv.mjs, poi il frontend. Non attivare in blocco aziende esistenti. Verificare la disponibilità degli strumenti dopo una nuova sessione OAuth.
4. Su due imprese di test eseguire accesso con due utenti e due client. Revocare un client personale e verificare che gli altri funzionino. Togliere una pagina durante la sessione e verificare sia elenco sia chiamata diretta. Ripetere dopo approvazione differita e con un ruolo ristretto.
5. Provare in entrambi i client il percorso riportato sotto. Verificare che un cambio delle ipotesi o del modello avvenuto dopo il salvataggio non alteri il documento già creato.
6. In caso di regressione sospendere i collegamenti interessati, ripristinare server e client precedenti e conservare i documenti creati. Verificare lo stato delle richieste prima di ripetere una scrittura.

## Prove funzionali

- Classico. Selezionare un’offerta attiva da modelli_preventivo. Passare modello_id e gli eventuali famiglia_id in crea_preventivo. Verificare sul database sia il modello sia le righe. Generare il link con pdf_preventivo.
- Nuovo impianto FV. Richiedere i dati reali di consumo, costo energia, ore di sole, IVA e ubicazione. Leggere catalogo_fotovoltaico e inserire eventuali prodotti mancanti con crea_componente_fotovoltaico. Creare la bozza con crea_preventivo_fotovoltaico, poi usare documento_fotovoltaico. Alla prova con 12 pannelli da 500 W a 100 €, inverter a 900 € e posa a 600 €, l’imponibile è 2.700 €. Con IVA di prova del 22% il totale è 3.294 €. Nessuna emissione o firma implicita.
- Il modello personalizzato sincronizzato ha precedenza su quello editoriale. Controllare copertina, logo, descrizioni e totali dal documento in EIC. Per il cliente azienda è necessaria la conferma del prospetto economico nel wizard. Il modulo salva un documento HTML stampabile come PDF dal browser. Se il calcolo fallisce, riprendere la stessa bozza.
- Super admin. Rileggere la scheda prima di modifica_azienda. Provare un conflitto di versione, un ruolo non autorizzato e una modifica valida. Verificare audit e casella della piattaforma.
- Altri moduli. Provare ordini_acquisto, ddt_ricevuti e gare_in_archivio. Le gare restano limitate al pilota autorizzato. Queste tre operazioni sono di consultazione.

## Ripresa del lavoro e nuove operazioni

- **Proponi**. Interrogare `stato_proposta` sullo stesso collegamento OAuth. Provare due client dello stesso utente. Solo il primo vede la propria proposta. Lo stato approvata indica che si attende l’esecuzione. Verificare che un cambio dei permessi nasconda anche lo stato.
- **Fotovoltaico**. In una nuova chat usare `cerca_progetto_fotovoltaico` per numero, parte del nome o stato. Aprire il link interno per controllare modello e documento. Se il documento manca, usare `documento_fotovoltaico` sulla stessa bozza.
- **Acquisti e DDT**. Da `dettaglio_ordine_acquisto` prendere le versioni dell’ordine e delle righe, verificare i DDT attesi e confermare con l’utente prima di `registra_preavviso_ddt`. Solo consegna a magazzino unico, fino a 100 righe senza ripartizioni. Il preavviso non impegna il residuo. Al ricevimento confermare la consegna nel gestionale. Usare `verifica_righe_ddt` per distinguere ingressi della singola bolla e residuo dell’intero ordine. Resi, servizi e unità incompatibili richiedono verifica.
- **Gare**. Per l’azienda pilota e i ruoli abilitati, usare `fascicolo_gara` per controllare fonte, termine e lotti. Dopo conferma aprire la pratica interna con `apri_pratica_gara`. Rileggere il fascicolo per blocchi, documenti, requisiti e attività. Gli elenchi parziali sono segnalati. Nessun deposito presso l’ente.
- **Social**. Usare `anteprima_post_social` e `richiedi_revisione_post` sulla bozza. La revisione può generare avvisi interni. Rileggere la versione aggiornata. Solo un amministratore autorizzato alle approvazioni, con invii attivi, può usare `programma_post_social` per un testo Facebook in revisione. Confermare testo, varianti, hashtag, primo commento, pagina attiva e data con fuso almeno cinque minuti nel futuro. Il calendario effettua l’invio successivo. Prima della scadenza, per post senza tentativi di pubblicazione, l’amministratore può usare `annulla_programmazione_post`. In staging isolare il calendario dai canali reali.

## Verifiche locali

`node scripts/test-mcp-personale.mjs` usa PGlite isolato. Esegue le migrazioni, le RPC applicative di salvataggio e le prove di isolamento con identità, autorizzazioni e parte dello schema simulati. I test Vitest coprono protocollo, profilo, permessi, anteprime e controlli di approvazione. Non sostituiscono il collaudo con token di provider, RLS completa, dati di staging e servizi esterni.

## Lavoro residuo

La copertura integrale del piano richiede ancora il coordinamento persistente fra moduli, una revisione delle azioni disponibili per ogni ruolo e piano, la gestione completa delle varianti FV, la produzione di allegati direttamente in chat, le consegne ripartite e i resi, gli avanzamenti e la contabilità, gli altri canali e formati social, le fasi successive del fascicolo gare e le automazioni ricorrenti. La creazione di un articolo e quella della bozza sono operazioni separate. Un articolo salvato resta disponibile anche se la creazione della bozza si interrompe.
