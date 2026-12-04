# Contratto operativo — assegnazioni e percorsi da completare

La migrazione 20290809050000 è soltanto un primitivo privato, senza grant API, nuove policy o aggiornamenti di dati. Nessuna attività Campo è ancora registrata ready.

## Fonti verificate

`order_campo_assignments` può derivare da fasi, squadre o programmazione: i campi `da_lavori`, `da_squadra_id`, `da_programmazione` impediscono di interpretarla come un incarico manuale su tutte le fasi. Le fonti autorevoli sono `order_employees`, `order_phase_assignments`, `squadre_commesse`, `order_external_teams`, `programmazione_incarichi_cantiere` e le giornate pubblicate con persone assegnate. Il nuovo contesto legge queste fonti nello stesso tenant, senza acquisire visibilità sul CRM.

- Persona su una fase: quella fase; più assegnazioni: unione delle fasi.
- Incarico manuale generale o incarico continuativo generale: tutte le fasi operative della commessa. Questa è l’assunzione di lavoro sul caso generale discusso con l’utente; nessuna assegnazione esistente viene riscritta.
- Capocantiere nominato o caposquadra interno: coordinamento della commessa assegnata. I normali componenti non ereditano il titolo del responsabile della squadra.
- Referente di una ditta esterna: fasi della ditta, senza diventare automaticamente coordinatore delle altre ditte.
- Le vere durate degli incarichi, attivazione, revoca e chiusura sono riesaminate. La fine prevista del lavoro su una riga economica o sull’accesso manuale non diventa una nuova scadenza del permesso.
- Account bloccato, appartenenza sospesa, HR cessato/inattivo per incarichi HR, dipendente inattivo e riferimenti incoerenti a fase/tenant non concedono nuovi accessi.

Il risultato contiene soltanto booleani e ID delle fasi, non clienti, prezzi, costi, paghe o contenuti commerciali. Il primitivo non è invocabile neppure da authenticated/service_role con un actor arbitrario. I percorsi pubblici futuri dovranno fissare l’attore da identità verificata.

## Necessario prima dell’attivazione

1. DTO operativi minimi per elenco commesse/fasi/sottofasi e coerenza delle cache condivise (`fasiCommessa.ts`, rapportino, dettaglio, avanzamento).
2. Separare le capacità di ufficio e Campo senza negare una lettura legittima ottenuta da un altro percorso autorizzato. Il permesso operativo non concede automaticamente CRM o importi.
3. Collegare controlli alle RPC SECURITY DEFINER effettive e alle letture dirette. Non chiamare il dispatcher commerciale invoker da una nuova funzione definer: il contesto owner può far fallire il controllo di ruolo.
4. Verificare fase/sottofase nel payload del rapportino, ore, quantità, foto/storage, avanzamento e coda offline. Il giorno del lavoro non deve essere un parametro con cui ottenere arbitrariamente un accesso storico.
5. Includere il ruolo Operaio aggiuntivo, contesti multi-azienda, incarichi con ruoli personalizzati e i percorsi Tecnico/Subappaltatore. Il nuovo provider non è ancora collegato ai layout Campo/Tecnico/Commercialista.
6. Inizializzare il contesto una volta per richiesta/query; non aggiungere una query HR o uno snapshot completo per ogni fase.

26 casi isolati sul vero SQL del primitivo e 8 controlli nativi aggiuntivi passano. Questo certifica il contesto delle assegnazioni; non dimostra l’enforcement completo dei percorsi applicativi elencati sopra.

## Proiezione delle fasi in sviluppo (070000)

La lettura condivisa `leggiFasiCommessa` passa ora dalla RPC `authorization_field_phases`, conservando i cinque campi e la chiave di cache precedenti. Il percorso ereditato è SECURITY INVOKER e legge con le RLS già presenti; non ha fallback definer se una fonte è nascosta. La concessione operativa esplicita, quando il binding sarà completo, usa invece le assegnazioni autorevoli e restituisce soltanto id, nome, stato, percentuale e fine prevista. L’attore viene dall’identità verificata, senza parametro di impersonazione.

Undici casi SQL e nove controlli HTTP aggiuntivi verificano questa proiezione. Nei soli test la readiness viene temporaneamente abilitata per provare il ramo positivo: la migrazione non la abilita. Le policy della fixture simulano un confine di fonte controllato, non sono una ricostruzione delle policy commerciali di produzione.

Rapportino e dettaglio ora leggono le sottofasi tramite la nuova facade 080000. Restano aperte le letture raw e le RPC precedenti, tra cui `campo_mie_fasi`, la chiamata diretta a `campo_quantita_sottofasi` e l’avanzamento. La proiezione sicura non impedisce da sola altri percorsi ancora autorizzati dal vecchio sistema. Non certificare il contratto Campo né attivarlo prima di chiudere quelle superfici e le scritture/offline. Nessuna modifica alle vecchie routine commerciali è stata eseguita.

## Sottofasi e quantità in sviluppo (080000)

Le azioni 5.2 (fasi) e 5.3 (sottofasi) sono distinte. La lettura delle sottofasi e delle relative quantità valuta l’eventuale diniego del padre e la propria regola; un permesso sul padre non inventa un permesso positivo sui figli. In eredità, il DTO delle sottofasi mantiene entrambe le RLS di fase e sottofase. Le quantità richiamano la stessa RPC pubblica precedente con il chiamante autenticato e senza passare attraverso un contesto owner. Il factory e i suoi helper non sono modificati.

La concessione esplicita di sottofasi restituisce soltanto i 16 campi operativi già richiesti dal client. Non serializza righe intere; la fixture include una colonna aggiuntiva riservata per provare che non trapeli. Le quantità contengono soltanto ID sottofase, quantità e unità, conservano l’aggregazione con unità uniforme e scartano riferimenti incoerenti a fase/commessa/azienda. Il contesto delle assegnazioni viene inizializzato fuori dalla scansione delle righe.

