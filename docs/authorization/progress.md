# Stato verificabile dell’implementazione

Implementazione incompleta. Candidato 357b7fe29 pubblicato sul solo ramo di lavoro per CI isolata; nessun apply, modifica main o deploy di questo lavoro.

La registrazione di 402 attività non dimostra l’enforcement di 402 attività. Il registro `shared/authorization/resource-contracts.json` certifica al momento il solo contratto Sedi (6 azioni). Restano 396 attività senza contratto completo: `scripts/authorization/coverage.mjs --release` deve e attualmente fa fallire il gate di pubblicazione. Non rimuovere o aggirare questo gate per far passare la CI.

## Già implementato e collaudato localmente

- Metadati nullable senza backfill, compatibilità del mapper effettivo con 120 configurazioni/250 righe precedentemente rilevate, persistenza atomica CAS e audit.
- Snapshot fidato con contesti multi-azienda, commercialista e piattaforma; decisioni su proprietà, assegnazioni e ramo HR distinte.
- Deleghe amministrative su collaboratori diretti, ramo o selezione di discendenti; massimo ambito dati separato dai destinatari. Nessuna promozione da solo organigramma, subdelega o riscrittura automatica dei diritti precedenti alla revoca.
- Proiezione dei soli permessi per il workspace: nessun campo di sicurezza account. Il delegato riceve solo le proprie attività delegabili anche dopo un salvataggio; il server conserva i dinieghi nascosti.
- Pagina delegata con roster HR minimo, separata dalla scheda completa delle persone; collegamento contestuale nelle impostazioni solo quando il server conferma una delega attiva.
- Pagina ufficiale nuova con gruppi, email operative/caselle/campagne, ricerca, modifiche multiple, annullamento, confronto e protezione bozze. Le attività senza contratto restano indisponibili al salvataggio.
- Sedi: comandi semantici atomici, identità verificata per edge/service, RLS diretta restrittiva, risposta senza dati nascosti, conferma client obbligatoria e cache di lettura separata. Il nuovo permesso non concede Persone/Utenti. Limiti piano, nomi duplicati e collegamenti mantengono le regole precedenti.
- Aree aziendali, dati economici, limiti e modelli sono nella stessa bozza e nello stesso salvataggio CAS delle attività, con annullamento condiviso. L’editor dei ruoli resta protetto fino all’aggiornamento della sua sorgente dopo il salvataggio; nessun refreshAuth o rimontaggio della pagina.
- Il trigger storico di normalizzazione è usato nelle fixture reali, senza eseguirne il vecchio backfill. La migrazione 060000 riconosce l’hash precedente e inserisce soltanto l’uscita per modifiche dei soli nuovi metadati: ACL/invoker invariati, INSERT e vere modifiche generali mantengono il comportamento precedente. Provate tutte le 120 forme anonimizzate dopo un vero salvataggio SQL.
- Alla prima concessione su un account senza riga, tutti i can_* partono da false; le scelte esplicite vengono poi applicate. `must_change_password` nasce false come nella precedente semantica di riga assente del login, senza aggiornare quel flag su righe esistenti o accettarlo nel payload. La fixture usa ora il vero default DB true per rilevare questa regressione.
- Le regole operative salvate non vengono cancellate dopo una promozione ad amministratore: lo snapshot eredita i poteri amministrativi nell’azienda corretta. La demozione riapplica le regole conservate. Nessun nuovo accesso quando il predicato di dominio/legacy lo nega.
- Le letture comuni a rapportino e dettaglio commessa passano dalle proiezioni 070000/080000 per fasi, sottofasi e quantità. Le due autorizzazioni di lettura restano indipendenti. La lettura delle fasi passa dal nuovo endpoint minimale 070000. Il ramo ereditato conserva la RLS precedente; il ramo positivo restituisce soltanto 5 campi operativi delle fasi effettivamente assegnate. 11 test SQL, 8 client e 9 HTTP aggiunti; in HTTP la readiness è attivata solo dentro la fixture sintetica e ripristinata false. Il contratto Campo rimane incompleto e non pubblicabile.
- Il contesto privato delle assegnazioni (050000) distingue commessa, fase, squadra, ditta, incarico continuativo e programmazione pubblicata, con 26 casi di prova. Non concede ancora accesso e non rende ready le attività Campo: restano da chiudere proiezioni, RPC, RLS, rapportini e offline.

