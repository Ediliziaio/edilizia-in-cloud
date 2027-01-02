# Note operative del progetto

## Migrazioni: il repository e il database devono restare identici

Il controllo GitHub **Supabase Preview** confronta le versioni registrate in
`supabase_migrations.schema_migrations` con i nomi dei file in
`supabase/migrations/`. Se i due elenchi divergono, il controllo è rosso e il
deploy delle migrazioni si ferma. Il 5 settembre 2026 sono state riallineate
360 voci divergenti (vedi `docs/storico-migrazioni-riallineato.md`): da lì in
avanti il controllo è un guardiano vero, e va tenuto verde.

**Come applicare una migrazione**

1. Scrivere SQL **idempotente** (`IF NOT EXISTS`, `CREATE OR REPLACE`,
   `DROP POLICY IF EXISTS` prima di `CREATE POLICY`).
2. Applicarla con il tool MCP `apply_migration` — **non** con `supabase db push`,
   che non è mai stato usato su questo progetto per lo schema.
3. MCP assegna una versione col timestamp reale (`20260905141822`), diversa dal
   nome del file. **Subito dopo, riallineare la riga al file:**

   ```sql
   update supabase_migrations.schema_migrations
      set version = '<versione del file>'
    where name = '<nome passato ad apply_migration>' and left(version, 4) = '2026';
   ```

4. Salvare il file come `<versione>_<nome>.sql`, con la stessa versione usata al
   punto 3, seguendo la numerazione post-datata del progetto (`2028…`).

Saltare il punto 3 è ciò che ha prodotto le 360 voci divergenti: nessuno se ne
accorge finché il controllo non diventa rosso, e a quel punto il disallineamento
è di mesi.

**Un file in `supabase/migrations/` va in produzione al primo push, qualunque
cosa dica il suo commento.** Il controllo Supabase Preview applica ogni file che
non trova nel registro: il 25 settembre 2026 sono entrate così
`20260924125854_sr_quote_model_snapshot` e `20260924134009_tet_quote_intervention_snapshot`,
che si dichiaravano «NOT deployed». Una migrazione non pronta resta fuori dalla
cartella; una pronta si applica con `apply_migration` e si riallinea prima del push.

**Due file non possono avere la stessa versione.** La versione è la chiave
primaria di `schema_migrations`: se due migrazioni condividono il numero, il
push si ferma con `duplicate key`. Prima di scegliere un timestamp, verificare
che non sia già preso:

```bash
ls supabase/migrations/<versione>_*.sql
```

**Non cancellare `supabase_migrations.schema_migrations_archivio`.** Conserva
760 kB di SQL: 204 migrazioni applicate in passato, un centinaio delle quali non
ha alcun file nel repository.

**`CREATE TABLE IF NOT EXISTS` su una tabella che esiste già non fa niente, e non
lo dice.** Se la migrazione prosegue dando per scontato il proprio schema, tutto
ciò che costruisce dopo punta a colonne che non ci sono — e nemmeno quello dà
errore, perché `CREATE OR REPLACE FUNCTION` non controlla i nomi delle colonne
dentro un corpo plpgsql. `20270103000002_email_enterprise_hardening` ha
ricreato così `email_outbox` (stream, campaign_id, recipient, priority,
lease_until, scheduled_at, stati processing/dead/suppressed) sopra quella vera
di `20260510100000_email_client_foundations` (to_emails, scheduled_for, stati
draft/queued/sending/sent/failed/cancelled): no-op. Ne sono nati, a catena, un
controllo salute che leggeva `scheduled_at` e certificava «sana» una coda che
non guardava, tre filtri sempre a zero nel pannello admin e il worker
`process-email-outbox`, che non può funzionare. Scoperto il 06/11/2026, dopo un
avviso «in errore da 110 ore».

Quindi: prima di creare una tabella, verificare che non esista
(`\d public.<tabella>` o una select su `information_schema.columns`). Se esiste
e serve cambiarla, si usa `ALTER TABLE … ADD COLUMN IF NOT EXISTS`, non un
secondo `CREATE TABLE`. E per sapere com'è fatta una tabella adesso, la fonte è
`src/integrations/supabase/types.ts`, generato dal database, non il file di
migrazione che dice di averla creata.

## Migrazioni che toccano i dati, non solo lo schema

Il 5 settembre 2026 il database di produzione è rimasto irraggiungibile dall'esterno
per circa due ore. `pg_cron` continuava a girare dentro — 2.218 esecuzioni, zero
fallimenti — ma ogni connessione in ingresso andava in timeout: PostgREST non
riusciva più a ottenere una connessione e l'app era ferma. Il sospetto è una
migrazione di bonifica su una tabella da quasi centomila righe eseguita senza
protezioni, poi rifatta «in versione sicura».

Una migrazione che aggiunge una colonna o sostituisce una funzione è istantanea.
Una che **scrive righe** su una tabella grande può prendersi lock che bloccano
tutto il resto, e nessuno se ne accorge finché l'applicazione non si ferma. Prima
di un UPDATE o DELETE massivo:

```sql
SET LOCAL lock_timeout = '3s';       -- meglio fallire che bloccare la produzione
SET LOCAL statement_timeout = '60s'; -- e meglio fallire in fretta
```