`leggiSottofasiCommessa` è condivisa da dettaglio e rapportino con la medesima chiave cache; `leggiQuantitaSottofasi` conserva la mappa di quantità richiesta dal report. Nessun errore di autorizzazione/trasporto provoca una lettura raw più ampia. 21 casi SQL, 23 client, 42 verifiche HTTP complessive e regressioni dei flussi UI sono passati; i conteggi sono sovrapposti, non vanno sommati. La fixture delle quantità estrae il contratto nativo storico dal repository: il wrapper commerciale e il replay completo richiedono ancora la verifica CI.

Queste facade non chiudono da sole l’accesso diretto alle tabelle o alle vecchie RPC. Il contratto Campo rimane non certificato, con binding_ready=false. I frame pubblici di tre lettori sono stati riletti il 4 dicembre in sola lettura (timeout 3s): sono invoker, e le loro ACL includono authenticated e service_role. Qualsiasi futura integrazione dovrà conservare modalità, ACL, ramo ereditato e contesti di servizio; nessuna trasformazione generale delle routine è ammessa.

## Elenchi senza ripetere i controlli per ogni fase (090000)

Nuovo primitivo privato `authorization_field_assignments` con una lista esplicita di commesse. Actor, appartenenza e fonti HR sono inizializzati una volta per batch. La funzione restituisce gli stessi fatti del singolo, separati per commessa, e non cambia la funzione singola esistente. Empty/null non significano tutte le commesse; tenant errati e account bloccati non producono contesti. Il LEFT JOIN per una commessa priva di assegnazioni produce assigned=false/whole_order=false, non una concessione implicita da phase_id null.

28 casi SQL passano confrontando vecchio e nuovo; prova PostgreSQL nativa su 200 commesse con assegnazioni generali, di fase e assenti: stessa autorizzazione e tre inizializzazioni di contesto al massimo una volta. Servirà per le proiezioni paginate della pagina Avanzamento; nessuna facade pubblica utilizza ancora questo primitivo, nessuna readiness è modificata.

## Pagina di avanzamento, lettura paginata (100000, locale)

Nuove facade `authorization_field_progress[_override]`, ora collegate alla lettura delle fasi di Avanzamento. La prima pagina conserva dimensione, formato array e chiave cache precedenti; continuazione dell’elenco e sottofasi devono essere completate insieme prima di attivare i binding. La proiezione contiene soltanto gli 11 campi operativi già richiesti dalla pagina, inclusi note e riferimenti foto: nessun importo, prezzo, costo o riga intera. Il ramo ereditato è invoker con le RLS originali; quello esplicito inizializza una volta snapshot e assegnazioni di tutte le commesse candidate. La paginazione usa posizione+ID, limite massimo 1.000, cursore solamente su righe autorizzate; una revoca fra pagine toglie i risultati successivi. Non certifica ancora le sottofasi della vista complessiva né le scritture.

29 casi SQL della famiglia read e 46 controlli HTTP complessivi PASS, compresi cursori, limiti, assenza di importi e ritiro dell’assegnazione; le attività restano non ready. Il candidato della CI 47265717732 arriva alla 090000: la 100000 richiede un successivo replay.

Rilettura delle policy live delle sottofasi (sola metadata, READ ONLY, 3 secondi): la lettura `sottofasi_lettura` è EXISTS sulla fase visibile e il blocco account è restrittivo. Non esiste nella definizione live una seconda policy commerciale indipendente sul figlio. Prima di chiudere le letture raw bisogna conservare questa relazione di contesto: un diniego aggiunto sulle letture fisiche delle fasi non deve svuotare per effetto collaterale le sottofasi che il nuovo DTO rende operative. Le fixture con un ulteriore children_visible verificano un confine controllato, non sono il contratto live. Risolvere questo raccordo e renderlo esplicito nel confronto/dipendenze prima di attivare 5.2/5.3; non aggiungere una policy cieca per far salire la copertura.


## Sottofasi nella pagina Avanzamento (110000, locale non applicata)

La pagina legge le sottofasi solo per gli ID delle fasi effettivamente visualizzate, tramite la nuova facade paginata. Niente embed raw dell’intera azienda. Le liste null/oltre 1.000 ID sono rifiutate; la lista vuota è vuota. Eredità: RLS native di padre e figlio; concessione positiva del figlio: proiezione esplicita degli stessi 16 campi operativi, autorità su fase e commessa verificata nel tenant, nessuna serializzazione di colonne future. Diniego padre o figlio, binding non pronto, blocco e revoca delle assegnazioni restano verificati. La concessione del padre non crea una concessione implicita sul figlio.

La continuazione usa posizione+ID delle sottofasi, senza cursori su righe nascoste. Client e cache conservano la lista normalizzata; la chiave della vista complessiva include gli ID delle fasi visibili. Il client carica tutte le pagine necessarie della checklist prima di abilitarne l’uso, rifiuta cicli/duplicati/righe fuori fase e scarta una continuazione vuota o fallita: una lista troncata non può far apparire una fase come priva di sottofasi.

36 test SQL della famiglia read PASS; 325 test complessivi in 22 file PASS (`test-checkpoint-8-progress-children.log`). Dopo la conversione interna dei filtri in uuid[] inizializzati una volta, 36 test SQL nuovamente PASS (`test-progress-children-sql-v2.log`). 52 HTTP e 14 browser reali isolati PASS anche sulla copia definitiva (`test-http-browser-progress-children-v2.log`).

PostgreSQL 17 nativo: 33 verifiche PASS (`test-native-progress-children-performance-v1.log`). Fixture di 200 commesse e 4.000 sottofasi, 2.660 righe autorizzate in tre pagine, senza duplicati. I contatori PostgreSQL misurano esattamente quattro chiamate a snapshot, contesto e assegnazioni: tre pagine più un EXPLAIN, quindi una inizializzazione di ciascuno per richiesta. Il primo piano locale misurato è circa 147 ms con compilazione TypeScript concorrente; non è una misura della produzione. Nessuna prova di carico sul gestionale.

La 110000 non è nel candidato 74b60c286 della CI 47274237887. Non cambia readiness, vecchie RPC, policy raw o autorità di scrittura. Restano aperti i percorsi indicati sopra; non certificare Campo da questi soli test.


## Coordinamento ed esecuzione (rifinitura locale, nessuna migrazione applicata)