## Evidenze dell’ultimo checkpoint

- 267 test in 20 file: PASS (`test-checkpoint-6.log`). Altri controlli dei contratti legacy server: 85 test PASS, in parte sovrapposti; non sommare i conteggi.
- PostgreSQL 17 nativo: 26 verifiche PASS, inclusi conflitti CAS, revoca durante attesa, doppia creazione concorrente, RLS effettiva, ACL e composizione con il trigger storico (`test-nativo-children-areas-v1.log`).
- Confronto locale RLS su 201 sedi sintetiche: stesso numero di righe; ultima misura 1,771 ms precedente / 1,880 ms nuovo; 3 initplan eseguiti al massimo una volta. È una misura locale, non una previsione di latenza produzione.
- PostgREST 16.6 reale su PostgreSQL isolato: 42 verifiche HTTP PASS (`test-http-independent-children-v2.log`), incluse identità JWT, privacy delle risposte, tenant, transizioni di ruolo, prima concessione senza effetti collaterali, quota 403, risorsa assente 404 e conflitto CAS 409. Il test ha rilevato che SQLSTATE 40001 diventava HTTP 500: le nuove RPC usano PT409 per il conflitto applicativo. Nessuna vecchia routine di produzione cambiata.
- Browser locale: 20 verifiche PASS (`browser-workspace-v6.log`), nessuna eccezione JS o richiesta esterna, nessun overflow a 375/768/1600 px, costi derivati conservati e salvataggio senza rimontare la pagina. Tutti i dati e i salvataggi del browser sono sintetici/in memoria.
- Deno check delle due edge modificate: PASS. Lint mirato dei nuovi moduli: PASS; resta l’avviso FastRefresh del provider (non un errore).
- TypeScript completo PASS, zero errori (`typecheck-field-children-areas-v1.log`). La prima corsa aveva rilevato solo un array vuoto senza annotazione nella nuova fixture Campo, corretto. Main 28899e715 integrata con rebase; servirà una nuova conferma sul commit finale.
- Build completa PASS, 61,4 secondi, picco RSS monitorato circa 9,14 GiB (`build-field-children-areas-v1.log`). Limite locale per-comando di 10 GiB; nessun default del repository, impostazione CI o risorsa di produzione modificata.

## Ancora necessario prima di pubblicare

- Completare i contratti server/UI per tutti gli altri moduli, proiezioni, file/storage, RPC ed edge. Caselle private e outbox devono mantenere privacy della fonte e attribuzione dell’attore anche nei lavori automatici.
- Completare filtri pipeline e tutte le dipendenze operative, inclusi i percorsi minimi del cliente e le fasi dei rapportini. Aree, controlli comuni e modelli condividono già salvataggio/confronto/annullamento; una selezione aree vuota blocca l’intera bozza e non si trasforma in tutte le aree.
- Completare la matrice PostgREST degli altri moduli, estendere la prova browser/server reale agli altri moduli, ripetere il replay completo delle migrazioni sull’esatto candidato finale e le regressioni dei flussi trasversali. Il collaudo visivo della scheda completa usa API sintetiche; un secondo driver collega il workspace e il client ufficiali a PostgreSQL/PostgREST reali locali con JWT sintetici. Non è un login Auth end-to-end di produzione.
- Rileggere la baseline di tutte le aziende prima del rilascio, incluso il caso Federica/Vulcano, e confrontare capacità/ambiti effettivi prima/dopo. Non dedurre questo controllo dai soli mock.
- Build, TypeScript, lint e CI verdi sull’esatto commit da pubblicare; controllo collisioni delle versioni e rollout coordinato dei soli file verificati. Niente db push globale.

Gli output locali stanno in `/Users/andriciuc/outputs/implementazione-permessi-20261203`. Le migrazioni non sono state applicate online. Le chat account e commerciali lavorano su perimetri distinti.

## CI del candidato 344742ad8 e aggiunte locali successive