Poi: restringere l'ambito (una sola azienda, un solo canale), preferire il
`deleted_at` alla cancellazione fisica, e lavorare a lotti invece che in un'unica
transazione. Se la migrazione fallisce per timeout è un buon esito: la si rifà
più piccola.

## Deploy

- Il frontend sta su **Cloudflare Pages**, non su Vercel. Dal 01/12/2026 la
  produzione **non la compila più Cloudflare**: l'autobuild di produzione è
  spento (`production_deployments_enabled: false`) e pubblica il job CI
  **Deploy verified frontend artifact**, che carica con
  `wrangler pages deploy dist` l'artefatto `frontend-<sha>` già verificato dallo
  stesso run. Il job è chiuso a `refs/heads/main`: nessuna PR può pubblicare, e
  quel token non va dato a un trigger di PR.
  Perciò un deploy di produzione verde con `build=idle` è un caricamento, non
  una prova che la build funzioni. Per lo stato del progetto Pages c'è il
  workflow a mano `pages-stato.yml`.
  **La build sta in piedi per un soffio.** Il launcher
  `scripts/build-memory/bundle.mjs` si ferma da solo sopra `BUILD_MAX_RSS_MB`
  (RSS sommato su tutto l'albero: Vite più il figlio Tailwind). Sul runner CI
  servono Node, heap 12 GiB e guardia 14 GiB; con Bun su Linux si superano i
  12 GiB. Dentro gli 8 GiB di default non ci sta: è così che il 01/12 si è
  rotta l'anteprima dei rami su Cloudflare, ferma a 8233/8192 MiB. Chi tocca il
  grafo dei moduli guardi `work/build-memory/*.json` (l'artefatto
  `frontend-build-metrics-<sha>`) prima di dare per scontato il margine.
  Le anteprime dei rami su Cloudflare vanno tenute spente, per lo stesso motivo:
  vedi `docs/cloudflare-anteprima-rami-20261202.md`.
- Le edge function vengono deployate dal job CI **Deploy edge functions** a ogni
  push su `main`: modificare un file sotto `supabase/functions/` e pushare è
  sufficiente, non serve `supabase functions deploy`.
  **Trappola:** il job guarda solo i file cambiati sotto `supabase/functions/`.
  Una modifica fatta SOLO sotto `shared/` (le tabelle dei riferimenti dei render in
  `shared/render-references/`, i builder dei prompt `shared/render-*/`) NON
  ripubblica le funzioni che la importano: sul frontend le foto compaiono, nella
  edge restano quelle vecchie. Va toccato anche l'`index.ts` di ogni funzione
  interessata (anche solo un commento) oppure lanciato a mano il workflow con
  l'elenco delle funzioni. Il 05/10/2026 è successo con 44 foto nuove:
  `generate-*-render` ripubblicate toccando il commento che precede il collector.
- **I file di codice cambiano nome solo se cambia il loro contenuto** (dal 24/12/2026). Dopo la
  compilazione `scripts/pezzi-stabili.mjs` toglie da ogni file i nomi degli altri e li mette in una
  import map (`mappa-*.js`), usata solo da `dist/index.html`. Prima, una riga cambiata rinominava
  2.100 file su 3.300 e chi apriva una commessa dopo un aggiornamento ne riscaricava 325; ora 2.
  - In `index.html` non aggiungere altri `<script type="module">` né `modulepreload`: caricati prima
    della mappa la fanno ignorare. La build si ferma se ne trova uno.
  - Un file che contiene un valore diverso a ogni compilazione (una data, un numero a caso) si
    riscarica ogni volta: oggi è solo `CampoLayout`.
  - Non togliere `minifyInternalExports: false`: senza, un'icona in più rinomina 800 file.
  - I file di `/assets-cb3/` restano nel browser **un anno** (`public/_headers`), perché a parità di nome il
    contenuto è identico. Regge solo insieme a `public/assets-cb3/404.html`: senza quella pagina un file che
    manca risponde 200 con la pagina dell'app, e chi l'ha chiesto se la tiene un anno. Se la cartella cambia
    nome vanno spostate tutte e due; la build si ferma se la pagina manca.
  - Mai un `404.html` nella cartella principale di `public/`: Cloudflare Pages smetterebbe di rispondere
    con l'app a tutte le sue pagine.
- Le pagine admin sono lazy-loaded: dopo un deploy, l'hash del bundle principale
  può non cambiare anche se le pagine sono cambiate. Per verificare che una
  modifica sia online, guardare il chunk giusto (es. `adminRoutes-*.js`), non
  `index-*.js`.
- **Dieci file delle funzioni sono codice di `src/` già compilato, e non si aggiornano da
  soli**: i documenti e i calcoli che il server condivide con l'app (preventivi, bagno e
  computo del bot WhatsApp, lavori extra, connettore MCP). Se cambia il sorgente e il
  pacchetto no, l'app è a posto e il server resta alla versione di prima, senza errori.
  Un comando solo li rigenera tutti in pochi secondi, e i file cambiati vanno nello
  stesso commit: `node scripts/pacchetti-generati.mjs`. In CI «Critical tests» li
  ricostruisce e li confronta (`--controlla`): se uno è vecchio si ferma e dice quale.
  Un pacchetto nuovo va aggiunto a `PACCHETTI` in quello script.
  È già successo due volte: il PDF del bagno, scoperto il 07/10/2026, era fermo al 28/09
  e mandava ancora la testata di allora; i lavori extra, scoperti il 23/12/2026, erano
  fermi al 10/11 e il server buttava via il costo delle voci a ogni salvataggio.