I due primitivi privati 050000/090000, tuttora mai applicati, espongono anche `execution_whole_order`: un incarico generale di lavoro è distinto dal solo fatto di coordinare e leggere l’intera commessa. I cinque fatti precedenti mantengono lo stesso significato; nessun consumer pubblico utilizza ancora il nuovo campo per concedere scritture. Caposquadra assegnato alla sola fase: visibilità generale, esecuzione relativa alla fase. Incarico manuale o continuativo generale: esecuzione generale. La stessa persona può avere nomina di coordinatore e incarico generale; nessuna delle due fonti viene persa. La regola aziendale “chi spunta” e le vere nomine restano controlli da raccordare ai comandi server, non vengono sostituite da questo booleano.

30 casi di assegnazione confrontano singolo e batch; insieme ai 36 casi read sono 66 test PASS. Native 33 verifiche PASS sulla stessa copia (`test-native-field-execution-facts.log`), incluse 4.000 sottofasi e un contesto per richiesta. Suite estesa: 354 test/26 file PASS; regressioni rapportini/ritardi/avanzamento: 141 test/7 file PASS, conteggi sovrapposti. Il censimento dei vecchi embed è aggiornato ai due consumer ufficio; i tre consumer Campo devono mantenere le proiezioni. Ordinamento e continuazione sono provati sul vero SQL/HTTP, non contando stringhe order() nell’interfaccia. Aggiunti i quattro controlli di confine alla CI access. Nessun campo protetto o guardia di venduto è stato modificato.

TypeScript completo del checkpoint delle sottofasi, dopo i due fix di fixture: PASS zero (`typecheck-progress-children-v2.log`). I successivi due test di esecuzione e il censimento necessitano ancora della prossima CI completa. La CI 47276705746 di ad692c090 ha già passato il replay della 110000, build e i test access fino al gate intenzionale; gli altri gruppi sono ancora in corso all’ultimo aggiornamento.


## Vecchia RPC campo_mie_fasi (120000, locale non applicata)

Adattatore finito sul solo frame pubblico noto, tuttora invoker. Hash del corpo normalizzato soltanto per gli OID dei nomi factory: 2458df6c486bc1875d2e19493be4b9a5. Un corpo differente arresta la migrazione; modalità, firma, ACL e ramo precedente sono conservati. Nessuna modifica al factory o a commercial_rpc_restricted. Il nuovo override è minimale (id/nome/date/tu/squadra), fissa l’attore da auth.uid e usa le assegnazioni autorevoli. Per gli utenti che ereditano restituisce NULL e continua con il dispatcher precedente. Servizio e anonimo mantengono i rami originali. Nel ramo nuovo una chiamata legittima da contesto owner non entra nel dispatcher invoker: l’autorità viene verificata prima tramite il contesto operativo.

La visibilità di coordinamento restituisce tutte le fasi autorizzate senza segnare tu=true su fasi non assegnate al lavoro della persona. Un incarico generale di lavoro rimane distinto e conservato. Diniego e revoca delle assegnazioni sono applicati anche al vecchio nome pubblico. Le due altre RPC legacy e le tabelle fisiche restano da chiudere; binding_ready non cambia.

42 test SQL della famiglia read PASS (`test-existing-phase-rpc-v5.log`); 360 test/26 file PASS; 57 HTTP e 14 browser reali isolati PASS (`test-http-browser-existing-phase-rpc-v2.log`). PostgreSQL 17 nativo: 34 verifiche PASS (`test-native-existing-phase-rpc-v2.log`). Il test native conserva gli USAGE già presenti anziché assumere uno schema privato completamente senza USAGE; verifica in più il divieto di SELECT sul nuovo catalogo e di EXECUTE sul costruttore snapshot. Metadata live riletta in READ ONLY/3s conferma USAGE auth per service_role e USAGE private per authenticated/service_role, senza modificare alcuna ACL live. La fixture rappresenta il frame e una fonte RLS controllata, non tutta la privacy commerciale reale.

TypeScript completo e replay della 120000 ancora da concludere. La 120000 non è nel commit e4426f2ea della CI 47279100692. Upstream origin/main ha nel frattempo ricevuto correzioni banca/WhatsApp (bac443687); da integrare senza toccare le loro routine prima della CI successiva.


## Vecchia RPC campo_quantita_sottofasi e helper diretti (130000 locale)

Il vecchio endpoint quantità riceve un adattatore sul frame noto: hash normalizzato bde10a68660a5d2702d54afac9712b03, sole cifre OID dei nomi factory normalizzate. Sorgente, firma record/set, numero dei tre rami, ACL e invoker sono controllati; sorgenti sconosciute arrestano il cambiamento. Nessuna riscrittura generale del factory. Se non ci sono nuove regole continua lo stesso comando SQL precedente, senza aggiungere una dipendenza dai permessi sulla tabella figli al ramo servizio. Per concessione del figlio restituisce il DTO autorizzato; per concessione solo del padre limita la risposta nativa alle fasi assegnate, con la RLS originale delle sottofasi. Diniego padre/figlio e revoca delle assegnazioni bloccano anche il nome pubblico precedente.

Corretto inoltre il raccordo nel contesto privato della 080000: i due helper pubblici di sottofasi/quantità valutano il padre anche quando invocati direttamente. Il controllo non richiede un secondo snapshot; usa quello e l'assegnazione già costruiti. Nessuna concessione implicita dal padre al figlio.

49 casi SQL read PASS: totali ereditati, esclusione delle unità miste, assegnazione, revoca, dinieghi indipendenti, RLS del figlio, servizio/guardia originaria, ACL e rifiuto di source frame sconosciuto. 64 HTTP e 14 browser PASS sul server locale reale; 34 controlli nativi PASS. Il replay completo della 120000 è ora PASS nella CI e0e11008b; la 130000 resta da riprodurre in CI. Campo non è certificato: restano ruolo, accesso raw, scritture, rapportini/offline e storage.


## Vecchia RPC campo_mio_ruolo (140000 locale, non applicata)

Adattatore finito sul frame pubblico noto 2458df6c486bc1875d2e19493be4b9a5, senza conversione definer del dispatcher o cambi di ACL. L'override esplicito usa il contesto 5.2 e restituisce soltanto capocantiere/esiste_capo/caposquadra; eredità, servizio e rami source-aware restano identici. Le nomine operative vengono da accesso manuale nominato, squadre, incarichi continuativi e giornate pubblicate effettive. Una gerarchia HR da sola non nomina il capo cantiere.