Run 47260500319, workflow_dispatch sul solo ramo codex/permessi-completi-20261203. Entrambi i deploy richiedono ref main e sono esclusi. La ricostruzione offline è PASS: 6.728 migrazioni applicative e 74 fondazioni storage, rete none, esecuzione cron false. Anche TypeScript, build, privacy commerciale PostgreSQL e numerosi gruppi trasversali sono verdi. Il run non è integralmente verde: il gate access fallisce intenzionalmente alla copertura 6/402; core ha rilevato la nuova rotta permessi-team fuori dalla classificazione dei piani e tre test del layout privi di QueryClientProvider. Correzione locale: rotta classificata insieme a persone/utenti, fixture con provider come l’applicazione. Tutti i 1.029 test del primo gruppo core passano dopo il fix (`test-critical-core-after-plan-fix.log`). Non attribuire al run precedente l’esito di questa correzione non ancora pubblicata.

La 090000 aggiunge soltanto un primitivo privato set-based per elenchi operativi. Nessuna riscrittura del vecchio primitivo o attivazione di nuovi accessi. Tutti i precedenti casi singoli sono confrontati con il nuovo risultato: 28 test PASS, inclusi isolamento tra commesse, input vuoti/null/duplicati e tenant diversi. PostgreSQL nativo ora verifica 30 condizioni; su 200 commesse sintetiche, risultati identici al singolo, circa 2,055 ms nel piano locale e contesti actor_scope/scoped_order/people inizializzati una volta. Questo non è un benchmark di produzione. La 090000 e il fix dei piani non fanno parte del replay del candidato 344742ad8: necessitano della prossima CI prima del rilascio.

## Browser collegato al server e integrazioni di navigazione

Driver opzionale `scripts/authorization/verify-workspace-browser.mjs`, eseguito da PostgREST con EIC_AUTH_BROWSER_TEST=1. Componente AuthorizationWorkspace e client API ufficiali; identità, società, database e JWT sono esclusivamente sintetici/locali. Solo guscio Auth e traduzioni del contenitore sono sostituiti. Verifica del salvataggio SQL, confronto di tutti i campi ereditati, conflitto 409 fra due schede con errore visibile e bozza conservata, commit unico aree/attività e DOM del workspace mantenuto. Il driver chiude browser/server e rimuove i file temporanei che contengono credenziali sintetiche. Rete esterna vietata. Evidenza: `test-browser-real-http-v4.log`, 10 controlli browser aggiuntivi e 42 HTTP PASS. Non confondere questo test di autorizzazione con il flusso di autenticazione reale completo.

La prima CI ha inoltre trovato 12 errori nel gruppo worksite: 11 fixture della testata prive del nuovo provider e censimento della nuova porta contestuale del team. Le fixture ora riproducono il provider dell’app e il censimento documenta il collegamento condizionale del layout, senza promuovere la pagina nei menu di utenti senza delega. Sei nuovi test verificano risposta server positiva/negativa, errore rete senza schermata bianca, nessuna query per amministratore o bootstrap incompleto, e separazione della cache quando cambia azienda. Integrazioni impostazioni: 43 test PASS (`test-settings-integrations-v3.log`); gruppo nuovo complessivo: 267 test/20 file PASS. Necessaria nuova CI del candidato con queste integrazioni.


## Seconda CI del candidato e raccordo dell’editor attuale

La CI 47265717732 del commit 357b7fe29 è terminata: tutti i 16 job ordinari di validazione PASS, compresi TypeScript completo, lint, build e gruppi funzionali precedentemente falliti. Il replay isolato verifica 6.729 migrazioni applicative e 74 fondazioni storage, senza rete e con cron disattivato. Rimane il solo blocco previsto di copertura 6/402 nel job access; aggregate fallito per quel gate, entrambi i deploy saltati. Non è una CI integralmente verde né un rilascio del nuovo sistema.

La bozza successiva aggiunge la 100000 (lettore Avanzamento ancora non ready), e ripristina nell’editor ufficiale i controlli individuali dei moduli già esistenti: ricerca e gruppi compatti, azioni speciali esplicite, nessuna abilitazione automatica di cancellazioni/approvazioni. Le scelte condividono bozza, annullamento, confronto, conflitto e salvataggio atomico delle attività. Nessun aggiornamento viene generato all’apertura.

Separare lettura e modifica conserva tutte le 115 capacità effettive su tutte le 120 forme anonimizzate. Il Controllo di Gestione già derivato viene conservato esplicitamente; il costo derivato dagli acquisti non diventa un consenso generale ai costi. Il confronto include gli effetti della sola lettura e dell’uscita dalla modalità dettagliata, distinguendo gli accessi già ereditati.

