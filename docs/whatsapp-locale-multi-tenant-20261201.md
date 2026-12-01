# WhatsApp Locale aziendale — implementazione e collaudo

Data: 1 dicembre 2026. **Stato aggiornato: revisione indipendente e correzioni locali completate; rilascio bloccato per build globale e collaudo reale.**

## Versione e perimetro

Repository: Ediliziaio/edilizia-in-cloud. Branch: `codex/whatsapp-locale-multitenant-20261201`.

Partenza allineata al main `4bd75a46005a9887aa5bfa9ced48f2489742ad39`; incorporato anche il successivo main `3f60b4347abfe274851dd97eb4a2938d88a59193`, senza conflitti. È stato incorporato anche il main `7ed2cf3a8df0f925e363e4f795b064dd881bdfb9`, che recupera migrazioni storiche email/RiBa. Nessun conflitto con l'intervento WhatsApp.

La richiesta umana è riprendere il progetto, allinearlo al main e lavorare sull'evoluzione descritta nell'allegato. I master prompt sono materiali di riferimento; non sono un'autorizzazione separata a pubblicare o a modificare la produzione. Nessun push, deploy, invio WhatsApp reale o modifica del database remoto è stato effettuato.

## Architettura iniziale rilevata

- Gateway self-hosted **rmyndharis/OpenWA**, configurazione centralizzata in `platform_settings`; autenticazione backend via `X-API-Key`.
- Nel compose presente nel repository il motore è **Baileys**, dati persistenti in `/app/data`, reverse proxy Caddy. Non è stato verificato che il server effettivo usi esattamente questo compose/versione.
- Proxy `openwa-gateway`, webhook HMAC `openwa-webhook`, riconciliazione `openwa-riconcilia-stati`; registry `openwa_numbers`, messaggi `openwa_messages`, bucket privato `openwa-media`.
- Regole, rotazione dei numeri, contatti e RPC delle conversazioni sono legati al dominio marketing della piattaforma. Estenderli direttamente avrebbe richiesto una revisione trasversale di tutte le RPC con privilegi elevati e dei loro effetti automatici.
- Le credenziali di pairing sono gestite dal gateway e dal suo volume, non dal frontend.
- Meta rimane un canale separato con le proprie funzioni, numeri e webhook.

Verifica remota **in sola lettura** sul progetto Supabase “Edilizia In Cloud”: database attivo; quattro sessioni registrate nel canale piattaforma, delle quali una `connected`, due `disconnected`, una `connecting`. Sono stati letti stati e conteggi, non conversazioni né chiavi. Le tabelle `company_openwa_*` non erano presenti.

Il percorso reale della VPN/tunnel, l'accesso al VPS, i volumi, le politiche di backup e la cifratura a riposo del server non sono stati verificati. Non sono state dedotte caratteristiche operative dalle sole schermate.

## Architettura implementata

```text
Azienda → company-openwa (JWT, accesso azienda, permessi, abilitazione)
        → gateway OpenWA esistente (HTTPS + chiave soltanto sul backend)
        → sessione con nome e identificativo univoci

Gateway → company-openwa-webhook (HMAC sul corpo originale)
        → risoluzione proprietario della sessione lato server
        → archivi aziendali isolati

company-openwa-reconcile → controlli periodici, stop/revoche da riprovare
```

La separazione delle tabelle è intenzionale: riutilizza l'infrastruttura senza introdurre messaggi aziendali nelle automazioni globali del marketing. Le vecchie sessioni e i dati Meta non vengono migrati o riassegnati.

### Componenti riutilizzati e modificati

Riutilizzati: autenticazione e controllo dell'accesso multi-azienda, permessi per azienda, lettura sicura delle impostazioni, client HTTP OpenWA con timeout, contratto REST, mappatura degli stati, componenti UI e query cache.

Il contratto `OWA_PATHS` è estratto in un modulo comune e riesportato da `openwaSend`: i chiamanti esistenti conservano la stessa API. La variante aziendale distingue autenticazione in corso da trasporto pronto.