Il conteggio esiste_capo non dipende dal permesso di vedere il CRM del responsabile. Tiene conto anche di un responsabile HR senza login: la sua nomina non diventa assenza di responsabile e non abilita automaticamente le spunte per tutti. Verifica società, date, profilo attivo/non cessato nelle fonti HR, stato squadra, giorno pubblicato e appartenenza all'intervento; per gli incarichi fino chiusura controlla anche lo stato del cantiere. Non restituisce il nome o il roster. Le nomine manuali conservano la semantica originaria di esistenza. Il nuovo lettore non concede scritture: la regola aziendale va ancora applicata ai comandi e ai percorsi raw.

Il rapportino ora valida i flag tramite lo stesso parser già usato da dettaglio/avanzamento. Una risposta vuota o incompleta resta un errore riprovabile invece di diventare nessun capo e abilitare le percentuali. 61 casi SQL read PASS, 173 regressioni in 7 file interessati PASS e 379 test/26 file del checkpoint PASS (conteggi sovrapposti). 69 verifiche HTTP, 14 browser e 34 native PASS. Lint zero errori; rimane un warning preesistente voceAperta nel rapportino, senza modifiche alla variabile. La 140000 richiede replay/TypeScript completo del successivo candidato.


## Continuazione client di fasi e figli

La prima pagina resta limitata a 1.000 righe; il comando Carica altre fasi continua tramite il cursore posizione/ID verificato. L'interfaccia conserva il formato array selezionato per i consumer, ma la cache paginata ha una chiave distinta. I refetch non rimettono l'intera pagina in caricamento. Durante lettura incompleta/errore, le spunte non partono; errore successivo con righe già presenti mostra avviso e Riprova. Controllati cursori non avanzanti, ordine delle righe, ID duplicati fra pagine, commessa incoerente e continuazione vuota. Nessun fallback raw.

I figli sono richiesti soltanto per le fasi mostrate, anche oltre 1.000 genitori: batch sequenziali delimitati e cursore figli separato per batch. Una revoca/errore dopo il primo batch scarta l'intera checklist in costruzione. Test DOM provano due pagine e ripresa dopo errore senza perdere le righe; test client provano 1.001 genitori con due chiamate delimitate, non una chiamata per genitore. 388 test del checkpoint e TypeScript completo locale PASS. Il replay della 140000 è PASS su 993ac5062; questa nuova UI richiede CI dell'insieme aggiornato. Letture raw, comandi di scrittura, rapportini/offline e storage restano da chiudere.


## Policy fisiche delle letture operative (150000, locale non applicata)

Nuove policy SELECT esclusivamente restrittive su order_work_phases/order_work_subphases. Non aggiungono un grant positivo raw e non sostituiscono le RLS di fonte o azienda. Per l'Area Campo con regola esplicita, il lettore fisico segue le assegnazioni autorevoli; un figlio non supera il diniego del padre. L'ufficio che ha un proprio ruolo d'ingresso e il permesso di consultare le commesse conserva l'alternativa nativa indipendente. Un flag coarse su un operaio non lo promuove invece a ruolo d'ufficio. Amministratori aziendali/piattaforma mantengono le loro alternative originali; servizi e trigger owner non ricevono nuovi grant.

Il contesto contiene solo ID di fasi autorizzate, nessun importo o roster. Gli invariati non costruiscono snapshot/assegnazioni; le regole esplicite inizializzano il contesto tramite initplan per richiesta/relazione, con batch di massimo 200 commesse. Non c'è uno snapshot o una visita HR per ciascuna delle 4.000 righe. Le colonne fisiche restano quelle accessibili in precedenza sotto la RLS nativa: questa migrazione non conferisce una lettura finanziaria nuova. Le limitazioni economiche complete di tutte le altre superfici rimangono un contratto separato ancora aperto. Non certificare l'intero Campo o attivare i binding da questo solo raccordo.

69 casi SQL read PASS, 396 test/26 file PASS; 72 verifiche HTTP e 14 browser PASS (`test-http-browser-field-raw-v1.log`). PostgreSQL17: 37 verifiche PASS (`test-native-field-raw-v2.log`). Il test native attraversa la soglia del batch con 201 candidate, incluse righe di accesso derivate senza fonte: 201 fasi/4.000 figli in eredità, 133 fasi/2.660 figli con scopo esplicito. Zero nuove inizializzazioni di snapshot/assegnazioni per gli invariati. In quattro richieste raw esplicite i contatori sono 10 contesti/snapshot e 20 batch, costanti rispetto alle righe; due batch per contesto superano correttamente la soglia 200. Tempi locali warm: circa 3,3/5,1 ms lettura fase/figli ereditata e 7,1/24,4 ms esplicita; non sono misure di produzione. La 150000 richiede replay/CI dell'insieme prima di qualsiasi apply.

Le definizioni live dei trigger di fase/figlio sono state raccolte in sola lettura con timeout3s (`campo-write-trigger-definitions-20261204.json` fuori repository). I comandi futuri devono distinguere stato/riapertura/avanzamento e conservare il registro movimenti, colonne protette, provenienza delle foto, regola aziendale e rollup. Nessun trigger live è stato modificato.
## Comandi di stato delimitati (160000, non applicata)

API e CampoAvanzamento usano authorization_field_state_command per spunte/completamento/riapertura: nessun fallback UPDATE raw, actor e timestamp assegnati dal server. Entrata invoker, override owner soltanto quando tutte le azioni di mutazione richieste sono esplicite; eredità completa o parziale richiede UPDATE/SELECT FOR UPDATE autorizzati dalla RLS originaria. Le azioni 5.2/5.3 delimitano padre/figlio, 5.4 lo stato, 5.7 la riapertura effettiva di uno stato già completato; 5.8 non inventa un incarico di coordinamento. Regola aziendale, capo autorevole anche senza login, sola lettura e blocco restano vincolanti.