Il filtro pipeline usa soltanto id/nome con la RLS esistente e la società selezionata. I riferimenti non disponibili nel selettore nuovo vengono conservati, senza convertirli implicitamente in “tutte”. Un errore di caricamento non modifica il filtro né blocca modifiche indipendenti. Il vecchio selettore conserva la propria semantica nei percorsi precedenti. 313 test in 22 file PASS (`test-checkpoint-7-modules-pipelines.log`); dopo l’ultima precisazione del confronto è richiesta/verificata anche la suite dedicata. La suite dedicata dopo la precisazione del confronto è PASS (35 test/2 file). Il browser con client e server reali isolati passa 14 controlli, più 46 verifiche HTTP (`test-browser-real-http-v6.log`), compresa la conservazione dei diritti di modifica nel vero trigger SQL, la scelta pipeline e l’annullamento condiviso. L’anteprima dei componenti ufficiali passa nuovamente 20 controlli con tre larghezze e nessuna rete esterna (`browser-workspace-v7.log`). Il nuovo TypeScript completo è ancora in corso; non attribuirgli ancora un esito.

Il primo TypeScript completo della bozza ha rilevato quattro errori nuovi nei tipi del cursore e nelle fixture. Corretti con ricostruzione esplicita del cursore validato e tuple tipizzate, senza cast permissivi o modifica della soglia. Seconda esecuzione completa in corso.


## Terzo candidato: a2c7f72ea

CI 47271566525 completata. TypeScript completo, lint, build, gruppi worksite/economics, PostgreSQL privacy, scheduling e replay completo PASS. Il replay arriva alla 100000: 6.730 migrazioni applicative, 74 fondazioni storage, zero patch differite, network none, cron non eseguito. I test permission/UI, nativi e HTTP arrivano fino al gate intenzionale 6/402.

Core e OCR hanno fallito per la stessa unica frase nuova del selettore pipeline senza traduzione; nessun difetto OCR è stato rilevato. Aggiunte le otto traduzioni senza aumentare soglie o cambiare test: 66 test lingua/pipeline PASS (`test-pipeline-warning-translations.log`). La correzione necessita del prossimo candidato CI. Entrambi i deploy sono rimasti saltati.

Il controllo TypeScript del commit esatto a2c7f72ea in CI è PASS; il precedente processo locale aveva già letto la copia con il nome del cursore duplicato, successivamente corretto e verificato dal commit CI. I log locali falliti restano conservati come evidenza, senza attribuirli al commit finale. Dopo la correzione del tipo: 71 test client/read/baseline PASS (`test-type-fixes-checkpoint-7-v2.log`).

Ulteriore metadata RLS riletta in produzione con transazione READ ONLY e timeout 3s: la tabella fisica delle fasi contiene importo_venduto; il lettore operativo non deve concedere SELECT * per rendere visibili le lavorazioni. Le alternative ufficio (view/edit orders) e le regole Campo vanno conservate separatamente. Le nuove policy non devono trasformare una lettura lecita dell’ufficio in un diniego causato dal solo permesso Campo. Nessuna policy o routine live è stata modificata.


## Sottofasi di Avanzamento collegate al lettore paginato

Bozza locale 110000, nessun apply: la checklist usa soltanto le fasi mostrate e segue tutte le pagine. Errori o revoche durante la continuazione non lasciano una lista parziale utilizzabile. 325 test/22 file PASS, 36 SQL read PASS, 33 verifiche native PASS. Fixture locale di 4.000 figli: tre pagine autorizzate, un solo snapshot/contesto/assegnazioni per richiesta, confermato dai contatori PostgreSQL. HTTP/browser aggiornato e TypeScript sono in verifica finale della bozza. Copertura release ancora 6/402; non confondere queste letture con la chiusura dell’intero contratto Campo.


CI 47274237887 del candidato 74b60c286 terminata: tutti i 16 job ordinari PASS, inclusi core/OCR dopo le traduzioni, TypeScript, lint, build e replay fino alla 100000. Il solo gate di copertura 6/402 impedisce il rilascio; aggregate fallito per quel gate, due deploy saltati. La 110000 locale richiede un successivo replay. Il primo TypeScript della 110000 ha rilevato soltanto due tipi mancanti nelle fixture: resi espliciti il risultato nullable e l’array degli ID, senza toccare soglie. 47 test client/UI PASS dopo il fix; secondo TypeScript completo in corso.


