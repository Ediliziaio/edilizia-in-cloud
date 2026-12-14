# Operational Experience 2.0 · verifica del 13 dicembre 2026

**Rilascio sospeso.** [Piano e dipendenze](PIANO.md) · [40 scenari](MATRICE.md) · [Estratti di collaudo](EVIDENZE.txt). Questa matrice integra quella del [magazzino](../erp-1212/matrice.csv). Due scenari verificati a livello di registro, 28 parziali, nove non completati e uno bloccato. Non è stato eseguito il collaudo integrale in produzione.

## Flussi, responsabilità e risultati

| Area | Stato | Origine, problema e intervento | Rischio da verificare |
|---|---|---|---|
| P0, presenze personali | Parzialmente completata | Il calendario filtrava campo_rapportini per autore. La RPC campo_mie_ore riconosce le persone della squadra e gli snapshot delle ore approvate. Il nuovo hook useMieOre alimenta entrambi i componenti. Il profilo senza scheda HR collegata ha una lettura supplementare per le sole righe individuali. | Controllare i profili storici privi di associazione e le impostazioni delle singole aziende. La vista non crea ore paga. |
| P0, giorni e totali | Completata e verificata nei test indicati | CampoPresenze raggruppa le timbrature secondo Roma, deduplica i minuti per istante, taglia le ferie sul mese e mostra un trattino in caso di dati mancanti. Una timbratura valida prevale sulle ore dichiarate. | Una giornata che attraversa la mezzanotte richiede ancora una prova separata. Verificare assenze parziali senza timbratura. |
| P0, aggiornamenti | Parzialmente completata | refreshRapportinoQueries, refreshWorkQueries e refreshTimeQueries aggiornano anche elenco, registro, confronto ore e calendario. Il test copre una commessa e due aziende con dati locali. | L'evento ricevuto non dimostra la consegna tra dispositivi. Le operazioni prive di ID azienda conservano invalidazioni più ampie. |
| P0, WhatsApp | Parzialmente completata | Prima veniva selezionato il primo giornaliero anche se annullato. rapportoGiornaliero, frozenConfirmation, crea_rapportino e aggiungi_attivita_rapportino verificano l'unicità e le scritture richiedono annullato_at nullo. La conferma è subordinata all'ID restituito dal database. Un errore successivo sulla sessione invita a indicare di nuovo il cantiere. | Cinque risultati saturano la lettura. L'operatore deve verificarli in Campo. Provare la concorrenza reale, i canali alternativi e il flusso vocale con provider in ambiente di test. |
| P1, riservatezza | Parzialmente completata | Le letture di richieste e timbrature selezionano solo i campi usati. L'errore Meta in whatsapp-send registra stato e codice. Nessun contenuto del messaggio aggiunto ai log. | Controllare l'insieme dei log dei provider. Nessuna modifica alle policy RLS, alle autorizzazioni o alle tabelle. |
| P2, navigazione | Parzialmente completata | RapportiniCommesse distingue sezione e origine con controlli separati. Riusa useOperationalViewMemory e i permessi esistenti. Il cambio di contesto chiude il dettaglio. Il conteggio arretrati rispetta la giornata e la rimozione dello stato elimina il filtro implicito. Calendario personale sopra il registro, giorni con data, stato e ore accessibili, selezione azzerata al cambio del mese. | Manca la verifica grafica autenticata della pagina ufficio. |
| P1, configurazione e rendiconti | Parzialmente completata | RegoleCampoConfig rimane il punto di configurazione. Il collaudo copre campi disattivati e conservazione al reinvio. Prove sulle formule esistenti di libretto, SAL e totali di appalto. | Manca una prova unica tra regole, API, firme, PDF, SAL e fattura. Nessuna modifica ai criteri di valorizzazione. |
| P2 e P3, nuove esperienze | Non completata | Da completare editor, bozze offline, creazione selettiva, preferenze, dashboard WhatsApp, controlli massivi e collaudo di assistenza e manutenzione. | Rischi di doppia imputazione, accesso ai costi e perdita della bozza. |
| T40, misura dei costi | Bloccata | Assenti dati di tariffazione e telemetria di un ambiente equivalente. | Rilevare CPU, byte, latenza e chiamate per evento prima del rilascio. |

## Risultati tecnici

Letture dell'adattatore della pagina personale, profilo già caricato e dipendente collegato, da cinque a quattro per mese. Una richiesta in meno su cinque (20%). Tutta la lettura ridondante per autore è eliminata in questo percorso. La misura esclude autenticazione e caricamento del profilo. Nessuna stima economica, nessun servizio a pagamento invocato per le prove. Il bersaglio del 30% sull'intera pagina non è dimostrato. Per misurare clic, 60 secondi di compilazione e apertura entro due secondi servono sessioni con dati e rete rappresentativi.

La suite per argomento ha superato 2.886 prove in 217 file. A parte sono state eseguite 33 prove economiche in due file, con sovrapposizioni alla suite. Non sommare i conteggi. Il log del simulatore DOM contiene avvisi di navigazione non implementata. I percorsi di navigazione provati in browser riguardano il calendario personale con adattatore sintetico. La build locale con PWA usa un endpoint fittizio isolato. Non è una pubblicazione. Il controllo npm audit non è partito perché manca un lockfile npm. Il repository usa bun.lock.

## Procedura di verifica e ritorno alla versione precedente

Dalla radice eseguire Vitest con i filtri indicati nelle evidenze. Per i browser impostare EIC_DIST_CLONE sulla directory della build isolata ed eseguire con Node scripts/operativo-2/presenze.mjs. L'accesso esterno è intercettato. Verificare in seguito le policy effettive su una copia completa con identità distinte e gli invii su canali di prova. Nessun messaggio inviato, nessuna migrazione introdotta, nessun dato cliente modificato.

Riferimento locale iniziale 541fe8101. Per rollback ripristinare insieme client e funzioni coinvolte da quella revisione su un ramo di prova, mantenere i dati e rieseguire la matrice. Prima del rilascio integrare la punta corrente di main e rivalidare la revisione finale. Verifiche post-rilascio non eseguite.

[Verifiche desktop e mobile di rapportini e presenze](VISTE-1312.md)

[WhatsApp, Campo e aggiornamento dei rendiconti](SINCRONIZZAZIONE-1312.md)