Lock condiviso per azienda rispetto al writer dei permessi e ordine figlio→padre rispetto al rollup nativo. Il comando riclassifica una riapertura dopo aver acquisito il lock di riga: un valore letto prima dell'attesa non può eludere il permesso 5.7. Cambiamento di padre durante l'attesa produce errore riprovabile. Ripetere uno stato già acquisito non esegue nuovamente trigger/eventi, ma passa comunque le autorizzazioni di lettura e UPDATE. Lo stato restituito deve coincidere con il risultato effettivo, altrimenti rollback esplicito, non conferma fittizia.

Guardie native fase/figlio estratte dalle migrazioni storiche, con MD5 verificati d6e2a005774717410e141de7858e72d1 / 00bda1b3c688a3965acb176408f1206c. Nuovi test provano RLS UPDATE restrittiva anche sul no-op, diniego padre/figlio/riapertura, assegnazione, regola del capo, readonly, readiness e no doppio evento. Due sessioni PostgreSQL provano concorrenza stato e revoca, con conferma finale letta dalla tabella. Totali del candidato: 83 SQL read/state, 40 nativi, 76 HTTP e 11 browser Campo PASS. I 14 browser workspace restano PASS.

Il browser usa la vera pagina/API con Auth e sottoscrizioni del guscio sostituiti da fixture; nessuna connessione esterna o sessione produttiva. Spunta, diniego, riapertura autorizzata e chiamata diretta fuori incarico attraversano il server reale isolato. Frame mantenuto e CSS ufficiale verificato a 390px. Il bootstrap generato è JavaScript semplice: evita l'errore di parsing intermittente del precedente file TSX di prova, senza escludere errori dai controlli.

Questo checkpoint non certifica l'intera risorsa: due UPDATE raw foto rimangono sulla pagina, progressi percentuali e rapportini/offline/storage restano aperti. La fixture di mutazione non riproduce ancora tutti i 22 trigger live di materiali/registri/rollup/audit; necessaria prova dell'intera catena prima della readiness. Tutti i binding Campo restano non pronti.

Il candidato seguente aggiunge lo scenario funzionale alla ricostruzione completa (`action-permissions-field-chain.sql`), senza disabilitare callback durante le chiamate. Attende verifica CI: comprende ufficio invariato e operaio assegnato con sorgente commerciale riservata, più rollup/stamp/dinieghi reali. Corretto inoltre il codice del conflitto per padre spostato durante l'attesa: PT409 applicativo, non SQL40001 che il gateway ritenta. Nuova prova nativa concorrente conferma conflitto e stato immutato; 41 native e 91 test SQL/conflitti PASS, senza cambiare il controllo che aveva intercettato il problema.

## Ambito dei riferimenti nei rapportini (170000, bozza non applicata)

Guardia esclusivamente restrittiva su INSERT e correzione di campo_rapportini. Con regole Campo esplicite controlla anche i riferimenti del payload, non solo il selettore UI: fasi_lavorate, relativi tre elenchi di sottofasi, materiali_usati.fase_id e campi_extra.phase_id. Ogni sottofase deve appartenere al padre dichiarato, e ciascuna fase alla stessa commessa/azienda. Snapshot e assegnazioni sono riletti al momento dell'invio, anche dopo un'attesa sul lock condiviso con il writer dei permessi; il giorno dichiarato dal dispositivo non concede incarichi scaduti o revocati.

Nessun grant di scrittura viene aggiunto: le RLS/guardie del rapportino rimangono necessarie. Gli invariati escono prima di snapshot/assegnazioni; il percorso ufficio conserva il proprio contratto e non impersona il lavoratore. Un diniego sulle fasi non blocca un rapporto di sole ore senza quei riferimenti. Il diniego delle sottofasi non revoca la voce di lavoro della sola fase. Contratti di stato, percentuali, foto/firma, approvazione e presenze restano distinti e ancora da chiudere; questa guardia non li certifica.

28 casi SQL del payload PASS; checkpoint esteso 446 test/27 file PASS, 113 regressioni offline/rapportini in sei file PASS (conteggi distinti solo dove esplicitato, non sommarli come copertura). HTTP locale reale 80 PASS: invio valido, fase fuori incarico, figlio di un altro padre e assenza di righe parziali. Browser con inviaRapportoInCoda e syncQueue ufficiali, vero preflight assegnazioni, HTTP e IndexedDB: 14 controlli Campo PASS, inclusi classificazione del diniego come errore permanente, testo/chiave invio conservati e nessun nuovo POST al secondo processQueue. Fonte delle assegnazioni e RLS sono controllate dalla fixture isolata; non è una prova dell'intero bootstrap o delle policy live. Nessun allegato viene caricato in questa prova: storage resta aperto. Workspace 14 controlli PASS, nessuna eccezione o connessione esterna (`test-http-browser-report-scope-v3.log`).

La prova sullo schema completo della CI 47310358104 ha rilevato Commercial source scope denied durante il salvataggio della catena reale. Il candidato non è rilasciabile: diagnostica limitata a SQLSTATE/nomi routine aggiunta, in corso nel run 47313066726. Non eliminare la sorgente commerciale riservata dalla fixture, non disabilitare i trigger e non estendere il resolver globale per far passare il test. Le letture metadata live confermano native SECDEF le routine di calcolo delle percentuali; la routine precisa che nega resta da identificare. Readiness e copertura ancora 6/402.

## Ricalcolo derivato della commessa (180000, candidato non applicato)

Run 47313066726: causa comprovata nel percorso worker_complete. La spunta autorizzata aggiorna il figlio; trg_sottofasi_ricalcola/ricalcola_fase_da_sottofasi aggiornano la fase, poi trg_owp_recompute_order_progress/recompute_order_progress scrivono orders.percentuale_avanzamento. La guardia commerciale sulla commessa rifiuta quell'UPDATE come modifica manuale della sorgente CRM riservata. Il baseline ufficio precedente supera il test; non è un difetto dedotto soltanto dalla fixture ridotta.

La 180000 conserva la routine globale private.commercial_scope_guard byte per byte e le sue ACL. Soltanto il trigger di orders riceve un corpo dedicato che conserva integralmente il controllo originario per tutti gli altri casi. L'eccezione richiede righe in una tabella privata owner-only, legate a backend, transazione, attore verificato, azienda e commesse esatte. Solo il percorso completamente esplicito del comando Campo, dopo i propri controlli e prima dell'UPDATE, apre quel contesto; lo chiude prima di restituire la conferma. Nessun parametro/header/GUC, nome del ruolo o pg_trigger_depth concede l'eccezione.