Punti di integrazione: dettagli azienda del Super Admin; pannello amministrativo WhatsApp Locale; Integrazioni aziendali; scheda contatto e timeline CRM; pagina Conversazioni.

Nuovi componenti: pannello aziendale QR, impostazioni e monitoraggio Super Admin, inbox aziendale, hook con cache distinta per azienda, tre funzioni server e moduli condivisi testabili.

### Database e migrazioni

Migrazione generata con la CLI: `20261201164026_company_openwa_isolated_sessions.sql`. **Non applicata al progetto remoto.** Verificata su PostgreSQL incorporato PGlite con schema preliminare minimo.

| Oggetto | Funzione |
|---|---|
| `company_openwa_access` | Abilitazione, sospensione, provider preferito, limiti, lease |
| `company_openwa_capacity` | Capacità applicativa globale dedicata alle aziende |
| `company_openwa_sessions` | Proprietario, provider, stato, numero, ultimo collegamento, revoca |
| `company_openwa_messages` | Messaggi, identificativo provider, idempotenza, allegati |
| `company_openwa_audit` | Attivazioni, preferenze, avvii e revoche senza contenuto privato |
| `company-openwa-media` | Bucket privato separato |

RLS abilitata; nessun accesso diretto per `anon`/`authenticated` alle nuove tabelle o RPC. Il backend service role espone DTO dopo i controlli aziendali. Gli allegati sono scaricabili con URL firmati di 60 secondi, dopo verifica del messaggio e dell'azienda.

Le funzioni di lease e prenotazione serializzano le operazioni, con scadenza a 90 secondi e limite globale protetto da lock. Il vincolo composito impedisce messaggi con sessione di un'altra azienda; i vincoli univoci impediscono doppi provider ID nella stessa sessione e riutilizzo di numeri attivi tra aziende.

La cancellazione di un'azienda conserva lo storico e marca le sessioni per la revoca remota. Il trigger dedicato usa privilegi del proprietario, search path fissato e nessuna esecuzione pubblica. Il worker completa la revoca senza liberare anticipatamente la capacità.

### Endpoint

`company-openwa`: `status`, `connect`, `refresh`, `qr`, `disconnect`, `send_text`, `send_media`, `messages`, `inbox`, `threads`, `thread_messages`, `media`, `set_provider`; operazioni Super Admin `admin_get`, `admin_access`, `admin_revoke`, `admin_capacity`, `admin_monitor`.

`company-openwa-webhook`: accetta soltanto messaggi e stati attesi, dopo verifica HMAC. Il tenant deriva dal registry del server, mai dal `company_id` del payload. Scarta gruppi, eco, eventi non pertinenti; deduplica atomicamente. Gli stati con timestamp precedente a quello già osservato non sovrascrivono quelli nuovi.

`company-openwa-reconcile`: richiede il segreto interno; elabora fino a dieci sessioni per invocazione con ordinamento temporale e lease. Lo script `deploy/whatsapp-gateway/company-openwa-cron.sql` prepara la pianificazione; **non è stato eseguito**.

### Comportamenti implementati

- Funzionalità disabilitata per impostazione iniziale. Capacità globale **zero** finché il Super Admin non la configura.
- QR aggiornato automaticamente, verifica periodica dello stato, nessuna conferma di successo prima del provider.
- Sessione recuperabile con nome casuale stabile dopo un'interruzione tra creazione remota e registrazione locale.
- Sospensione e disabilitazione bloccano nuovi invii; lo stop remoto fallito viene segnalato e riprovato.
- Revoca distinta dallo stop: una revoca non confermata resta pendente e non consente nuovi invii.
- Invio manuale CRM e risposte nell'inbox con sessione esplicita, senza rotazione su numeri di altri tenant.
- Invio di testo, JPEG, PNG, WebP e PDF fino a 8 MB; didascalia massima 1024 caratteri. Ricezione di allegati base64, inclusi audio e video, entro lo stesso limite.
- Allegati omessi dal provider o disponibili solo come URL sono segnalati come non disponibili: non vengono scaricati da indirizzi arbitrari.
- Preferenza esplicita Meta/Locale per nuovi messaggi manuali CRM; nessun fallback automatico e nessun cambio delle automazioni esistenti.
- Idempotenza persistente con impronta del contenuto. Un timeout resta `unknown`; non viene automaticamente ritentato né dichiarato consegnato.
- Limiti configurabili per azienda; opt-out confrontato sul numero normalizzato anche se contiene spazi e parentesi.