Il controllo completo locale della 110000 è PASS zero (`typecheck-progress-children-v2.log`), con 52 HTTP e 14 browser PASS sulla copia definitiva. La rifinitura successiva distingue internamente assegnazione generale di lavoro e sola visibilità di coordinamento, senza attivare scritture o cambiare i cinque fatti precedenti. 354 test/26 file PASS e native 33 PASS; i controlli statici dei tre lettori Campo sono raccordati alle nuove facade e aggiunti alla CI. Le modifiche 050000/090000 sono a file di questa implementazione mai applicati, non a migrazioni live.


## RPC legacy delle fasi in verifica

120000 solo locale: adattamento mirato del frame pubblico campo_mie_fasi, con hash sorgente normalizzato, ACL e invoker invariati; ramo ereditato e servizio conservati. 360 test/26 file PASS, 42 test read, 57 HTTP, 14 browser e 34 verifiche native PASS. Nessuna readiness modificata. TypeScript completo ancora in corso e replay successivo necessario. Ramo remoto e4426f2ea in CI 47279100692; ultimi tre commit upstream di banca/WhatsApp da integrare dopo il checkpoint locale.


## Integrazione upstream e vecchia RPC delle quantità

Main bac443687 (banca/WhatsApp) integrata soltanto nel candidato e0e11008b. Conservate le traduzioni di entrambe le modifiche, senza sovrascrivere routine di altre chat. CI 47281347115 terminata: tutti i 16 job ordinari PASS, compresi TypeScript completo, lint, build e replay di 6.733 migrazioni applicative più 74 fondazioni storage, zero patch differite, nessuna rete/cron. Il gate di copertura 6/402 rimane l'unico errore previsto del gruppo access; aggregate fallito per quel gate, entrambi i deploy saltati. Anche il controllo TypeScript locale precedente della 120000 è PASS zero.

Nuova 130000, mai applicata: adattatore finito della sola campo_quantita_sottofasi. Il dispatcher resta invoker, ACL e ramo ereditato invariati; la concessione esplicita segue le assegnazioni e i divieti del padre/figlio, mentre una regola solo sul padre conserva la RLS originale dei figli. Il contesto privato 080000 ora verifica il padre anche per chiamate dirette ai due helper positivi pubblici: prima il raccordo era nella sola facade, lasciando scoperto quel percorso diretto.

49 test SQL read PASS, 357 test/25 file del gruppo permessi PASS; il test pipeline è verificato a parte. PostgreSQL nativo 34 controlli PASS; API reale 64 controlli HTTP e browser reale 14 PASS (`test-http-browser-quantity-rpc-v2.log`). Il primo confronto HTTP falliva per l'ordine delle chiavi JSON, non per i valori: corretto confrontando ID/quantità/unità e documentato nel log v1. Lint mirato zero. La 130000 richiede ancora il replay completo; nessuna readiness anticipata, nessun accesso/dato live modificato.


## Quantità verificate in CI e ruolo operativo locale

CI 47284685768 su 1d0258521 terminata: 16 job ordinari PASS, TypeScript/lint/build e replay fino alla 130000 (6.734 migrazioni applicative + 74 storage, network none, cron non eseguito). Copertura intenzionale 6/402 ancora blocca access/aggregate, entrambi i deploy saltati.

140000 locale chiude il vecchio nome campo_mio_ruolo per le regole operative esplicite, mantenendo eredità/ACL/invoker. Raccordo dei ruoli manuali, squadra, continuativi e giornalieri; responsabile senza login conservato nel conteggio, nessuna autorità operativa derivata dal solo organigramma. Il rapportino rifiuta flag incompleti con il parser esistente e conserva l'errore/riprova. 379 test/26 file PASS, 173 regressioni mirate/7 file PASS, 69 HTTP + 14 browser e 34 native PASS. Lint zero errori, un warning preesistente nel rapportino documentato. Non è completato il contratto Campo; nessuna readiness attivata e nessun dato/permissi reali aggiornato.


## Continuazione delle fasi di Avanzamento

Il checkpoint 993ac5062 ha superato tutti i 16 job ordinari della CI 47288455222: TypeScript, lint, build e replay fino alla 140000 (6.735 migrazioni + 74 storage). Restano il solo gate intenzionale 6/402, aggregate conseguente e i due deploy saltati.