Sono ammesse solo percentuale_avanzamento e updated_at, con identità, azienda e ogni altro campo identici. Le generali della stessa azienda seguono la catena già usata dal calcolo nativo; cicli, oltre 32 livelli o antenati di un'altra azienda falliscono prima della mutazione. Nessuna lettura, policy RLS o autorità di modifica manuale viene aggiunta. Il contesto sparisce al ritorno del comando oppure con il rollback della chiamata fallita; transazioni/backend diversi non possono riusarlo. Il percorso ereditato/parzialmente ereditato continua a richiedere la propria autorità nativa e non apre il contesto.

Preflight su hash del guardiano globale, proprietà/sicurezza, forma esatta del trigger e hash del comando di stato. Nessuna factory o riscrittura collettiva di RPC. I 16 test dedicati riproducono il diniego prima del fix e provano i corpi nativi estratti dallo storico dopo: completamento/riapertura/rollup, antenati, cicli/tenant, ACL, falsi GUC, callback che tenta altri campi, nessun riuso nella stessa istruzione SQL e nessun contesto residuo. Fixture ridotta: solo il predicato di visibilità commerciale è controllato; le formule/guardie del ricalcolo sono native. La prova full-history con i veri predicati resta obbligatoria e non è ancora PASS.

Checkpoint locale: 462 test/28 file PASS, 41 verifiche PostgreSQL17 PASS, HTTP80 e browser14 Campo +14 workspace PASS; lint zero. Il test full-history ora controlla anche evento di completamento unico e nessuna riga di contesto residua. TypeScript completo e nuova CI dell'insieme sono ancora necessari. Readiness ancora 6/402; nessun apply/deploy.

La ricostruzione completa del commit 68d12d475 è PASS nella CI 47316868294: 6.744 migrazioni applicative, 74 fondazioni storage, rete none, cron non eseguito. La catena reale prima bloccata supera ora completamento/riapertura/dinieghi, attore/rollup, evento unico e assenza di contesto residuo. Anche TypeScript completo del commit esatto è PASS. I controlli generali non ancora terminati e il gate 6/402 restano separati dalla prova funzionale. Nessuna produzione modificata.

## Fonte operativa dei contratti di subappalto

Il censimento confrontato con assignments.ts e lo storico 20280926143000 conferma una fonte già esistente da conservare: contratto attivo → subappaltatori_sicurezza.campo_subappaltatore_id → subappaltatori.user_id. I primitivi nuovi singolo/batch ora la includono con coerenza di azienda su tutti e tre i legami e login attivo. Il contratto è una fonte di incarico generale, senza nomina di capocantiere/caposquadra; nessun importo o documento contrattuale viene proiettato. Stato attivo è l'autorità corrente; le date previste non diventano una nuova scadenza dei permessi.

Raccordo nei soli file 050000/090000 di questo candidato mai applicati. Nessun aggiornamento o backfill di assegnazioni/permessi live, nessuna modifica alle tabelle o routine legacy del subappalto. Undici casi aggiuntivi confrontano singolo/batch, stato, sospensione/cancellazione, date previste, tutti i tenant intermedi e link al login. Fonte contesto: 41 casi; checkpoint 473/28 PASS, nativo41 e HTTP80/browser14+14 PASS, contatori di inizializzazione invariati (`test-checkpoint-18-subcontracts.log`, `test-native-subcontracts-v1.log`, `test-http-browser-subcontracts-v1.log`). Nuova CI dell'insieme ancora necessaria; il TypeScript precedente non certifica questi test aggiunti durante la compilazione. Nessuna readiness promossa.


## Intestazioni operative, paginazione e compatibilità

190000 non applicata: fonte delle assegnazioni09 riutilizzata per discovery privata tramite hash82d0ce53f899602a6077f8edb7b05102 e confine preciso; il batch originario conserva NULL/array vuoto=nessuna commessa e le sue ACL. Nessuna funzione globale commerciale cambia. L'elenco ereditato è invoker e conserva tutte le sorgenti prima combinate da assignments.ts, compresa la proiezione nativa della programmazione quando la normale riga orders è invisibile. Il ramo assegnato appartiene all'attore autenticato, è circoscritto all'azienda e non include cliente/importi/campi CRM.

14 test SQL e21 client PASS. Le24 regressioni del caricatore precedente hanno soltanto il nuovo endpoint assente simulato: il resto delle vecchie query resta verificato; i test nuovi provano separatamente che un403/timeout/risposta malformata non raggiunge quel percorso. I dati non vengono restituiti parzialmente se una pagina successiva fallisce, cambia modalità, torna vuota o non avanza.

PostgreSQL locale prova201 intestazioni ereditate contro133 autorevoli in tre pagine, con zero contesti nuovi per gli invariati e una discovery/snapshot per ogni pagina esplicita.46 native/86 HTTP PASS; browser16 Campo+14 workspace PASS, due nuovi controlli usano davvero loadCampoAssignments e verificano una sola richiesta RPC. Non certifica la lettura raw dell'ordine o la vecchia RPC di programmazione: devono essere raccordate prima di attivare5.1. Metadata live di sola lettura (timeout3s) confermano programmazione_miei_cantieri(date) nativa SECDEF, MD5a1e14f03cb06d1bc0fbedf077a861fe0, ownerpostgres; nessun adapter applicato.

Due confronti aggiuntivi della spunta su sottofase a_movimenti verificano comportamento nativo identico fra eredità e concessione nuova, preservando la base congelata quantità/unità/modo e senza inventare registrazioni quantitative. Lo stato non viene trasformato implicitamente in un comando di misurazione: la certificazione di5.5 richiede il suo contratto del registro. Nessun nuovo blocco alle spunte ereditate è introdotto.


## Vecchio endpoint e righe fisiche (200000 locale)