## Segreti

I job `pg_cron` non devono contenere segreti scritti in chiaro: `cron.job.command`
è una tabella leggibile, e un dump se li porta via. L'header `x-cron-secret` si
legge dal Vault:

```sql
(select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
```

I nomi in uso sono `cron_secret`, `proactive_cron_secret` e
`silvio_internal_cron_secret`, uno per gruppo di edge function. Per ruotarne uno
basta aggiornare il valore nel Vault e la variabile d'ambiente della funzione
corrispondente: nessun job va toccato.

Anche i segreti di `platform_settings` stanno nel Vault, dal 19 settembre 2026,
col nome `platform_settings.<chiave>`. Segreta è ogni chiave con `_key`, `_secret`,
`_token`, `_pass` o `_password` (vedi `e_segreto_piattaforma()`); non lo sono le
chiavi pubbliche e gli indicatori come `openrouter_api_key_set`.
- Si leggono solo con `impostazione_piattaforma()` o `impostazioni_piattaforma()`,
  eseguibili dal service role. Nelle edge function passano da `getPlatformSetting`,
  `leggiImpostazionePiattaforma` o `leggiImpostazioniPiattaforma`: mai con una
  select sulla tabella, che per i segreti ha il valore vuoto.
- Si scrivono come prima (pagine admin, `manage-super-admins`): un trigger
  sposta il valore nel Vault e lascia nella tabella la riga vuota.

Il PIN dei numeri WhatsApp (la verifica in due passaggi su Meta) sta nel Vault dal
25 settembre 2026, come `ai_whatsapp_numbers.cloud_api_pin.<id>`: lo sposta un
trigger a ogni scrittura e lo legge solo `pin_numero_whatsapp(id)`, dal service
role. Su `ai_whatsapp_numbers` il ruolo `authenticated` ha il GRANT per colonna,
tutto tranne token e PIN: un `select("*")` dal browser fallisce, e una colonna
nuova che il browser deve leggere va aggiunta al GRANT e a `WA_NUMBER_COLUMNS`.

## Cron e pg_net: la coda è una sola