La bozza successiva completa la continuazione della prima pagina delle fasi con useInfiniteQuery e cache distinta per il nuovo formato. Le righe già visualizzate restano durante la lettura; un errore successivo lascia un avviso riprovabile e impedisce spunte su dati parziali. Controlli su ordine/cursore/duplicati e pagina successiva vuota per revoca. Le sottofasi dei genitori mostrati vengono lette in batch sequenziali di massimo 1.000 ID, senza una query per riga; un errore nel batch successivo non restituisce la checklist parziale. Nuovo comando tradotto nelle 10 lingue Campo.

388 test/26 file PASS; 135 test/5 file per continuazione, checklist e coerenza cache PASS; 91 test/5 file per flussi e lingue PASS (sovrapposti). Lint mirato zero. TypeScript completo locale PASS zero (`typecheck-phase-pagination-v1.log`). Nessun cambiamento SQL aggiuntivo o readiness. Origin/main ha ricevuto nel frattempo otto commit su banca/scadenze/pagamenti: l'integrazione successiva richiede nuovo replay e CI, senza attribuire a questa copia gli esiti di quella unita.


## Letture fisiche Campo e verifica dell'insieme aggiornato

Main 1d713621e integrata nel solo candidato efd5b3f98, conflitti limitati a otto dizionari risolti conservando entrambi i blocchi e verificando assenza di chiavi sovrapposte. 37 test di raccordo banca/scadenze/lingue PASS. CI 47293524491 terminata: 16 job ordinari PASS, TypeScript/lint/build e replay di 6.740 migrazioni applicative più 74 storage. Rimane il solo gate intenzionale 6/402 nel job access, aggregate conseguente e deploy saltati.

Nuova 150000 locale: policy SELECT restrittive per le vecchie letture dirette di fasi/figli, senza concedere raw access e conservando RLS nativa e alternative indipendenti dell'ufficio. 69 test read SQL PASS, 396 test/26 file PASS, 72 HTTP +14 browser PASS, native37 PASS con 201 candidate e 4.000 figli. I contatori provano inizializzazioni per richiesta/relazione e batch200, nessun snapshot/assegnazione aggiuntivo per i permessi invariati. Lint mirato zero. La 150000 necessita di successiva ricostruzione e TypeScript/CI; nessun apply, dati utenti o readiness modificati. Restano scritture, rapportini/offline, storage, email e gli altri contratti.
## Stato operativo e riapertura (160000, candidato isolato)

La CI 47297412557 della 150000 ha verificato il replay di 6.741 migrazioni applicative e 74 fondazioni storage. Quindici job ordinari sono PASS; TypeScript ha trovato due tipi mancanti nelle sole fixture SELECT. Correzione pubblicata nel candidato e71976ba5, senza cast permissivi. Il controllo completo locale della bozza successiva è PASS zero (`typecheck-state-commands-v1.log`); serve ancora la CI del nuovo commit esatto. Il gate di copertura resta intenzionalmente negativo, entrambi i deploy saltati.

La 160000 aggiunge soltanto i comandi delimitati di completamento/riapertura di fase e sottofase. Identità e timestamp provengono dal server; il payload contiene tipo, ID e stato richiesto. Gli invariati e i permessi di scrittura parzialmente ereditati attraversano il vero UPDATE come invoker, comprese RLS e guardie native. Il percorso owner è usato solo per tutte le autorizzazioni di mutazione esplicite, con appartenenza, assegnazioni, genitori, blocchi, sola lettura, readiness e regola aziendale nuovamente controllati. Nessun aggiornamento arbitrario o campo economico entra nel comando.

418 test in 26 file PASS; 83 casi SQL read/state PASS, 163 regressioni d'integrazione in cinque file PASS (conteggi sovrapposti). PostgreSQL17: 40 verifiche PASS, comprese due transazioni concorrenti per completamento/riapertura e revoca permesso mentre il comando aspetta il lock. HTTP: 76 PASS. Browser con componenti ufficiali e SQL/HTTP locali reali: 14 controlli workspace e 11 Campo PASS in due sessioni pulite (`test-http-browser-state-v12.log`, `v13.log`); lint finale zero (`lint-state-commands-final.log`).

