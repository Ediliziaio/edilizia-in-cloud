# Stato verificabile dell’implementazione

Implementazione incompleta, soltanto locale. Nessun apply, push o deploy di questo lavoro.

La registrazione di 402 attività non dimostra l’enforcement di 402 attività. Il registro `shared/authorization/resource-contracts.json` certifica al momento il solo contratto Sedi (6 azioni). Restano 396 attività senza contratto completo: `scripts/authorization/coverage.mjs --release` deve e attualmente fa fallire il gate di pubblicazione. Non rimuovere o aggirare questo gate per far passare la CI.

## Già implementato e collaudato localmente

- Metadati nullable senza backfill, compatibilità del mapper effettivo con 120 configurazioni/250 righe precedentemente rilevate, persistenza atomica CAS e audit.
- Snapshot fidato con contesti multi-azienda, commercialista e piattaforma; decisioni su proprietà, assegnazioni e ramo HR distinte.
- Deleghe amministrative su collaboratori diretti, ramo o selezione di discendenti; massimo ambito dati separato dai destinatari. Nessuna promozione da solo organigramma, subdelega o riscrittura automatica dei diritti precedenti alla revoca.
- Proiezione dei soli permessi per il workspace: nessun campo di sicurezza account. Il delegato riceve solo le proprie attività delegabili anche dopo un salvataggio; il server conserva i dinieghi nascosti.
- Pagina delegata con roster HR minimo, separata dalla scheda completa delle persone; collegamento contestuale nelle impostazioni solo quando il server conferma una delega attiva.
- Pagina ufficiale nuova con gruppi, email operative/caselle/campagne, ricerca, modifiche multiple, annullamento, confronto e protezione bozze. Le attività senza contratto restano indisponibili al salvataggio.
- Sedi: comandi semantici atomici, identità verificata per edge/service, RLS diretta restrittiva, risposta senza dati nascosti, conferma client obbligatoria e cache di lettura separata. Il nuovo permesso non concede Persone/Utenti. Limiti piano, nomi duplicati e collegamenti mantengono le regole precedenti.
- Dati economici, limiti e modelli sono nella stessa bozza e nello stesso salvataggio CAS delle attività, con annullamento condiviso. L’editor dei ruoli resta protetto fino all’aggiornamento della sua sorgente dopo il salvataggio; nessun refreshAuth o rimontaggio della pagina.
- Il trigger storico di normalizzazione è usato nelle fixture reali, senza eseguirne il vecchio backfill. La migrazione 060000 riconosce l’hash precedente e inserisce soltanto l’uscita per modifiche dei soli nuovi metadati: ACL/invoker invariati, INSERT e vere modifiche generali mantengono il comportamento precedente. Provate tutte le 120 forme anonimizzate dopo un vero salvataggio SQL.
- Alla prima concessione su un account senza riga, tutti i can_* partono da false; le scelte esplicite vengono poi applicate. `must_change_password` nasce false come nella precedente semantica di riga assente del login, senza aggiornare quel flag su righe esistenti o accettarlo nel payload. La fixture usa ora il vero default DB true per rilevare questa regressione.
- Le regole operative salvate non vengono cancellate dopo una promozione ad amministratore: lo snapshot eredita i poteri amministrativi nell’azienda corretta. La demozione riapplica le regole conservate. Nessun nuovo accesso quando il predicato di dominio/legacy lo nega.
- La lettura comune a rapportino e dettaglio commessa passa dal nuovo endpoint minimale 070000. Il ramo ereditato conserva la RLS precedente; il ramo positivo restituisce soltanto 5 campi operativi delle fasi effettivamente assegnate. 11 test SQL, 8 client e 9 HTTP aggiunti; in HTTP la readiness è attivata solo dentro la fixture sintetica e ripristinata false. Il contratto Campo rimane incompleto e non pubblicabile.
- Il contesto privato delle assegnazioni (050000) distingue commessa, fase, squadra, ditta, incarico continuativo e programmazione pubblicata, con 26 casi di prova. Non concede ancora accesso e non rende ready le attività Campo: restano da chiudere proiezioni, RPC, RLS, rapportini e offline.