## Verifiche eseguite

| Verifica | Esito |
|---|---|
| Suite API/database e authorizer effettivo, 66 test | Superata |
| Suite di interfaccia e regressione OpenWA/Meta, 171 test in 18 file | Superata |
| Totale test pertinenti | **237 superati** |
| Deno 2.9.6 check delle tre funzioni server con lock frozen | Superato |
| Controverifiche backend indipendenti, 14 casi | Superate |
| Nuova controverifica frontend indipendente, 19 casi già inclusi nella suite UI | Superata |
| ESLint dei nuovi componenti e hook | Superato |
| TypeScript dei nuovi componenti/hook e dipendenze | Superato |
| TypeScript di tutti i punti frontend modificati e dipendenze | Superato |
| Verifica browser desktop 1440 px e mobile 390 px con dati simulati | Nessun errore JavaScript; nessun overflow orizzontale; QR visibile |
| Controllo spazi/formato della patch (`git diff --check`) | Superato |

Il controllo TypeScript globale è stato interrotto dopo oltre sei minuti e forte uso di memoria; non viene dichiarato superato. Il successivo controllo mirato comprende tutti i punti frontend modificati e le loro dipendenze ed è passato. La build completa è stata tentata indipendentemente: prima mancavano sei dipendenze nella cartella condivisa; un overlay isolato con versioni dirette dal bun.lock ha superato quel punto, ma la build è terminata per esaurimento heap a 6144 MB. Non è stato aumentato il limite per evitare ulteriore pressione di memoria/disco. La suite completa dell’app non è stata eseguita; i controlli superati sono quelli dichiarati nella tabella.

I test API usano PostgreSQL incorporato PGlite per query, vincoli e RPC. I 14 nuovi test dell’authorizer eseguono i veri helper di accesso primario/multi-azienda, blocco utente e allowlist Super Admin; soltanto le risposte della RPC dei permessi e l’identità restituita da Auth sono controllate nella fixture. Le risposte del gateway e Storage sono simulate. PGlite usa un singolo backend: non è una prova di lock distribuiti su connessioni PostgreSQL indipendenti. Non equivalgono a due telefoni collegati, a un test di rete reale o alla verifica delle policy di produzione. La verifica grafica monta i componenti effettivi con risposte simulate, senza accedere a un account aziendale reale.

### Scenari richiesti

| # | Scenario | Copertura effettiva |
|---|---|---|
| 1 | Azienda non autorizzata | API simulata + negazione accesso diretto DB |
| 2 | Azienda appena abilitata | API/DB locali |
| 3 | Collegamento QR | Flusso UI/contratto simulato; scansione reale da fare |
| 4–5 | QR scaduto/rigenerato | Polling e nuovo collegamento UI; scadenza reale da fare |
| 6 | Due aziende contemporanee | Isolamento DB e callback simulati; telefoni reali da fare |
| 7 | Due utenti stessa azienda | Lease, riuso sessione e prenotazioni testati |
| 8 | Stesso numero su due aziende | Vincolo DB e callback testati |
| 9 | Riavvio gateway | Sessione mancante e riconciliazione simulate; riavvio VPS da fare |
| 10 | Interruzione VPN | Timeout simulato; interruzione reale da fare |
| 11 | Revoca dallo smartphone | Stato/revoca simulati; smartphone da fare |
| 12–13 | Messaggi di aziende differenti | Routing e isolamento testati con gateway simulato |
| 14 | Evento duplicato | Concorrenza webhook + vincolo univoco testati |
| 15 | Disconnessione durante invio | Timeout incerto senza reinvio testato |
| 16–17 | Disabilitazione/riattivazione | Gate, stop/revoca e recupero testati localmente; pairing reale da fare |
| 18 | Coesistenza Meta e Locale | Scelta esplicita e regressioni esistenti; convivenza reale dei numeri da fare |
| 19–20 | Permessi e sessione di altro tenant | Gate simulato e query/constraint DB testati; ruoli reali da fare |
| 21 | Foto, documenti, audio | Archiviazione e invio PDF simulati; media reali da fare |
| 22 | Azienda eliminata/sospesa | Trigger, conservazione storico e pulizia testati |
| 23 | Riconnessioni massive | Non eseguito |
| 24 | Capacità esaurita | Prenotazione e limiti DB testati; saturazione server da fare |
| 25 | Canale originario Super Admin | Test di regressione passati; invio reale non eseguito |