`pg_net` ha un solo worker, che elabora le richieste a lotti dentro **una**
transazione: finché la più lenta del lotto non risponde, nessuna risposta del
lotto è visibile e il lotto successivo non parte. È così fino alla 0.20.5, e non
c'è un'impostazione che lo cambi (`pg_net.batch_size` e `pg_net.ttl` sono altro).
Quindi **una funzione lenta ferma la coda di tutti i cron per tutto il tempo che
impiega**, fino a `timeout_milliseconds`. Il 20 settembre 2026 erano due:
`outreach-imap-poll` (oltre 120 secondi a ogni giro: coda ferma due minuti ogni
quarto d'ora) e `meta-leads-backfill` (90–120 secondi). Insieme, quasi tre ore
al giorno.

Due trappole viste quel giorno:
- Nei messaggi di timeout «DNS time: 120000 ms» **non vuol dire DNS lento**.
  pg_net lo deduce da due contatori di curl che restano a zero quando la
  connessione è riutilizzata: lo stesso job, agli stessi orari, alternava
  messaggi con e senza. Prima di credere al DNS, guardare se i timeout cadono a
  orari regolari (`extract(minute from created) % 15`): se sì, è un job.
  `created` è l'INIZIO del lotto, non il momento del timeout.
- Una funzione a cui pg_net chiude la connessione **non arriva in fondo**: il
  runtime non vede più né una richiesta né un `waitUntil` e ritira il worker
  (`EarlyDrop` in `function_logs`). `outreach-imap-poll` non completava un giro
  dal 16/09 e nessuno lo vedeva, perché avviso degli errori e registro dei giri
  stanno in fondo al giro.

Regole:
- Una funzione chiamata da un cron che può lavorare più di qualche secondo usa
  `serveConMetricheRapida` (`_shared/withMetricsRapida.ts`): a pg_net risponde
  entro 5 secondi (l'esito vero se ha finito, altrimenti 202) e finisce il lavoro
  sotto `EdgeRuntime.waitUntil`. Chi chiama dall'interfaccia riceve l'esito
  completo come prima: pg_net si riconosce dallo User-Agent `pg_net/…`.
- Un job nuovo che chiama una edge function aspetta **al massimo 15 secondi**
  (`timeout_milliseconds := 15000`). Oltre i 150 secondi è comunque inutile: il
  gateway chiude con un 504.
- Prima la funzione, poi l'attesa: accorciare l'attesa a una funzione ancora
  lenta fa salire i «timeout» del canarino, che conta ogni risposta senza status,
  e la fa ritirare a metà lavoro.
- Il lavoro che cresce coi dati (caselle, aziende, connessioni) va a rotazione,
  con un tetto per giro: il limite vero è la CPU del worker (2 secondi), non il
  tempo. Esempio: `outreach-imap-poll`, 25 caselle per giro dalle più vecchie.
- Sbloccata la coda, due giri della stessa funzione possono sovrapporsi: chi
  gira ogni minuto deve prendere in carico il lavoro in modo atomico
  (`_shared/presaInCarico.ts`).

Per vedere chi tiene ferma la coda: `execution_time_ms` per funzione in
`function_edge_logs` con User-Agent `pg_net/0.20.0`, oppure `latency_ms` in
`system_health_metrics`. Le query sono in testa alla migrazione
`20280920230000_cron_attese_brevi_pg_net`, che il 20 settembre 2026 ha portato a
15 secondi le attese delle otto funzioni già rapide (`email-poll-inbox`, i tre
`email-ai-*`, `outreach-imap-poll`, `meta-leads-backfill`,
`google-calendar-sync`, `outreach-dispatch`) e un tetto di 150 secondi a tutte
le altre. Lì c'è anche l'elenco di chi resta da convertire.

## La riga appena creata non esiste ancora

Il client scrive con `insert(...).select(...)`, cioè **INSERT … RETURNING**, e la RETURNING
passa dalle **regole di SELECT** (il `WITH CHECK` di una regola `FOR ALL` vale anche
sull'INSERT puro). Se la regola passa l'`id` della riga a una funzione `STABLE SECURITY
DEFINER` che **rilegge la riga per id**, quella rilettura torna vuota — la riga inserita
dallo stesso comando non è nello snapshot della funzione — e la creazione viene rifiutata
con `42501` **per tutti**, titolari e super admin compresi.

Il difetto è successo tre volte in un giorno (02/12/2026):
- le **opportunità** (`20290801124000`), «Non hai i permessi per questa operazione»;
- gli **undici preventivatori** e le bozze di computo (`20290801150000`), «Preventivo non
  creato — Creazione progetto serramenti fallita» su renova solution srl;
- le **automazioni** (`20290801150100`), rifiutate anche senza RETURNING, perché
  `commercial_decision` comincia con `commercial_resource_exists`, che rilegge la risorsa.

Lo stesso INSERT **senza** RETURNING passa: per questo le prove SQL scritte a mano non lo
vedono, e nessun controllo se n'era accorto.

**Come si prova una regola nuova.** Mai con una `select` sulla riga: con un insert vero, in
una transazione annullata, impersonando un utente dell'azienda — e con la RETURNING.

```sql
begin;
set local request.jwt.claims = '{"sub":"<utente>","role":"authenticated"}';
set local role authenticated;
insert into <tabella>(company_id, …) values ('<azienda>', …) returning id;  -- deve passare
rollback;
```

**Come si scrive il controllo.** Quell'`id` serve a impedire che si passi l'id di una riga
di un'ALTRA azienda, non a pretendere che la riga sia già visibile. Quindi: riga mia → via
libera; riga che **esiste e** appartiene a un'altra azienda → vietata; riga che non si vede
da nessuna parte (in corso di inserimento, o id inesistente, che non dà accesso a niente) →
si prosegue coi controlli veri. Alla radice di `private.commercial_resource_exists` e di
`private.commercial_actor_scope_allowed` è scritto così; dove la funzione deve restare
severa (`private.commercial_storage_source`, che vale anche per gli oggetti su storage, dove
un id inventato NON deve passare) la scappatoia sta nella regola, con
`private.commercial_source_riga_non_nello_snapshot`.

**I due guardiani.**
- `v_regole_che_pretendono_la_riga` **deve restare vuota**: elenca ogni regola di SELECT (o
  `FOR ALL`) che passa l'`id` della propria riga a una funzione e non è classificata. Una
  riga lì è una regola nuova da provare col blocco qui sopra e poi correggere, oppure da
  classificare in `regole_riga_appena_creata_consentite` **col motivo scritto** (14 righe al
  02/12/2026).
- `src/test/security/rigaAppenaCreata.test.ts` (in `test:critical`) tiene ferme le tre
  correzioni sull'ultima definizione nelle migrazioni: una `CREATE OR REPLACE` successiva
  che riporta il corpo vecchio rimette il difetto in silenzio.

**Cugino dello stesso difetto:** il corpo di una funzione plpgsql non viene controllato alla
creazione. `log_meta_campaign_action`, il trigger che registra le campagne Meta, cercava
`full_name` su `profiles` — colonna mai esistita — e faceva fallire con `42703` ogni
creazione di campagna, da quando è stato scritto (`20290801150200`). Trovato provando la
creazione tabella per tabella, non leggendo il codice.

## Viste: `security_invoker` non si mette «per sicurezza»

Il 10/11/2026 `v_cg_costi_classificati` PERSE `security_invoker` e mostrò i costi di dieci
aziende: da lì la guardia `vistePermessiDiChiLegge`. Il 02/12/2026 è successo il verso
opposto, e nessuno lo vedeva: `security_invoker=true` messo su **cinque viste nate per
girare da proprietario** le ha rese illeggibili a chiunque — 42501, non «zero righe».

Una vista da proprietario si riconosce così: **filtra le righe da sé**, nella sua `WHERE`,
e **legge tabelle o colonne su cui chi chiama non ha nessun GRANT**. Con `security_invoker`
quel GRANT torna richiesto a chi chiama, e la vista smette di funzionare per tutti.

- `campo_rapportini_visibili` legge `costo_manodopera` e `presenze_registrate` apposta, per
  mascherarle secondo i diritti; su `campo_rapportini` `authenticated` ha il GRANT per
  colonna (42 su 46). Da invoker falliva perfino un `select id`, e i rapportini sono stati
  illeggibili dal browser per tutte le aziende dalle 12:31 alle 15:45 del 02/12.
- `public_appointment_slots`, `public_booking_calendars`, `public_calendar_busy_slots`,
  `public_calendar_owner_prefs` sono la pagina pubblica di prenotazione, letta da `anon`,
  che non ha SELECT su `marketing_calendars` né su `user_calendar_preferences`.

**Come si controlla** (vale per ogni vista, in un colpo solo): leggerle tutte come un utente
vero, in transazione annullata, e guardare chi risponde `42501` invece che zero righe.

```sql
begin;
set local request.jwt.claims = '{"sub":"<utente>","role":"authenticated"}';
set local role authenticated;  -- oppure: set local role anon;
do $p$ declare v record; e text; begin
  for v in select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
            where n.nspname='public' and c.relkind='v'
              and has_table_privilege(current_user, c.oid,'SELECT') loop
    e := null;
    begin execute format('select 1 from public.%I limit 0', v.relname);
    exception when insufficient_privilege then e := sqlerrm; when others then null; end;
    if e is not null then raise notice '% → %', v.relname, e; end if;
  end loop;
end $p$;
rollback;
```

Il 02/12 restano note due righe: `v_cg_costi_classificati` (deve restare invoker, ma legge
una colonna di `bank_transactions` che `authenticated` non ha: guasto latente, la usano solo
i test) e `public_calendar_busy_slots` per `anon`, che si ferma sulla vista d'appoggio
`impegni_interni_persona` — condivisa con `unified_calendar_busy_slots`, dove l'invoker è la
protezione giusta: serve una vista d'appoggio separata per il pubblico.

## I file di piattaforma sono di tutti, non della prima azienda che li usa

`private.commercial_storage_register` rivendica ogni file citato da una riga e poi rifiuta
chi lo cita «di un'altra azienda». La grafica di repertorio dei modelli — `pdf-stock/…` e
`module-art/…`, cartelle **senza** uuid di azienda nel percorso — è condivisa di proposito:
`pdf-stock/comune/consegna-documenti.jpg` è citato da nove aziende. Dal 02/12
(`20290801150300`) quei percorsi non si rivendicano e non si contendono
(`private.commercial_storage_grafica_condivisa`), e si vieta solo il riferimento che
appartiene davvero a un'altra azienda. Il controllo sul prefisso
(`Storage path company mismatch`, file sotto l'uuid di un'altra azienda) resta identico.

Attenzione anche al verso opposto del difetto della riga appena creata: **il file si carica
prima della riga che lo cita**. `office_attachment_file_read` pretendeva l'allegato già
esistente e rifiutava il caricamento (`20290801150500`).

## Funzioni esposte ad anon

Una funzione `SECURITY DEFINER` eseguibile dal ruolo `anon` è chiamabile da
chiunque conosca l'URL del progetto. Il 7 settembre 2026 ne risultavano 235;
classificate, ne restano 43 con un motivo scritto. La classificazione vive nel
database, non nella memoria di chi l'ha fatta:

- `funzioni_pubbliche_di_proposito` — elenco delle RPC che DEVONO restare aperte
  (firma OdV/SAL via token, form talent, recensioni, slot calendario, token del
  portale, sonda del battito), con il motivo.
- `v_funzioni_aperte_ad_anon` — cosa è aperto adesso e perché. Una riga con
  motivo `NON CLASSIFICATA` è una funzione nuova rimasta aperta per sbaglio.

Regole: una funzione nuova nasce con `REVOKE ALL … FROM PUBLIC, anon` e un
`GRANT` esplicito a chi deve usarla. Le funzioni di trigger non hanno bisogno di
alcun `EXECUTE` (il privilegio non viene controllato allo scatto). Se una RPC
deve essere pubblica, va inserita in `funzioni_pubbliche_di_proposito` nella
stessa migrazione che la apre.

## I soldi dei rapportini

Su `campo_rapportini` il ruolo `authenticated` ha il GRANT per colonna, tutto tranne
`costo_manodopera` e `presenze_registrate` (dal 09/11/2026). Un `select("*")` dal browser
fallisce per tutti: si usa `COLONNE_RAPPORTINO` (`src/lib/campo/colonneRapportino.ts`), e i
costi arrivano da `rapportini_costi()`, che li dà solo a chi ha il permesso. Una colonna nuova
che il browser deve leggere va aggiunta al GRANT e a `COLONNE_RAPPORTINO`.

## Gli importi delle fasi e delle voci

Su `order_work_phases` e `order_work_phase_voci` il ruolo `authenticated` ha il GRANT di
SELECT per colonna, tutto tranne `importo_venduto` (fasi) e `importo`, `costo_manodopera`,
`costo_materiali` (voci). Il browser le legge da `order_work_phases_visibili` e
`order_work_phase_voci_visibili` (security_invoker: stesse righe; gli importi solo a chi ha
«Venduto e importi», i costi solo a chi ha «Costi»): lo fa da sé il client, che riscrive le
GET e gli embed (`lib/orders/protectedPhaseRequests.ts`). Le scritture restano sulle tabelle.
- Un `select("*")`, un embed `order_work_phases(*)` o un `.insert(…).select()` vuoto sulle
  tabelle grezze fallisce per **tutti**, amministratori compresi. Dopo una scrittura si
  chiedono colonne esplicite (`.select("id")`); il test `protectedPhaseRequests` lo controlla.
- Una funzione SQL non definer, una vista invoker o una edge function col token dell'utente
  che legge quelle colonne dalla tabella grezza fallisce: passa dalla vista.
- Una colonna nuova su queste tabelle va aggiunta al GRANT e alla vista: si rilanciano i
  blocchi di `20290327110000` (viste) e `20290327110100` (permessi per colonna).
- Niente regola restrittiva sulle righe per proteggerle: il 12/11 una restrittiva su `orders`
  ha svuotato 61 regole di altre tabelle.

## Gli importi delle varianti

**A che punto è (25/12/2026).** Online tutto tranne `importi_varianti_colonne`, che aspetta in `supabase/migrations-pending/`: serve
prima una versione nuova dell'app per telefono, perché quella installata ha il codice vecchio e legge dalla tabella. Finché non è
applicata la tabella grezza risponde ancora, ma il codice nuovo segue già le regole qui sotto. Chi la applica toglie questo paragrafo.

Dalla migrazione `importi_varianti_colonne` è la stessa regola delle fasi, su tre tabelle. Il ruolo `authenticated` ha il GRANT di SELECT per colonna, tutto tranne:
- `ordini_variazione`: `impatto_economico`, `descrizione` (nel testo ci sono i prezzi delle voci), `firma_token` (il link apre il
  documento col prezzo) e `note_interne`. Il browser le legge da `ordini_variazione_visibili`: stesse righe, l'importo e il link solo
  a chi ha «Venduto e importi», agli altri la descrizione coi trattini; le note interne solo a chi lavora nell'azienda, mai al cliente.
  Lo fa da sé il client (`lib/orders/protectedVariationRequests.ts`).
- `order_variation_workspaces` (`content`, `context`) e `order_variation_documents` (`public_terms`, `context`): bozze e documenti li dà
  solo la funzione `variante-commessa`, coi filtri di `lib/orders/variationImporti.ts` e `variationCosti.ts`.

Quindi:
- Un `select("*")`, un `.insert(…).select()` vuoto o un `returning *` sulla tabella grezza falliscono per **tutti**, amministratori compresi.
- Una funzione SQL non definer, una vista invoker o una edge function col token dell'utente legge dalla vista, non dalla tabella.
- Chi non vede gli importi può scrivere la bozza: quando salva, il server rimette i prezzi che non gli ha mandato (`conImportiSalvati`).
  Prezzo, PDF, invio e «Accettala tu» li fa chi gli importi li vede.
- Un importo che non arriva si mostra «—», mai 0,00 €, e non entra nelle somme come zero.
- La regola che toglie le cifre dai testi è scritta due volte, `testoSenzaImporti` (app) e `private.testo_senza_importi` (database): si
  cambiano insieme, `variantiImportiProtetti.test.ts` le confronta.
- Una colonna nuova su queste tabelle si apre rilanciando le due migrazioni `importi_varianti_protetti` e `importi_varianti_colonne`.
- **Al cliente del portale** arrivano solo le varianti in attesa, approvate e rifiutate, e le annullate che gli erano state mandate
  (hanno il link): mai una bozza. Lo decide la regola `ordini_variazione_cliente_select` (`varianti_portale_cliente`), non la pagina.
- Gli stati di una variante stanno in `lib/orders/statiVariante.ts`, uguali al vincolo del database: `variantiPortaleCliente.test.tsx`
  diventa rossa se il portale ne usa un altro o se l'elenco non è più quello del vincolo. Fino al 24/12/2026 il portale cercava
  «inviata», «da_firmare»: «Leggi e firma» non compariva mai.

## I totali dell'azienda

Chi non ha «Venduto e importi» non riceve nemmeno le somme: venduto, incassato, da incassare, valore dei clienti. Incassi, costi e
margini seguono ognuno il proprio permesso. Lo decide una funzione sola, `private.vede_totali(azienda, cosa)`, che legge
`private.diritti_economici_azienda`.
- Una funzione che il browser può chiamare e che somma commesse, rate, varianti, fatture o costi chiede `vede_totali`: a chi non può
  il numero arriva **vuoto, mai zero**. Righe, nomi, date e conteggi restano quelli di tutti. Se passa dal controllo commerciale si
  correggono insieme la copia ufficiale e quella `commercial_rls_rpc_*`.
- Nell'app decide il valore arrivato, non il permesso: un `null` si mostra «—» con «Importi non visibili con i tuoi permessi»
  (`importoVisibile` e `sommaVisibile`, `lib/numberUtils.ts`). Un totale a cui manca una parte è «—» tutto: una somma parziale
  sembrerebbe quella vera.
- Nel Previsionale le rate senza cifra stanno in `nascosti`, fuori da `movements` e `collected`: chi somma i movimenti non le trova a
  zero, chi elenca o conta usa `conRigheNascoste`.
- In `cruscotto_indicatori` una lettura sta dentro un `execute` apposta: scritta come le altre diventa dieci volte più lenta dal sesto
  uso nella stessa connessione.
- `totaliAziendaProtetti.test.ts` (in `test:critical`) diventa rossa se una di queste funzioni ridà un numero a chi non può vederlo.

## Lo stato di un materiale non è `order_items.status`

`order_items.status` è quello scritto a mano: l'ordine d'acquisto e la bolla non lo aggiornano. Merce ordinata e arrivata
resta «da_ordinare», e con lei le lavorazioni, che non si comprano. Fino al 23/12/2026 lo leggevano Magazzino, «Da
comprare», pipeline, calendario, avvisi della commessa e PDF di riepilogo: ognuno diceva di ordinare merce già arrivata.
- **Dentro una commessa:** `statoMateriale(riga, copertura)`, con la copertura di `useMaterialProcurement`.
- **Per tutta l'azienda:** `righeMagazzino(companyId, colonne)`, cioè la funzione SQL `magazzino_righe`: si filtra e si
  impagina come una tabella, e `status` è già quello vero.
- Finché gli ordini non sono letti non si scrive «da ordinare»; se la lettura fallisce si dice che non è stata letta.
- `magazzino_righe` è una funzione, non una tabella: si filtrano solo le sue colonne (non `order.company_id`: PostgREST 14
  risponde errore), si ordina solo per colonne chieste nel select, e il prezzo d'acquisto lo toglie lei a chi non ha
  «Costi», perché la regola `costi_solo_con_permesso` si apre per ogni lettura che passa da una rpc.
- Nel database l'arrivo si riconosce da `purchase_order_items.quantity_received` e da `ddt_consegne` (`tipo = 'ingresso'`).
- **La merce può arrivare senza ordine, o venire dalla scorta:** allora il ricevuto sta solo su `order_items.quantity_received`
  e su `warehouse_supply_quantity`. Quando l'ordine c'è, la stessa consegna scrive la riga **e** l'ordine: si conta solo
  quello in più, mai due volte. La regola è `copertoSenzaOrdine` (app) e `_materiali_riconciliazione_righe` (database):
  si cambiano insieme, `magazzinoStatoMerceSql.test.ts` le confronta su tutte le combinazioni. Chi legge le righe per
  calcolare lo stato chiede anche `quantity_received`, `stock_item_id` e `warehouse_supply_quantity`: senza, la merce
  arrivata torna «da ordinare» e nessuno dà errore. Chi ha solo «Ufficio acquisti» non legge `order_items`: gliele dà
  `acquisti_materiali_arrivati`.

## Backup e ripristino delle aziende

Il job `company-backup-settimanale` (domenica 02:30 UTC) salva un JSON per
azienda in `company-exports`. Il contenuto lo decide `admin_catalogo_backup()`:
tutto ciò che la purga cancella — ogni tabella con `company_id` e ogni tabella
figlia presa attraverso la madre (righe fattura, voci e rate delle commesse…) —
meno le esclusioni scritte una per una, col motivo, in `admin_backup_esclusioni()`.
Lo costruisce `admin_esporta_azienda(uuid)` dentro il database — non via
PostgREST, che taglia a mille righe e su 628 tabelle costerebbe migliaia di
chiamate. `admin_backup_tabelle_scoperte()` deve restare vuota: se non lo è,
qualcosa che la purga cancella non finisce nel backup.

`admin_ripristina_backup(dump, modo)`:
- `prova` — ricrea le tabelle in uno schema `ripristino_prova_*`, versa le righe,
  conta, butta via lo schema. Nessun effetto su `public`. Si lancia dalla scheda
  azienda → Lifecycle → Backup → «Prova ripristino», o via `company-restore`.
- `reale` — solo per un'azienda già purgata, tutto o niente, a trigger spenti
  (`SET LOCAL session_replication_role = replica`: col comando `SET`, perché
  `set_config()` non ha il permesso): niente righe iniziali doppie, avvisi o
  automazioni, e l'ordine delle tabelle non conta. Gli utenti rientrano se il
  loro account auth c'è ancora (la purga non lo cancella); le righe che la purga
  ha lasciato tornano ai valori del backup; alla fine
  `admin_backup_collegamenti_rotti` controlla ogni chiave esterna e, se manca
  qualcosa, annulla tutto. Collaudato il 25/09/2026 sulla Demo 2 purgata e
  ripristinata in una transazione annullata: 13.060 righe su 13.060. Per i
  backup a blocchi (le aziende grandi) il ripristino reale non c'è ancora.

Un backup che non ha passato la prova non è un backup. Collaudato il 7 settembre
2026 su Ke Bei Serramenti: 17.066 righe in 42 tabelle, tutte rientrate.

## Il credito AI finisce: il titolare lo deve sapere subito

Il 02/10/2026 il conto OpenRouter è andato a zero e per giorni quasi ogni
chiamata AI ha risposto 402: Silvio ripiegava su gpt-4o-mini, il resto taceva,
e il titolare l'ha saputo da un'analisi dei costi, non da un avviso. L'unico
avviso esistente stava in una sola funzione (la lettura dei PDF), solo nella
campanella, una volta al giorno. Era già successo il 23/08 e il 01/09.

Il router registra l'errore solo se falliscono **tutti** i modelli della catena:
se il principale dà 402 e il ripiego risponde, nel registro c'è un «success» e
il 402 sparisce. L'errore va quindi guardato dove il provider risponde.

- `_shared/allarmeAI.ts` — `segnalaErroreAI(errore, { funzione, modello, companyId })`,
  agganciata nel punto in cui il provider risponde male: il catch di ogni
  tentativo del router, `callOpenRouter` dei provider, `claudeProxy`,
  `logImageError` dei render. Riconosce credito finito, chiave rifiutata e
  tetto della chiave (`allarmeAIClassifica.ts`); timeout, 429 e 5xx non fanno
  niente. Non lancia e non aspetta (`EdgeRuntime.waitUntil`).
- Registra in `ai_allarmi` (un solo allarme **aperto** per provider+motivo) con
  `ai_allarme_registra` e sveglia `ops-canarino` in modo `credito-ai`.
- Il controllo (`ops-canarino/creditoAI.ts`, cron `ai-credito-controllo` ogni 5
  minuti): una **sonda** a OpenRouter (Sonnet 4.5, tetto 4.000 token, circa 0,01 $
  al giorno: dice se l'AI risponde anche quando nessuno la usa), il saldo se
  c'è `OPENROUTER_MANAGEMENT_KEY`, le chiusure, gli avvisi.
- L'avviso è un'email al titolare (`internal_alert_email`) con il **motivo** già
  nell'oggetto («URGENTE — OpenRouter: credito esaurito, l'AI è ferma»), più
  campanella e push. Promemoria a 30 minuti, 2 ore, poi ogni 6; il «credito in
  calo» (saldo sotto `OPENROUTER_SALDO_MINIMO_USD`, 20 $) una volta al giorno.
  Gli allarmi aperti sono la prima sezione del rapporto del mattino.
- Un allarme si chiude solo con una **prova**: la sonda riesce e nessuna funzione
  ha segnalato errori negli ultimi 10 minuti, e allora arriva «Risolto». Il
  silenzio da solo non prova niente (di notte nessuno chiama). Dove la prova
  manca (OpenAI, una sonda che non riesce per altro) si chiude dopo 6 ore di
  silenzio, senza dire «risolto».

Regole:
- Un punto nuovo che chiama un provider AI chiama `segnalaErroreAI` dove riceve
  l'errore. I punti già agganciati li controlla `allarmeAIAgganci.test.ts`.
- **Prima** del saldo basso serve la chiave management (`OPENROUTER_MANAGEMENT_KEY`,
  creata su openrouter.ai/settings/keys): senza, il sistema sa solo quando è
  finito, non quanto manca. Attiva anche la ricarica automatica su OpenRouter.
- `ops-canarino` rifiuta con 400 i modi che non conosce. Prima ricadevano nel
  rapporto di piattaforma: un cron col nome sbagliato, o una versione vecchia
  della funzione che riceve un modo nuovo, lo avrebbe spedito ogni 5 minuti.
  Per questo il cron `ai-credito-controllo` e la sveglia immediata
  (`platform_settings.ai_allarmi_sveglia_immediata`) si accendono con una
  migrazione **successiva** al deploy di `ops-canarino`, non con quella che crea
  le tabelle.
- Prova senza effetti: `{"modo":"credito-ai","prova":true}` spedisce UNA email
  «[Prova]» con dati di esempio; `{"modo":"credito-ai","anteprima":true}` fa
  sonda e saldo e restituisce cosa partirebbe, senza registrare né spedire.
- Le funzioni SQL `ai_allarme_*` sono chiuse (solo service role). L'idempotenza
  e la cadenza dei promemoria stanno nel database, non nel codice: due controlli
  in parallelo non mandano due email.

## Ogni chiamata AI a pagamento ha un'azienda che la paga

Censimento del 15/11/2026: `docs/ai-addebiti-censimento.md`. Un punto nuovo che
chiama un provider passa da una di queste strade, mai da un `fetch` nudo:
`aiRouterComplete` (router), `claudeMessagesBilled` o `callOpenRouterAddebitato`
(diretta, `ai_pricing_markup`), `addebitaUnitario` per video e immagini (credito
prima con `controllaCreditoUnitario`). Senza azienda il costo resta registrato
come interno (`platform_ai_usage_log`, `interno_piattaforma`): va bene solo se è
scritto nel censimento.
- L'azienda la decide il server (profilo, appartenenza, record), mai il solo corpo.
- La chiave di idempotenza identifica la **chiamata al provider**, non il lavoro:
  se un lavoro ripetuto richiama il provider, si paga di nuovo. Per non far pagare
  un retry, non si richiama il provider (cache, `runGuardedAiRequest`, dato già letto).
- Un flusso che sa chiudere un lavoro senza AI lo dice con `registraEsitoLavoroAi`:
  è il numero che il titolare vede in «Consumo AI del team».

Dal 16/11/2026 (censimento §9-§10):
- **Il prezzo lo decide `ai_ricarico_compito`**: costo vero × moltiplicatore del
  compito, mai sotto 3× (un `CHECK` e `ai_ricarico_per`). Un compito nuovo senza riga
  prende la riga `default`. Per cambiare un prezzo si cambia la riga, dopo
  `ai_ricarico_anteprima(30)`, non i tier né `ai_pricing_markup`.
- **Errore nostro dopo che il provider ha lavorato** (JSON non leggibile, salvataggio
  fallito, video fallito): `rimborsaAddebitoAi(admin, { ledgerId | usageLogId, motivo })`
  da `_shared/rimborsoAi.ts`. Scrive una riga di rimborso, mai cancellare la riga.
- **Credito finito dopo la chiamata**: diventa un debito (`ai_debiti`), scalato da solo
  alla ricarica o all'omaggio successivo. `reason = 'a_debito'` dalla strada diretta non
  è un addebito mancato: chi controlla `charged` deve accettarlo.
- **Embedding regalati**: modello `*embed*` → registrato a 0. Non controllare il credito
  prima di un embedding.