## Evidenze dell’ultimo checkpoint

- 230 test in 19 file: PASS (`test-checkpoint-3.log`). Altri controlli dei contratti legacy server: 85 test PASS, in parte sovrapposti; non sommare i conteggi.
- PostgreSQL 17 nativo: 26 verifiche PASS, inclusi conflitti CAS, revoca durante attesa, doppia creazione concorrente, RLS effettiva, ACL e composizione con il trigger storico (`test-nativo-checkpoint-2.log`).
- Confronto locale RLS su 201 sedi sintetiche: stesso numero di righe; ultima misura 1,709 ms precedente / 2,020 ms nuovo; 3 initplan eseguiti al massimo una volta. È una misura locale, non una previsione di latenza produzione.
- PostgREST 16.6 reale su PostgreSQL isolato: 33 verifiche HTTP PASS (`test-http-field-reads-v1.log`), incluse identità JWT, privacy delle risposte, tenant, transizioni di ruolo, prima concessione senza effetti collaterali, quota 403, risorsa assente 404 e conflitto CAS 409. Il test ha rilevato che SQLSTATE 40001 diventava HTTP 500: le nuove RPC usano PT409 per il conflitto applicativo. Nessuna vecchia routine di produzione cambiata.
- Browser locale: 18 verifiche PASS (`browser-workspace-v4.log`), nessuna eccezione JS o richiesta esterna, nessun overflow a 375/768/1600 px, costi derivati conservati e salvataggio senza rimontare la pagina. Tutti i dati e i salvataggi del browser sono sintetici/in memoria.
- Deno check delle due edge modificate: PASS. Lint mirato dei nuovi moduli: PASS; resta l’avviso FastRefresh del provider (non un errore).
- TypeScript completo PASS, zero errori (`typecheck-after-rebase-field-v1.log`). La prima corsa aveva rilevato solo un array vuoto senza annotazione nella nuova fixture Campo, corretto. Main 28899e715 integrata con rebase; servirà una nuova conferma sul commit finale.
- Build completa PASS dopo il rebase (`build-after-rebase-field.log`), limite per-comando di 10 GiB. La raccolta delle metriche processi di questa corsa non è riuscita: non usarla come misura RSS. La precedente corsa riuscita aveva un picco RSS circa 8,72 GiB (`build-integrated-v2.log`). La prima esecuzione aveva superato il limite locale di 8 GiB; il tentativo riuscito ha usato il limite per-comando di 10 GiB previsto dal runner su un computer con 24 GiB. Nessuna impostazione di produzione/CI o default del repository modificata.

## Ancora necessario prima di pubblicare

- Completare i contratti server/UI per tutti gli altri moduli, proiezioni, file/storage, RPC ed edge. Caselle private e outbox devono mantenere privacy della fonte e attribuzione dell’attore anche nei lavori automatici.
- Collegare i controlli legacy/economici/modelli alla nuova pagina e verificare tutte le dipendenze operative, inclusi i percorsi minimi del cliente e le fasi dei rapportini.
- Completare la matrice PostgREST degli altri moduli, unire browser e server reale in un’unica prova, eseguire il replay completo delle migrazioni e le regressioni dei flussi trasversali. Il browser locale attuale usa ancora API sintetiche; non confondere queste prove distinte con un E2E completo.
- Rileggere la baseline di tutte le aziende prima del rilascio, incluso il caso Federica/Vulcano, e confrontare capacità/ambiti effettivi prima/dopo. Non dedurre questo controllo dai soli mock.
- Build, TypeScript, lint e CI verdi sull’esatto commit da pubblicare; controllo collisioni delle versioni e rollout coordinato dei soli file verificati. Niente db push globale.

Gli output locali stanno in `/Users/andriciuc/outputs/implementazione-permessi-20261203`. Le migrazioni non sono state applicate. Le chat account e commerciali lavorano su perimetri distinti.