Il vecchio endpoint della programmazione conserva il proprio corpo nativo completo/ACL/security e riceve un adapter finito solo per regole esplicite5.1. Le concessioni continuano a usare identità verificata/azienda corrente e incarichi del giorno corrente, senza trasformare il parametro giorno in un permesso storico. I servizi e le regole ereditate seguono il corpo originario. Nessun ruolo umano viene autorizzato dal nome del proprietario. Il nuovo writer non esiste: sono sole proiezioni operative, senza importi/cliente/righe CRM.

Policy SELECT aggiuntiva solo restrittiva su orders: per un operatore con regola attiva assegna un insieme di ID verificato una volta per query. Nessun cambiamento a grant, policy di fonte o diritti autonomi di ufficio. Un permesso positivo della facade non concede raw read se la sorgente commerciale lo nega; un diniego operativo non sopprime l'alternativa originale del personale d'ufficio che ha il proprio accesso commesse. Amministratori e account bloccati restano soggetti ai propri controlli nativi.

20 casi SQL siti PASS: nuova facade, vecchia RPC, raw query, revoca, ruoli/scope, fonti, segreti, pagina e ACL. PostgreSQL46 PASS; HTTP91 e browser16/14 PASS. Lo schema di prova usa ora il corpo storico esatto della vecchia RPC con sorgente incarichi controllata. La fonte commerciale simulata è restrittiva come confermato dai metadata live, non un OR permissivo aggirabile dalla policy browser. Full-history/TypeScript del checkpoint200000 ancora da concludere. Rimangono aperti scritture raw, foto/storage, misurazioni, rapportini e gli altri contratti: nessuna readiness anticipata.


## Conferme foto e superfici storage ancora aperte

Avanzamento richiede ora una riga di risposta per il PATCH delle foto: zero righe non equivalgono a una rimozione o un collegamento riuscito. UI di errore mantiene la foto/frame e non annuncia successo; browser reale con RLS locale verifica prima406/nessuna mutazione e poi200/mutazione autorizzata. Nessun upload effettuato dal test. Il comando foto atomico, la concorrenza fra elenchi e la verifica dei file non sono ancora implementati.

Audit sorgenti: foto fasi usano campo-rapportini/{company}/{order}/fasi/{phase}/..., i rapportini usano i propri riferimenti/coda e gli altri rullini hanno percorsi distinti. Le policy globali commercial_storage_select/insert/update/delete sono restrittive e richiamano commercial_storage_access. Non aggiungere una sola policy permissiva per fingere risolta una concessione positiva, né modificare la routine globale dell'altra chat. order_work_phases non risulta fra le sorgenti del registro storage storico; i22 trigger di fase/figlio riletti non includono il registro storage. Non attribuire a quel trigger una causa non provata.

Il resolver client accetta già riferimenti nudi bucket/path e indirizzi storage storici. La firma/cache dei file è una superficie indipendente da controllare per attore/scope e scadenza; il solo aggiornamento di foto_urls non certifica upload, consultazione o revoca di un link già firmato. Readiness5.6 resta false.

## Preflight assegnazione e viste protette (210000 locale)

Il controllo precedente hasRapportinoAssignment era collegato a loadCampoAssignments: con190000/200000 il diniego della lettura5.1 poteva quindi impedire un invio che le regole del rapportino permettono. Ora usa una verifica autonoma dell'assegnazione autenticata, con booleano e soli tre identificativi di contesto. Mai header, cliente, dati economici o parametri attore. RLS/guardie del salvataggio restano obbligatorie: il booleano non è un permesso di invio. Regole fase2/3 esplicite usano il fatto corrente della stessa guardia17; la sola regola5.1 non riscrive l'assegnazione storica. Nuova migrazione non applicata, nessuna readiness.

Il ramo ereditato190000 legge le stesse viste protette imposte dal fetch client precedente. Test browser ora importa le vere funzioni di routing delle richieste; il mittente passa su campo_rapportini_visibili.95 HTTP e23+14 browser PASS, incluso salvataggio/ricevuta dopo diniego elenco, conservazione bozza rifiutata e nessun reinvio automatico; fixture controllata, non certificazione delle policy native complete. La nuova prova full-history con trigger e view originali deve ancora passare. TypeScript completo in corso. Gli altri percorsi rapportino/approvazione, registro quantità, presenze, foto/storage e servizi restano da chiudere.

Il replay6747+74 del535c36ec9 conferma anche la bozza nativa e la sua ricevuta dopo diniego elenco; TypeScript completo dello stesso checkpoint è PASS zero. Questo chiude la specifica dipendenza del preflight, non l'intero contratto di invio/approvazione.

220000 raccorda il titolo di Avanzamento con una whitelist4 campi e batch≤1000 ID. Il controllo browser falliva prima mostrando Cantiere, senza il codice già autorizzato; dopo il raccordo passa con QA-CAMPO e CRM ancora riservato. L'eredità legge orders_visibili e non richiede un incarico nuovo al personale d'ufficio; il ramo positivo verifica solo le proprie assegnazioni correnti. Client rifiuta duplicati/campi extra/righe fuori lista/errori delle pagine successive.594 test/34 file,46 nativi,99 HTTP e24+14 browser PASS; nuovo TypeScript e replay ancora necessari. Nessuna readiness anticipata.

## Stato: aggiornamenti diretti (230000 non applicata)

Riprodotto prima del fix: comando4 negato, UPDATE fisico della stessa fase ancora accettato. Guardie UPDATE di fase/sottofase verificano ora letture2/3, stato4, riapertura7 e coordinamento8. Restano restrittive: non aprono sorgenti, non concedono scritture, non sostituiscono le guardie native. Il campo foto non viene classificato come modifica di stato; UPDATE OF registra invece un esplicito intento di stato anche se il valore è invariato. L'autorità d'ufficio che già permette modifiche è un'alternativa indipendente da Campo; sola lettura d'ufficio non concede quell'eccezione. Questo rapporto fra permessi va rappresentato nell'editor degli effetti, non nascosto dal singolo interruttore Campo.

Snapshot/fatti una volta per istruzione esterna, frame annidati owner-only e cancellati alla fine o dal rollback. Non basare una concessione su ruolo owner, header/GUC o profondità del trigger. Celle di contesto sono backend/transazione/attore/relazione specifiche. Permessi aziendali bloccati per la durata della scrittura e riletti dopo l'attesa; fatti delle assegnazioni condivisi nel medesimo statement. I comandi di stato16 conservano il recheck dopo il lock di riga.