Un errore intermittente del bootstrap di prova è stato conservato nei log v9/v11: SyntaxError all'offset dell'asserzione TypeScript nel file generato entry.tsx. Il driver ora genera entry.js privo di JSX/asserzioni TS, mantiene cache Vite isolate e continua a fallire per qualsiasi eccezione browser. Il prodotto non è stato modificato per aggirare quell'errore. I controlli Campo confermano salvataggio, attore/percentuale reali, diniego fresco con UI precedente, nuova autorizzazione senza login, chiamata diretta fuori assegnazione rifiutata, pagina montata e viewport mobile.

La fixture usa i corpi storici verificati delle guardie native e della coerenza figlio, con hash confrontati ai metadata live raccolti in sola lettura. Non comprende ancora l'intera catena dei 22 trigger live: il replay completo verifica l'installazione, ma non sostituisce la prova funzionale dell'intera catena. Restano aperti avanzamento percentuale, foto/storage, rapportini/offline e gli altri contratti. Readiness Campo e copertura release restano invariate: 6/402. Nessun apply o deploy.

CI 47307488841 del candidato bafb99726: replay di 6.742 migrazioni più 74 fondazioni PASS. Il primo gruppo access ha intercettato due conflitti strutturali del comando nuovo espressi come SQL40001, vietati dal contratto esistente perché attivano retry del gateway. Corretti nella 160000 mai applicata con PT409, senza eccezioni al test. 91 test in due file PASS e 41 controlli nativi PASS: nuova prova con due sessioni sposta il padre mentre il comando aspetta, conferma PT409 e nessuna mutazione dello stato. Esito finale degli altri job e nuova CI della correzione ancora necessari.

Nuovo scenario `action-permissions-field-chain.sql` aggiunto al runner di ricostruzione completa. Dati esclusivamente inventati, replica soltanto per semina, tutte le chiamate verificate con trigger/RLS ordinari e rollback finale. Comprende modifica ufficio ereditata prima/dopo metadata, fase assegnata con sorgente CRM riservata, completamento reale, attore e rollup, diniego riapertura, sottofase non assegnata rifiutata e riapertura consentita con rollup a zero. Non modifica helper di permessi né sostituisce callback native. In attesa dell'esecuzione CI sul candidato successivo: non dichiararlo PASS dai soli 12 test Python del runner.

CI 47310358104 conclusa su 58a5458b5: 15 job ordinari PASS, TypeScript completo e controllo dei conflitti corretti inclusi. Access arriva al solo gate previsto 6/402. La nuova prova funzionale sul replay completo fallisce con Commercial source scope denied: errore reale della catena ancora da risolvere, non ignorato. Entrambi i deploy saltati. Candidato 62a7a1e07 aggiunge soltanto diagnostica di SQLSTATE/routine, verificata anche come authenticated in PGlite senza stampare contesto SQL; run 47313066726 in corso.

Bozza 170000: guardia restrittiva dei riferimenti di fase/sottofase nei rapportini, comprese bozze offline, materiali e campi personalizzati. Nessuna nuova autorità di INSERT/UPDATE, nessuna modifica alle guardie commerciali globali. 28 test SQL PASS; checkpoint 446/27 PASS, 113 regressioni offline/rapportini PASS. HTTP 80 PASS e browser ufficiali 14 workspace +14 Campo PASS: il vero invio in coda respinto conserva la bozza in IndexedDB e non ritenta automaticamente. Lint zero. TypeScript/replay del candidato con 170000 ancora necessari; bindings non attivati.

Verifica nativa della copia con 170000: 41 PASS (`test-native-report-scope-v1.log`), contatori di snapshot/assegnazioni delle letture invariati. Nuova esecuzione dei 28 casi SQL dopo il ramo rapido per gli invariati PASS (`test-report-scope-final.log`). La prova browser usa anche il preflight assegnazioni ufficiale su tabelle/relazioni sintetiche reali, senza stub hasRapportinoAssignment; l'endpoint incarichi non presente nel laboratorio attraversa il fallback legacy previsto dal client. Non equivale a certificare tutte le fonti operative live.

Run 47313066726 concluso: 15 job ordinari PASS, incluso TypeScript completo. Access fallisce soltanto al gate previsto 6/402; replay funzionale fallisce per worker_complete con SQL42501 e catena identificata fino a private.commercial_scope_guard durante recompute_order_progress. Entrambi i deploy saltati. Candidato 41bc537cc conserva il checkpoint 170000; non è stato rilasciato.