## Limiti e verifiche ancora necessarie

1. Revisione indipendente eseguita con tre sottoagenti: backend/sicurezza, frontend, copertura requisiti. Il revisore frontend ha successivamente implementato le correzioni; il revisore requisiti ha quindi riesaminato indipendentemente i 19 test e il codice frontend finale. Il revisore backend ha eseguito 14 controprove indipendenti sulle correzioni del coordinatore. Nessun modello alternativo è stato selezionato: gli agenti hanno ereditato quello della sessione.
2. Servono un ambiente di collaudo collegato al gateway e due aziende/account WhatsApp autorizzati per pairing, invii, ricezioni, revoca e verifica dei ruoli reali.
3. Verificare VPN, storage persistente, backup, cifratura, riavvio, versione/container effettivo e comportamento dei webhook nella versione installata.
4. Capacità RAM/CPU/disco/rete a 1/10/50/100/500 aziende **non misurata**. I numeri nelle vecchie istruzioni del repository non sono misurazioni del VPS attuale. Il limite configurabile non certifica che il server possa sostenerlo.
5. Il worker è limitato a dieci sessioni per esecuzione: a 500 sessioni e un'esecuzione al minuto servirebbero almeno 50 giri per un'intera scansione, oltre ai tempi di rete. Il pilot deve partire con due tenant; volumi maggiori richiedono misure e adeguamento del worker.
6. Automazioni massive, sequenze, notifiche automatiche, fornitori, operai e workflow di commessa non vengono abilitati sul nuovo provider. Richiedono valutazione di compatibilità e collaudo dedicati. Non è introdotta una coda di invii automatici: gli invii manuali hanno un registro persistente con stato/idempotenza.
7. LID senza numero telefonico attendibile resta visibile nell'inbox ma non consente una risposta forzando cifre non verificate.
8. Conferme di consegna/lettura non ancora integrate: `sent` significa accettazione con ID del provider, non consegna al destinatario.
9. L'interfaccia iniziale collega un numero per azienda; il modello e i limiti sono predisposti per più sessioni, ma il selettore multi-numero non è implementato.
10. La compatibilità dello stesso numero simultaneamente su Meta e Locale non è certificata. Il nuovo canale blocca ora anche i conflitti con i registri Meta e OpenWA della piattaforma e mette in quarantena le sessioni respinte. Gli ingressi non vengono archiviati prima della verifica dell’identità. Le controprove locali coprono registri legacy assenti/storici e conflitti aggiunti dopo il pairing; il collaudo reale resta necessario.
11. Conservazione e cancellazione programmata dei dati richiedono una politica operativa: lo storico è conservato, non eliminato automaticamente.
12. OpenWA usa un canale non ufficiale. La stabilità, le restrizioni e gli eventuali blocchi dell'account non sono sotto il controllo dell'applicazione; nessuna estensione alle campagne massive è stata attivata.
13. Una richiesta già inoltrata al provider prima della disabilitazione non può essere richiamata. I nuovi invii sono negati; quelli incerti restano verificabili senza retry automatico.

**Verdetti indipendenti:** backend locale **COLLAUDO CON RISERVE**; rilascio complessivo **COLLAUDO BLOCCATO** per build globale non conclusa, verifiche infrastrutturali e collaudo end-to-end non eseguiti. Non sono soddisfatti tutti i criteri dell’allegato; i moduli gestionali e le automazioni ancora mancanti sono elencati nella matrice della revisione.

## Passaggi di rilascio preparati, non eseguiti

