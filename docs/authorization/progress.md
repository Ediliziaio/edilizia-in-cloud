# Stato verificabile dell’implementazione

Implementazione incompleta. Candidato 344742ad8 pubblicato sul solo ramo di lavoro per CI isolata; nessun apply, modifica main o deploy di questo lavoro.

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

- 259 test in 19 file: PASS (`test-checkpoint-4-v2.log`). Altri controlli dei contratti legacy server: 85 test PASS, in parte sovrapposti; non sommare i conteggi.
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
- Completare la matrice PostgREST degli altri moduli, unire browser e server reale in un’unica prova, eseguire il replay completo delle migrazioni e le regressioni dei flussi trasversali. Il browser locale attuale usa ancora API sintetiche; non confondere queste prove distinte con un E2E completo.
- Rileggere la baseline di tutte le aziende prima del rilascio, incluso il caso Federica/Vulcano, e confrontare capacità/ambiti effettivi prima/dopo. Non dedurre questo controllo dai soli mock.
- Build, TypeScript, lint e CI verdi sull’esatto commit da pubblicare; controllo collisioni delle versioni e rollout coordinato dei soli file verificati. Niente db push globale.

Gli output locali stanno in `/Users/andriciuc/outputs/implementazione-permessi-20261203`. Le migrazioni non sono state applicate online. Le chat account e commerciali lavorano su perimetri distinti.

## CI del candidato 344742ad8 e aggiunte locali successive

Run 47260500319, workflow_dispatch sul solo ramo codex/permessi-completi-20261203. Entrambi i deploy richiedono ref main e sono esclusi. La ricostruzione offline è PASS: 6.728 migrazioni applicative e 74 fondazioni storage, rete none, esecuzione cron false. Anche TypeScript, build, privacy commerciale PostgreSQL e numerosi gruppi trasversali sono verdi. Il run non è integralmente verde: il gate access fallisce intenzionalmente alla copertura 6/402; core ha rilevato la nuova rotta permessi-team fuori dalla classificazione dei piani e tre test del layout privi di QueryClientProvider. Correzione locale: rotta classificata insieme a persone/utenti, fixture con provider come l’applicazione. Tutti i 1.029 test del primo gruppo core passano dopo il fix (`test-critical-core-after-plan-fix.log`). Non attribuire al run precedente l’esito di questa correzione non ancora pubblicata.

La 090000 aggiunge soltanto un primitivo privato set-based per elenchi operativi. Nessuna riscrittura del vecchio primitivo o attivazione di nuovi accessi. Tutti i precedenti casi singoli sono confrontati con il nuovo risultato: 28 test PASS, inclusi isolamento tra commesse, input vuoti/null/duplicati e tenant diversi. PostgreSQL nativo ora verifica 30 condizioni; su 200 commesse sintetiche, risultati identici al singolo, circa 2,055 ms nel piano locale e contesti actor_scope/scoped_order/people inizializzati una volta. Questo non è un benchmark di produzione. La 090000 e il fix dei piani non fanno parte del replay del candidato 344742ad8: necessitano della prossima CI prima del rilascio.