180000 in bozza: raccordo ristretto del ricalcolo automatico dell'avanzamento sul solo trigger orders. Guardiano commerciale globale, resolver, ACL e policy RLS invariati. Contesto privato owner-only aperto/chiuso dal solo percorso interamente esplicito del comando Campo, delimitato da backend/transazione/attore/azienda/ordini e colonne percentuale/updated_at; generali same-company con ciclo/profondità verificati. 16 test SQL dedicati riproducono il problema originale e verificano correzione, isolamento e assenza di riuso. Checkpoint 462/28 PASS (`test-checkpoint-17-field-rollup.log`), nativo41 PASS, HTTP80 +browser14/14 PASS. Il replay con tutti i trigger/predicati reali resta necessario; TypeScript locale in corso. Nessun nuovo binding certificato e nessuna modifica produzione.

Il replay funzionale completo della 180000 è PASS sul commit 68d12d475, CI 47316868294: 6.744 migrazioni più 74 fondazioni storage, catena dei veri trigger/predicati, evento unico e contesto vuoto dopo l'operazione. TypeScript completo del commit esatto PASS; anche il compilatore locale della copia precedente al raccordo contratti termina con zero errori (`typecheck-field-rollup-v1.log`). Gli altri gate generali sono ancora da concludere, access si arresta soltanto sulla copertura incompleta 6/402. Nessun apply/deploy.

Fonte subappalto raccordata ai primitivi singolo/batch attraverso la catena di identità già usata dal client, con soli contratti attivi e link same-company/attivi. Nessun nuovo ruolo operativo o importo esposto. 11 test aggiuntivi, checkpoint 473/28 PASS, nativo41, HTTP80/browser14+14 PASS, lint zero. Main 1d713621e riletta da remoto e già integrata, nessun nuovo commit upstream al controllo. Il raccordo nei file 050000/090000 mai applicati richiede la CI successiva.


## Elenco operativo unificato (190000, candidato non applicato)

CI 47320717663 su d4a5d6929 conclusa: replay 6.744+74 e TypeScript PASS, quindici job ordinari PASS. Il job banca ha un solo errore UI nell'avviso movimenti simili: il medesimo file passa isolato locale17/17; nessuna modifica al codice bancario o al test, esito complessivo da ricontrollare nel prossimo run. Access si ferma soltanto al gate6/402, entrambi i deploy saltati.

190000 aggiunge una sola RPC invoker per unire le stesse fonti dell'elenco Campo: accessi diretti, dipendenti, contratti attivi attraverso l'anagrafica sicurezza, squadre esterne e proiezione nativa della programmazione. Nessuna RLS sorgente viene sostituita. Il ramo ereditato conserva anche i record materializzati prima visibili; il ramo esplicitamente assegnato verifica invece le fonti autorevoli correnti e restituisce soltanto16 campi operativi. Pagina limitata a200 nel client/1000 nel server, cursore su ID autorizzati, nessun attore passato dalla UI, nessun importo. Solo endpoint realmente assente consente il caricatore precedente durante un deploy scalato; timeout/diniego/payload incoerente non fanno ripartire letture più ampie.

534 test/31 file PASS (`test-checkpoint-19-field-sites.log`), incluse21 verifiche client,14 SQL e24 regressioni del vecchio caricatore. PostgreSQL17:46 controlli PASS;201 intestazioni in eredità,133 assegnazioni autorevoli esplicite su tre pagine, zero snapshot/discovery per gli invariati e uno per pagina esplicita. Prima pagina warm locale circa5,5ms, nessuna misura o carico produzione. HTTP86 PASS; browser14 workspace+16 Campo PASS, con client ufficiale che legge l'intestazione riservata in una RPC senza fanout alle vecchie tabelle (`test-http-browser-field-sites-v2.log`). Lint zero.

Il primo TypeScript completo ha rilevato10 annotazioni mancanti delle sole fixture client nullable; corrette con tipi espliciti, nessuna soglia cambiata, nuova compilazione in corso. Il replay funzionale completo della190000 resta necessario: aggiunti confronti ufficio prima/dopo metadata e intestazione assegnata con sorgente CRM privata nella fixture canonica. Nessuna readiness promossa. Restano da chiudere la vecchia RPC programmazione_miei_cantieri e le letture raw dell'ordine per gli override Campo: non dichiarare completa la risorsa dalla sola facade.