- Revisione indipendente completata; ottenere una build completa nel runner previsto e rieseguire lì i controlli CI. Il workflow ora esegue esplicitamente le suite SQL/auth e UI dedicate e il check Deno frozen.
- Preparare il solo schema nuovo nell'ambiente di collaudo. Non applicare indiscriminatamente tutte le migrazioni pendenti: il repository contiene versioni con date future.
- Distribuire le tre funzioni e verificare URL HTTPS e segreto HMAC già centralizzati; la UI non riceve la chiave del gateway.
- Verificare che Vault e `INTERNAL_CRON_SECRET` corrispondano; applicare lo script cron dedicato nell'ambiente previsto.
- Impostare capacità due, abilitare esclusivamente due tenant di test, completare i test reali della tabella precedente.
- Soltanto dopo il collaudo approvare pubblicazione e rollout selettivo.

## Rollback

Disabilitare/sospendere le aziende pilota e portare la capacità nuovi collegamenti a zero. Il solo limite zero impedisce nuove prenotazioni, non revoca sessioni già operative. Revocare le sessioni pilota e verificare la conferma remota; non cancellare il volume del gateway o le sessioni piattaforma.

Rimuovere il job `company-openwa-reconcile` con `cron.unschedule` dopo aver completato le revoche. Ripristinare il frontend precedente e disabilitare i nuovi endpoint. Conservare nuove tabelle e bucket per audit e storico: il rollback applicativo non richiede DROP, riassegnazioni di numeri o modifica del canale Meta.

## Riproduzione e fonti

- `npm run test:company-openwa` esegue il collaudo SQL/API isolato.
- Le evidenze consegnate includono gli output delle suite, Deno, ESLint e browser.
- Contratto pubblico verificato: [OpenWA OpenAPI](https://raw.githubusercontent.com/rmyndharis/OpenWA/main/openapi.json), [payload webhook](https://github.com/rmyndharis/OpenWA/blob/main/src/modules/webhook/webhook-delivery.service.ts), [interfaccia del motore](https://github.com/rmyndharis/OpenWA/blob/main/src/engine/interfaces/whatsapp-engine.interface.ts).
- Verifiche Supabase: [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [changelog](https://supabase.com/changelog).

Non sono disponibili metriche affidabili di token o costi per questa esecuzione.


## Correzioni dopo la revisione indipendente

- Ripristino della sessione remota dopo un404 confermato, mantenendo identificativo locale e nome stabile. Nessuna ricreazione su timeout ambiguo.
- Prenotazioni prive di ID remoto non bloccano più il worker: avanzano nella scansione, vengono riconciliate per nome e scadono soltanto dopo conferma dell’assenza remota e periodo di grazia.
- Stato e autorizzazioni riletti sotto lease; rinnovo del lease prima degli effetti sensibili e dopo upload lento.
- Quarantena persistente dei conflitti di identità; nessun inbound aziendale prima della verifica del numero. Conflitti con registry piattaforma/Meta verificati senza modificarli. Errori DB distinti dai conflitti23505.
- Super Admin bloccato negato anche con JWT ancora valido; authorizer effettivo estratto e verificato.
- HTTP5xx di invio classificato come esito incerto; LID non trasformato impropriamente in numero telefonico.
- Identificativo CRM nuovo dopo successo, conservato nel retry della stessa richiesta; bozze protette durante cambio chat/contatto/azienda.
- Preferenza Locale rispettata al caricamento contatto, QR precedente rimosso quando il provider dichiara attesa, accessi e controlli d’invio coerenti con permessi/abilitazione.
- Lista thread e cronologia paginata separati, con cursori ordinati per data/ID e scope azienda/sessione/chat. Una chat con più di100 messaggi non nasconde le conversazioni meno recenti.
- Nuovi controlli collegati al workflow CI effettivo, con runtime Deno e dipendenze frozen.

La relazione separata `revisione-indipendente-whatsapp-20261201.md` contiene il backlog con priorità e i verdetti dei revisori. La matrice distingue software da implementare, funzioni già implementate da collaudare e limiti dell’ambiente locale.