51 SQL dedicati (incluso baseline pre-fix e ricalcolo nativo),610 test complessivi,58 PostgreSQL,101 HTTP e25+14 browser PASS. Performance nativa controllata:200 modifiche e200 callback annidate, una fonte inizializzata; nessuna fonte/snapshot per invariati. La callback di questo benchmark è sintetica per misurare il riuso; il replay completo mantiene tutte le vere callback e deve ancora passare sulla230000. Nuovo TypeScript in corso. Restano aperti registro quantitativo5, foto/storage6, servizi, provider/UI e gli altri contratti; nessuna readiness promossa.

Conferma successiva: CI47360091774 su28f135c0d completa, tutti16 gruppi ordinari e replay6749+74 PASS. Access si ferma soltanto al gate6/402. Nessun apply/deploy.

## Foto: aggiornamenti atomici con autorità ereditata (10010000, non applicata)

Il browser inviava foto_urls intero, calcolato dall'ultimo caricamento della pagina: due aggiunte o una rimozione contemporanea potevano perdere il lavoro dell'altra sessione. Ora il comando invoker riceve esclusivamente ID fase, aggiunte e rimozioni; blocca la riga, legge l'elenco corrente e applica il delta. Deduplica le aggiunte ripetute e mantiene ordine/riferimenti non rimossi. Una conferma minima con ID/conteggi deve arrivare dal server; dinieghi, timeout o endpoint assente non producono fallback su un UPDATE grezzo né reinvii automatici.

Nessuna nuova autorità: native RLS, SELECT/UPDATE e tutti i trigger rimangono in esecuzione come chiamante. Nessuna modifica alle policy Storage o ai predicati commerciali. Non è ancora il contratto positivo foto6: letture assegnate proprietarie, riferimenti, upload e revoche dei link vanno chiusi prima della readiness, rimasta false. Il comando conserva il normale percorso d'ufficio e non legge dati del personale/importi.

PostgreSQL17:70 controlli PASS, di cui12 nuovi per due sessioni realmente concorrenti, append/remove senza perdita, ripetizioni e revoca effettiva del vecchio diritto durante attesa. La revoca usa la modalità dettagliata: nel regime precedente il normalizzatore riabilita correttamente la modifica derivata dalla visualizzazione. L'attore di questa prova è sintetico e separato dagli altri casi, così il suo numero di revisione non interferisce con i salvataggi CAS. HTTP101, browser25 Campo+14 workspace PASS; il browser ufficiale verifica diniego/riferimento conservato e rimozione autorizzata attraverso la RPC. Upload Storage non simulato come certificato. TypeScript completo locale zero, lint zero. Replay completo del nuovo comando ancora necessario.

## Audit della quantità: problema precedente agli override ancora aperto

6 prove isolate usano i corpi nativi con impronte confrontate ai metadata live letti in sola lettura: invoker04aca11e1feb6c2dc743ec218d555d23 e registrar432524712137b618bfce0dfa258933db. La variante invoker omette soltanto due commenti editoriali rispetto alla sorgente storica; hash e differenza sono verificati. L'originale SECDEF salva una dichiarazione autorizzata nel dominio minimo; la copia invoker fallisce42501 su avanzamento_apri_fase, oppure su avanzamento_registra quando esiste un movimento. Un payload vuoto può riuscire e non certifica la scrittura. Nessun override o helper commerciale sostitutivo entra nella prova.

È una riproduzione della compatibilità corpo/ACL, con controllo nativo di accesso sintetico: non certifica il dispatcher, tutte le RLS/trigger reali o un caso utente online. Necessari scenario nel replay completo e adattatore della sola operazione, coordinato con la chat commerciale. Non concedere EXECUTE sugli helper privati e non trasformare lettori globali in definer. Nessuna correzione quantità applicata o binding5 promosso.

Bozza10020000 aggiunta dopo la riproduzione. Solo il clone invoker di salva delega al comando di dominio; il dispatcher pubblico, resolver, corpo raw e ACL originali sono verificati e invariati. Controlli di identità/appartenenza/diritto nativo/sorgente prima e dopo lock limitati ai riferimenti effettivi dell'ordine. Documento salvato bloccato prima delle lavorazioni, stessa commessa/azienda/bozza e origine coerente anche quando il payload tenta un tipo diverso. Nessun campo di identità nel payload. Body nativo copiato owner-only, nessun grant dei helper alle API.

22 controlli unitari PASS, compresa la dichiarazione dall'origine rendiconto del vero editor, figli quantitativi, modalità fissata, zero/sostituzione, documento confermato/tipo alterato e rollback.627/35 del gruppo ufficiale access PASS. Resta obbligatoria la nuova prova full-history con l'originale ripristinato soltanto sotto savepoint, e la concorrenza nativa. Il reader della griglia è un percorso distinto: metadata confermano che il clone invoker chiama sottofase_quantita_totale, tuttora owner-only. Non è stato ancora provato il caso della base NULL; non dichiarare una correzione E2E della griglia. Nessuna readiness o produzione modificata.

Verifica successiva10020000: CI47379304527 su945652803 passa tutti16 gruppi ordinari, tipo zero e replay6751+74. La dichiarazione è ora provata con tutti i trigger reali; il gate6/402 continua a impedire la pubblicazione incompleta.

10030000 chiude in bozza la specifica lettura della base NULL. Errore42501 riprodotto prima del raccordo; la nuova funzione privata restituisce solo il numero, verifica il chiamante e l'autorità nativa e rispetta la lettura Campo quando manca l'alternativa autonoma d'ufficio. Non concede modifica a chi è in sola lettura e non apre il helper originale. Cambio finito di una chiamata nel clone invoker del lettore: nessuna modifica a factory/resolver/dispatcher/raw/ACL.29 unitari e33 PostgreSQL PASS, con quattro concorrenze del comando di salvataggio;634/35 del gruppo access PASS. Il replay completo è esteso alla base non congelata, fonte privata e sola lettura, ancora da eseguire sul nuovo checkpoint. Permessi commerciali differenziati, contratto positivo5, foto/storage6 e rapportini rimangono aperti.
