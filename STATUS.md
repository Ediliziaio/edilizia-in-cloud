# STATUS — MP-MCP Sistema agentico EiC

Branch: `claude/mcp-sistema-agentico-20261211` (worktree dedicato, da `origin/main`
@ `f63eb254ac`). Riferimento: `MP-MCP Sistema agentico EiC.docx` (v1, 11/12/2026).

Legenda stato: `da fare` · `in corso` · `fatto` · `verificato` (verificato solo
dal titolare, da chat, connettore EIC_ADMIN — sezione 12 del documento).

## Fase 0 — Inventario e riproduzione errori

**Stato: fatto** (in attesa di verifica). Nessuna modifica a codice o database:
solo letture.

### Inventario strumenti attuali

| File | Strumenti | Come sono fatti |
|---|---|---|
| `supabase/functions/platform-mcp/index.ts` (`TOOLS_MANUALI`) | ~25 scritti a mano (crea_attivita, invia_email, cerca_commesse, crea_commessa, stato_invio, …) | `admin.from(...)` diretto col service role |
| `platformTools.ts` (`PLATFORM_TOOLS`) | 16: statistiche_piattaforma, andamento_mrr, aziende_piattaforma, scheda_azienda_piattaforma, insoluti, lista_piani, salute_piattaforma, registro_attivita, aziende_a_rischio, assistenza_aperta, crea_azienda, cambia_stato_azienda, proroga_prova, cambia_piano, regala_piano, aggiungi_crediti_ai | `conSuperadmin()` + `chiama()` → RPC `mcp_superadmin_chiama` per quelli admin_*; crea_azienda/cambia_piano riusano `_shared/creaAzienda.ts` e `_shared/changeCompanyPlan.ts` |
| `aziendaTools.ts` (`AZIENDA_TOOLS`) | 26: preventivi, agenda, fatture, planimetrie, email, whatsapp, importazione computo, … | `admin.from(...)` diretto |
| `silvioTools.ts` (ponte `silvio_tool_*`, `PONTE_SILVIO_TOOLS`) | 39 definizioni dichiarative (`{ name, rpc, scope, injectUser? }`) che chiamano RPC `silvio_tool_*` | Stesso meccanismo del ponte di piattaforma: un adattatore unico |

Totale: **~106 strumenti** registrati in `TOOLS` (index.ts riga ~634).
`permessiStrumenti.ts` (`REGOLE_STRUMENTI`, 179 righe) elenca i permessi per
ruolo; qualunque strumento assente è negato a tutti tranne gli amministratori
(fail-closed, confermato leggendo il file).

### Riproduzione P0 — causa confermata con una prova dal vivo

Ho eseguito `mcp_superadmin_chiama` impostando `SET LOCAL ROLE service_role`
(esattamente il ruolo con cui PostgREST esegue le chiamate della service-role
key usata dal server MCP), per sessione SQL isolata, sola lettura, nessuna
scrittura:

```sql
set local role service_role;
select public.mcp_superadmin_chiama('<super_admin>'::uuid, 'home_soldi', '{}'::jsonb);
-- ERROR: 42501: Authenticated resource-aware reader required
--   PL/pgSQL function admin_home_soldi() line 1 at RAISE
--   PL/pgSQL function mcp_superadmin_chiama(uuid,text,jsonb) line 15
```

**Causa esatta** (letta da `pg_get_functiondef`, non dal file di migrazione —
la sorgente in produzione è quella viva):

```sql
-- dentro admin_home_soldi() (non SECURITY DEFINER):
IF private.commercial_rpc_restricted(NULL, ARRAY[]::uuid[]) THEN
  IF coalesce(current_setting('role',true),'')<>'authenticated'
     OR current_user<>'authenticated' OR auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';
  END IF;
  ...
```

`mcp_superadmin_chiama` è `SECURITY DEFINER` di proprietà `postgres`. Durante
la sua esecuzione, **`current_user` diventa `postgres`** (il proprietario),
mentre il GUC di sessione `role` resta quello impostato da PostgREST per la
richiesta (`service_role`, non toccato dal `set_config` interno, che agisce
solo su `request.jwt.claims`/`request.jwt.claim.sub`). Il controllo pretende
**sia** `current_setting('role')='authenticated'` **sia** `current_user='authenticated'`:
nessuna delle due è vera, quindi il wrapper rifiuta sempre, indipendentemente
da chi chiama. `SET ROLE` non è ammesso dentro la funzione per correggerlo da
dentro (conferma dell'ipotesi del documento, sezione 4).

**Risultato per ciascun `p_cosa`** (stessa prova, uno alla volta):

| `p_cosa` | Funzione chiamata | Esito | Wrapper |
|---|---|---|---|
| `home_soldi` | `admin_home_soldi` | **42501** | sì |
| `home_aziende` | `admin_home_aziende` | **42501** | sì |
| `home_outreach` | `admin_home_outreach` | ok | no (confermato: nessun wrapper) |
| `salute` | `admin_platform_health` | **42501** | sì |
| `errori` | `admin_errori_raggruppati` | **42501** | sì |
| `audit` | `admin_audit_search` | **42501** | sì — **non documentato nel masterprompt**, scoperto ora: anche `registro_attivita` è rotto, non solo i tre citati |
| `cambia_stato` / `proroga_prova` / `regala_piano` | `admin_azienda_*` | non provate (azioni di scrittura reali: da provare in transazione annullata, non ancora fatto) | da verificare |

**Correzione al documento (sezione 4):** gli strumenti rotti da P0 sono
**quattro**, non tre: `statistiche_piattaforma`, `aziende_a_rischio`,
`salute_piattaforma` **e `registro_attivita`** (tutti e quattro passano da
`chiama()` verso una `p_cosa` che finisce nel wrapper). `assistenza_aperta`
infatti funziona perché legge le tabelle direttamente, senza passare dal ponte
— confermato.

### Errori storici 422/500 (api_usage_log, 10/07/2026)

`api_usage_log` **non salva** il corpo della richiesta né il messaggio
d'errore (colonne: `id, api_key_id, company_id, endpoint, method, status_code,
response_time_ms, ip_address, created_at, grant_id`): non si può leggere la
causa esatta da lì. Letto invece il codice di `index.ts`:

- **`invia_email` → 422**: in `index.ts`, 422 è riservato a `ToolError`, cioè
  un rifiuto "di dominio" voluto (`to` non valido, `subject` mancante, html/text
  assenti, o invio rifiutato dal provider). **Non è un difetto**: è la convalida
  che funziona. Nessuna azione.
- **`crea_attivita` → 500**: 500 è riservato a un errore **non** `ToolError`
  (eccezione grezza, es. del database). L'handler fa
  `admin.from("tasks").insert(...).select(...).single()` — lo stesso pattern
  "INSERT…RETURNING" che CLAUDE.md descrive come causa della "riga appena
  creata non esiste ancora" (sezione dedicata, bug corretto il 02/12/2026 su
  altre tabelle). Il client qui è il **service role**, che in Supabase bypassa
  le regole RLS di default: quindi **non** è lo stesso bug delle regole RLS.
  La chiamata del 09/12/2026 (stesso strumento, stessa rotta) è andata a buon
  fine con 200. Senza il corpo della richiesta originale non si può escludere
  con certezza un errore di parametri lato test; **da fare in P0**: una
  chiamata di prova dal vivo a `crea_attivita` oggi per confermare che
  funziona, e valutare se loggare (senza segreti) i parametri delle chiamate
  falliti in `api_usage_log` per il futuro.

Le tre azioni di scrittura sono state provate in transazione annullata, su
**Demo Azienda 2 S.r.l.** (mai su un'azienda vera), impersonando il super
admin via `SET LOCAL ROLE service_role`:

| `p_cosa` | Funzione | Esito |
|---|---|---|
| `cambia_stato` | `admin_azienda_cambia_stato` | ok (`cambiato:false`, stato già `active`) |
| `proroga_prova` | `admin_azienda_proroga_prova` | ok |
| `regala_piano` | `admin_regala_piano` | ok |

Confermato: queste tre **non hanno il wrapper commerciale** (controllano solo
`admin_ha_uno_di`/`admin_azienda_consentita` via `auth.uid()`, che
`mcp_superadmin_chiama` imposta correttamente con `set_config`): funzionano
già oggi. Il blocco P0 riguarda solo le **quattro letture** della tabella sopra.

### Non ancora fatto in Fase 0

- Test automatico "chiama ogni strumento registrato, in entrambi gli ambiti,
  fallisce su un 42501 inatteso" (passo 2 della sezione 4): non scritto — è
  lavoro della Fase 1, non solo lettura.
- Prova dal vivo di `crea_attivita` per chiudere il dubbio sul 500 storico:
  rinviata perché scriverebbe una riga vera in `tasks` su un'azienda reale;
  da fare in Fase 1 su un'azienda demo, o con un INSERT di prova annullato.

## Fase 1 · P0 — Sblocco dei sei strumenti

**Stato: fatto** (in attesa di verifica — sezione 12 del documento: la fa
Florin da chat, connettore EIC_ADMIN). Applicata al database con
`apply_migration`, versione riallineata, file salvato nel repository.

### Cosa è cambiato

Un'unica migrazione,
[`20290901660000_mcp_superadmin_chiama_sblocco_wrapper_commerciale.sql`](supabase/migrations/20290901660000_mcp_superadmin_chiama_sblocco_wrapper_commerciale.sql):
`CREATE OR REPLACE FUNCTION public.mcp_superadmin_chiama`, cambiati solo i
5 rami rotti (`home_soldi`, `home_aziende`, `salute`, `errori`, `audit`).
Nessun'altra funzione, vista, RLS o tabella toccata.

### Revisione di sicurezza (guardiano-accessi)

Consultato **prima** di scrivere SQL, come richiesto dal masterprompt.
Ha confermato causa e sicurezza dell'approccio (chiamare il corpo "raw",
che ha il proprio controllo `is_super_admin(auth.uid())`, bypassando una
guardia che — ha anche dimostrato dal vivo — è **irraggiungibile per
costruzione** da un ponte `SECURITY DEFINER`: cambiare il GUC `role` da
dentro una funzione security-definer è vietato da Postgres stesso
("cannot set parameter "role" within security-definer function").

Ha anche segnalato un rischio nella sua prima proposta: i nomi dei corpi
"raw" (`commercial_raw_rpc_642617` ecc.) sono generati da un sistema fuori
dal repository, e la sua migrazione li scriveva a mano — rischio di
disallineamento silenzioso se quelle funzioni vengono rigenerate.

**Correzione applicata rispetto alla sua proposta:** i suffissi non sono
scritti a mano in nessun punto della migrazione finale. Verificato che il
suffisso **è l'OID** del wrapper pubblico (`to_regprocedure('public.admin_home_soldi()')::oid`
= `642617`, confermato dal vivo) — e `CREATE OR REPLACE FUNCTION` non
cambia l'OID. La migrazione risolve quindi il nome del raw a runtime
(`to_regprocedure(...)::oid`, via `EXECUTE` dinamico), per tutti e 5 i
rami: zero suffissi scritti a mano, zero rischio di disallineamento
silenzioso. Solo per `home_soldi` resta una piccola duplicazione
necessaria (la stessa aggregazione di `admin_home_soldi`, letta dalle
stesse fonti `mv_company_metrics`/`v_insoluti`) perché il suo raw chiama al
suo interno un'ALTRA funzione con la stessa guardia irraggiungibile
(`get_platform_consumption_summary`) — anche qui il nome del raw annidato
è risolto dinamicamente, non scritto a mano.

### Prova dal vivo dopo la correzione (transazione annullata, prima dell'apply)

Tutti e 5 i rami testati con `SET LOCAL ROLE service_role` (stessa
condizione della service-role key usata dal server MCP): nessun 42501,
dati corretti (es. `home_soldi` → `tool_a_costo_mese: 40.03`, numero
plausibile). Dopo `apply_migration`, la funzione è live.

### Correzione al documento (sezione 4), aggiornata dopo l'indagine completa

Gli strumenti sbloccati sono **sei**, non tre né quattro:
`statistiche_piattaforma`, `aziende_piattaforma`, `scheda_azienda_piattaforma`,
`salute_piattaforma`, `registro_attivita`, `aziende_a_rischio` — i primi tre
e `aziende_a_rischio` chiamano `home_soldi`/`home_aziende`, non menzionati
tutti nel documento originale.

### Test di contratto (sostituisce il "passo 2" sulla correzione P0)

Scritto
[`src/test/logic/mcpSuperadminChiamaRawRpcDinamico.test.ts`](src/test/logic/mcpSuperadminChiamaRawRpcDinamico.test.ts):
8 casi, PGlite, nessuna tabella/vista vera (fixture minime). Prova che:
- i 5 rami riparati chiamano il raw risolto dall'OID, non il wrapper;
- `home_soldi` ricalcola l'aggregato e risolve anche il raw annidato di
  `get_platform_consumption_summary`;
- la risoluzione **sopravvive a un cambio di OID** (DROP+CREATE sul raw
  annidato): home_soldi lo ritrova comunque, senza suffisso scritto a mano;
- se il raw atteso manca del tutto, la chiamata **fallisce rumorosamente**
  (mai un vecchio risultato restituito in silenzio).

Aggiunto alla **prima tranche** di `test:critical` (non in coda — vedi
[[feedback_test_critical_argomenti_in_coda]]): verificato il conto prima/dopo
sull'intera tranche, non solo sul file nuovo — 44→45 file, 1058→1066 test,
stessi 2 rossi preesistenti (`feaFlussoReale`, `pagineTokenSenzaControlloCommerciale`),
non mio né di questa correzione.

Non è il test esaustivo "chiama ogni strumento registrato, in entrambi gli
ambiti" descritto nel documento (sezione 4): quello richiede una chiamata
HTTP vera al server deployato o una base PGlite con le viste/tabelle vere —
lavoro d'infrastruttura più ampio, più adatto alla matrice di prova della
sezione 10 (Fase 2). Qui era più utile un test mirato e verificabile subito
sulla correzione specifica.

### Non ancora fatto in Fase 1

- Verifica finale di Florin da chat (sezione 12): non ancora fatta — è sua,
  non mia.

## Fase 2 · P1 — Paletti, assistenza, automazioni, CRM, marketing/vendita

**Stato: in corso.** Ordine seguito (sezione 11 del documento): prima i
paletti (sezione 9), poi il resto. Dentro i paletti, punto 1 di 7 fatto;
gli altri 6 ancora da fare (vedi sotto).

### P1-E punto 1 — Livello "proponi" per i connettori OAuth

**Stato: fatto** (lato server e migrazione; in attesa di verifica — sezione
12, la fa Florin da chat). Terzo livello tra "consulente" (sola lettura) e
"operativo" (scrive subito): un connettore a livello "proponi" vede e
"autorizza" gli strumenti di scrittura come se fosse operativo, ma la
scrittura non esegue — finisce in coda per l'approvazione di un
amministratore ed esegue una sola volta quando approvata, tramite lo
stesso `tool.handler` della chiamata diretta (nessuna logica duplicata).

**Cosa è cambiato:**
- `lib.ts` — `KeyCtx.livello` (solo OAuth, le chiavi API non hanno livello);
  `scopesPerLivello` tratta `"proponi"` come `"operativo"`.
- `index.ts` — tre aggiunte: (1) `ctx.livello` popolato nel ramo OAuth; (2)
  intercettazione in `tools/call`, **dopo** `mcp_reserve_tool_call` (rate
  limit/dedup/idempotenza restano quelli di sempre) e **prima** di
  `tool.handler`: se `ctx.livello === "proponi"` e lo strumento scrive,
  chiama `agente_azione_coda` e risponde "in attesa di approvazione" invece
  di eseguire — la stessa risposta torna se la richiesta è ripetuta con lo
  stesso `request_id` (cache di `mcp_tool_requests`); (3) nuovo metodo
  interno `"interno/agente_esegui"`, non esposto in `tools/list`, protetto
  da un segreto a confronto costante (header `x-mcp-agente-secret` contro
  `Deno.env.get("MCP_AGENTE_INTERNAL_SECRET")`, come `cronAuth.ts`): reclama
  atomicamente l'azione approvata (`agente_azione_reclama`, una sola
  esecuzione anche a sveglie doppie), **ricostruisce un KeyCtx fresco** da
  `mcp_oauth_grants` (rilegge revoca/scope al momento dell'esecuzione, non
  quello salvato in coda) e richiama `visibile()`/`negatoAllAttore()` prima
  di eseguire — stessi controlli della chiamata diretta.
- Migrazione
  [`20290901661000_mcp_livello_proponi.sql`](supabase/migrations/20290901661000_mcp_livello_proponi.sql):
  vincolo `mcp_oauth_grants_livello_check` esteso; tabella
  `private.agente_azioni_in_attesa` — **in `private`, chiusa del tutto**
  (RLS attiva, zero policy, zero grant ad `authenticated`/`anon`), sul
  modello già in uso in questo progetto per code di approvazione sensibili
  (`private.operations_approval_receipts`), non una tabella `public` con
  RLS — scelta del guardiano-accessi, non la mia proposta iniziale; 6
  funzioni `SECURITY DEFINER` (`agente_azione_coda`, `agente_azioni_lista`,
  `agente_azione_decidi`, `agente_azione_reclama`, `agente_azione_completa`,
  `agente_azioni_manutenzione`) + trigger di sveglia via `pg_net` + cron di
  manutenzione ogni 5 minuti (scade l'`in_attesa` oltre scadenza, ritenta la
  sveglia persa — stessa classe di guasto silenzioso di
  `outreach-imap-poll`/EarlyDrop); `mcp_reserve_tool_call` aggiornato per
  dare a "proponi" gli stessi scope di "operativo".
- Nuovo segreto nel Vault `mcp_agente_internal_secret` **e** variabile
  d'ambiente della edge function `MCP_AGENTE_INTERNAL_SECRET` (impostata
  con `supabase secrets set`, con conferma esplicita del titolare — il CLI
  l'ha chiesta perché muta la produzione).
- `aiConnector.ts`/`OAuthConsent.tsx` — terza card "proponi" nella pagina di
  consenso OAuth (azienda e piattaforma), con la spiegazione che gli invii
  finiscono in coda da approvare.

**Revisione di sicurezza (guardiano-accessi):** disegno e migrazione
rivisti **prima** di applicare, non dopo — 19 controlli in transazione
annullata, impersonando utenti veri: accodamento idempotente (stesso
`request_id` → stessa riga, `request_id` riusato con parametri diversi →
rifiutato); decisione negata a staff non admin e ad admin di un'altra
azienda, concessa all'admin giusto, bloccata in doppio; reclamo atomico (e
doppio reclamo bloccato); completamento (e doppio completamento bloccato);
lista visibile solo all'admin; ambito piattaforma riservato al
`super_admin`; una chiave API non passa mai dalla coda; **incluso un
INSERT vero con RETURNING** (non solo una SELECT), per la regola "la riga
appena creata non esiste ancora" di questo progetto — qui non si applica,
verificato dal vivo, perché la tabella non ha policy RLS e le funzioni
sono `SECURITY DEFINER` di proprietà della migrazione (bypassa RLS come
proprietario, indipendentemente).

**Limite noto, non ancora risolto:** uno strumento che richiede
`ctx.tokenUtente` (alcuni in `aziendaTools.ts`, per agire con la sessione
dell'utente invece del service role) non può eseguire nel percorso
"proponi": il token OAuth originale non si conserva (conservarlo sarebbe un
segreto in chiaro) e manca al momento dell'esecuzione approvata. Fallisce
con un `ToolError` chiaro, registrato come azione "fallita" — non
un'esecuzione a metà né un fallimento silenzioso — ma quello strumento, in
pratica, non è utilizzabile a livello "proponi" oggi. Da documentare
all'utente nella pagina "Da approvare" quando arriverà.

**Test:** due nuovi, nella **prima tranche** di `test:critical` (non in
coda — vedi [[feedback_test_critical_argomenti_in_coda]]) — verificato il
conto prima/dopo sull'intera tranche, non solo sui due file nuovi: 45→47
file, 1066→1082 test. Un solo rosso, preesistente e non mio
(`pagineTokenSenzaControlloCommerciale`, timeout nella scansione di tutte
le migrazioni — stesso test già rosso nel primo giro di Fase 0/1, flaky,
non legato a questa correzione):
- [`agenteLivelloProponiAccessi.test.ts`](src/test/security/agenteLivelloProponiAccessi.test.ts)
  — contratto SQL del guardiano-accessi (accessi, idempotenza, ambito).
- [`agenteLivelloProponiIndexTs.test.ts`](src/test/security/agenteLivelloProponiIndexTs.test.ts)
  — contratto sul testo di `index.ts`/`lib.ts`: ordine
  prenotazione→coda→handler, segreto a tempo costante prima
  dell'autenticazione normale, ricostruzione fresca del ctx all'esecuzione,
  header del segreto combaciante con quello della migrazione — non solo
  "il codice c'è", anche "non si può rimettere il difetto in silenzio".

**Fatto dopo, in questa stessa sessione:** la pagina "Da approvare" (vedi
punto 2 sotto).

**Ancora da fare per questo punto:** verifica end-to-end vera (un
collegamento "proponi" che tenta un invio, non eseguito, poi approvato ed
eseguito una sola volta) — il server deployato non ha ancora questo codice
(va in produzione al prossimo push su `main`), quindi non è provabile
contro l'edge function reale finché non è mersa; provata finora solo la
logica (i due test di contratto) e il disegno SQL (19 controlli del
guardiano-accessi in transazione annullata).

### P1-E punto 2 — Pagina "Da approvare" (admin e azienda)

**Stato: fatto.** Componente condiviso
[`ApprovazioniAgente.tsx`](src/components/integrations/ApprovazioniAgente.tsx)
(lista "in attesa" con Approva/Rifiuta e motivo facoltativo, lista "decise
di recente" con esito), via le RPC `agente_azioni_lista`/`agente_azione_decidi`
della migrazione del punto 1 — mai una select sulla tabella `private`, che
non ha grant per `authenticated`. Un riepilogo generico dell'azione (chi è
il destinatario, oggetto/testo) letto dagli `args` con un elenco di campi
noti (`to`, `destinatario`, `telefono`, `email`, `oggetto`, `testo`…), non
specifico per uno strumento. Niente realtime (la tabella è chiusa anche a
chi è autenticato): un controllo ogni 20 secondi.
- Azienda: [`SettingsDaApprovare.tsx`](src/pages/azienda/settings/SettingsDaApprovare.tsx),
  route `/azienda/impostazioni/da-approvare` (solo admin —
  `agente_azione_decidi` richiede `mcp_e_admin_azienda`), voce di menu in
  `navigazioneImpostazioni.tsx`, classificata come "sempre disponibile" in
  `pianoImpostazioni.ts` (non legata a un piano a pagamento, come
  "Integrazioni").
- Superadmin: nuova sezione "Da approvare" dentro
  `AdminSettingsIntegrations.tsx` (ambito "piattaforma", `company_id` null),
  accanto ad "Assistenti AI".
- Niente traduzioni: questi file, come `AdminAssistentiAi.tsx` (il suo
  gemello già esistente), non sono in `BLOCCHI_UFFICIO` — testo italiano
  diretto, nessun `t()`/`useT()`, per non dover tradurre in 8 lingue senza
  bisogno (vedi [[feedback_frasi_nuove_otto_lingue]]).
- Non costruito: un contatore/badge "N in attesa" nella sidebar (azienda non
  ha un badge system paragonabile a `ActionProposalsBadge`/
  `useAdminSidebarBadges.ts` per questa coda specifica; rimandato, non
  blocca l'uso — la pagina mostra il conteggio al suo interno).

### P1-E punto 3 — Interruttore generale (pausa di tutti i collegamenti)

**Stato: fatto.** `companies.mcp_collegamenti_in_pausa` (ambito azienda) e
`platform_settings.key='mcp_collegamenti_piattaforma_in_pausa'` (ambito
piattaforma, valore non segreto). Il blocco vero sta in una sola riga di
`mcp_authorize_principal`, **prima** del controllo super_admin: una pausa
azzera `v_actor` esattamente come una revoca, quindi blocca lettura e
scrittura, consulente/proponi/operativo, **senza eccezioni di ruolo** — un
collegamento del super_admin scoped a un'azienda in pausa si blocca
comunque (provato: A6 nella tabella del guardiano-accessi sotto). RPC
`mcp_collegamenti_pausa_imposta(p_company_id, p_ambito, p_in_pausa)`, non
passa da `mcp_authorize_principal` (non richiede un collegamento
esistente): autorizzata solo ad admin dell'azienda per l'ambito "azienda",
solo a `super_admin` per "piattaforma". UI:
[`PausaCollegamentiAi.tsx`](src/components/integrations/PausaCollegamentiAi.tsx),
un interruttore in testa alla pagina "Da approvare" di entrambe le aree.

### P1-E punto 4 — Tetti per strumento e per destinatario

**Stato: fatto (backend); non costruita una UI per configurarli.** Due
colonne nuove, solo su `mcp_oauth_grants` (le chiavi API non le hanno, per
scelta del masterprompt): `tetto_per_strumento jsonb` (es.
`{"invia_email": 50}`, tetto/24h per quello strumento) e
`tetto_destinatario_giorno integer` (tetto/24h verso lo stesso
destinatario, qualunque strumento, sempre con quel collegamento — non tra
collegamenti diversi). `mcp_tool_requests` riceve due colonne nullabili
(`tool_name`, `destinatario`, con due indici parziali) per poter contare,
non una seconda tabella di log. `mcp_reserve_tool_call` cambia firma (8→10
parametri, i due nuovi opzionali e in coda: un chiamante vecchio continua a
funzionare identico, nessun tetto nuovo si applica senza
`tool_name`/`destinatario`) — droppata esplicitamente prima di ricrearla
(sicuro: solo `service_role` ha `EXECUTE`, mai PostgREST). `index.ts` calcola
`tool.name` e un `destinatario` generico (`destinatarioDaArgs`, stessa logica
di riepilogo della pagina "Da approvare": `to`/`destinatario`/`telefono`/
`numero`/`email`) e li passa a `mcp_reserve_tool_call` per OGNI chiamata —
i tetti si applicano quindi anche a un livello "proponi" prima che l'azione
venga accodata, non solo a chi esegue subito.
- **Non costruito:** una UI per impostare `tetto_per_strumento`/
  `tetto_destinatario_giorno` su un collegamento — oggi si scrivono solo con
  un UPDATE diretto su `mcp_oauth_grants` (protetto dalle policy esistenti
  per il titolare/admin del collegamento). Il default (nessuna riga in
  `tetto_per_strumento`, `tetto_destinatario_giorno` NULL) è "nessun tetto
  per strumento/destinatario", cioè il comportamento di oggi — restano
  comunque i tre tetti globali esistenti. Da fare: un editor nella pagina
  di consenso/gestione del collegamento.

**Revisione di sicurezza (guardiano-accessi), punti 3 e 4:** 19 prove in
una transazione annullata (887 righe di `mcp_tool_requests`, 177 di
`companies`, tutto tornato invariato), su utenti veri cercati dal
database — admin di due aziende diverse, un dipendente, un super_admin:
pausa azienda on/off per admin proprio/altrui/dipendente; **grant di un
super_admin scoped a un'azienda in pausa comunque bloccato** (nessuna
eccezione di ruolo); pausa piattaforma indipendente dalla pausa azienda
(provato nei due versi); `mcp_collegamenti_pausa_imposta` negata ad admin
di un'altra azienda e a dipendente non admin, concessa all'admin giusto e
al super_admin per l'ambito piattaforma, rifiutata su ambito non valido;
tetto per strumento bloccato alla soglia configurata e non su un altro
strumento; tetto per destinatario bloccato alla soglia e non su un
destinatario diverso; grant senza tetti e chiavi API (che non hanno le
colonne) non toccati dai parametri nuovi; dedup e i tre tetti esistenti
(per-minuto/per-giorno/sensibili) invariati.

**Test:** nuovo file
[`agenteTettiPausaIndexTs.test.ts`](src/test/security/agenteTettiPausaIndexTs.test.ts)
(6 prove), nella prima tranche di `test:critical` — verificato il conto
sull'intera tranche: 47→48 file, 1082→1088 test, **tutti verdi questa
volta** (il test preesistente flaky `pagineTokenSenzaControlloCommerciale`,
rosso nell'ultimo giro, è passato in questo — confermato non è un
regresso di questa modifica, solo instabilità nota). Una correzione
necessaria durante l'aggiunta: la nuova pagina `/azienda/impostazioni/da-approvare`
andava classificata in `pianoImpostazioni.ts` (`SEMPRE_DISPONIBILI`),
altrimenti `impostazioniDelPiano.test.tsx` segnalava giustamente una
pagina "fuori dalla classificazione" — fatto.

### P1-E punto 5 — Riepilogo giornaliero al titolare

**Stato: fatto.** Migrazione `20290901710000_agente_azioni_riepilogo_giornaliero.sql`:
`public.agente_azioni_riepilogo_giornaliero(p_company_id uuid, p_ore integer
DEFAULT 24)`, `STABLE SECURITY DEFINER`, ritorna un conteggio per `stato`
(in_attesa/approvata/rifiutata/scaduta/eseguita/fallita) sulle righe
dell'azienda create nelle ultime `p_ore` ore, più un elenco minimo
(`tool_name`, `stato`, `creato_il` — MAI `args`/`esito`, che possono
contenere dati dell'azienda) delle azioni ancora `in_attesa` da più di 6
ore. Solo ambito "azienda" (il morning brief non ha un destinatario
piattaforma da svegliare ogni giorno).
- **Il punto critico era il GRANT, non un controllo interno:** la funzione
  non può usare `agente_azioni_lista` (dipende da `auth.uid()`, sempre NULL
  da service_role) né aggiungere un `IF` che distingua il chiamante — su
  Postgres il privilegio EXECUTE si controlla PRIMA che il corpo parta.
  `REVOKE ALL ... FROM PUBLIC, anon, authenticated` + `GRANT EXECUTE ...
  TO service_role`: un GRANT ad `authenticated` avrebbe lasciato un admin
  passare il `company_id` di un'ALTRA azienda, perché la funzione è
  SECURITY DEFINER su una tabella senza alcuna policy RLS.
- **Revisione (guardiano-accessi), in transazione annullata:** righe finte
  inserite per un'azienda reale (2 `in_attesa` — una di 1h, una di 10h — 1
  `approvata` di 2h, 1 `eseguita` ma vecchia di 30h, fuori dalla finestra
  di 24h); chiamata da `service_role` → conteggi esatti, `eseguita` non
  contata (fuori finestra), `in_attesa_vecchie` con solo la riga oltre le
  6h; chiamata da un admin `authenticated` della stessa azienda →
  `insufficient_privilege` (non zero righe silenziose); chiamata da `anon`
  → `insufficient_privilege`. Dopo il rollback, confermato che la funzione
  non è rimasta nel database reale prima dell'`apply_migration` vero.
- **Collegamento:** `silvio-morning-brief/index.ts`, funzione
  `riepilogoAzioniAgente`, chiamata nello stesso punto e con lo stesso gate
  di `prepareActionableProposals`/`d.piano.azioniPronte` (solo
  amministratori — un dato dell'intera azienda). Se ci sono azioni in
  attesa, aggiunge una riga ai `dataParts` che arrivano al modello (quante,
  quante da più di 6 ore, dove approvarle) — mai testo libero dagli `args`.
- **Correzione a un test preesistente:** `agenteLivelloProponiAccessi.test.ts`
  cercava "l'ultima migrazione che NOMINA `private.agente_azioni_in_attesa`"
  per controllarne i permessi — con la nuova migrazione (che la NOMINA solo
  per leggerla in una SELECT, senza toccarne i permessi) il test prendeva il
  file sbagliato e si rompeva. Corretto a "l'ultima migrazione che la
  RIVENDICA con un `REVOKE ALL`" — stesso controllo, non più tratto in
  errore da chi la legge soltanto.
- **Test:** nuovo file
  [`agenteRiepilogoGiornalieroBrief.test.ts`](src/test/security/agenteRiepilogoGiornalieroBrief.test.ts)
  (5 prove), nella prima tranche di `test:critical` — 48→49 file, 1088→1093
  test, tutti verdi; `deno check` pulito su `silvio-morning-brief/index.ts`.

**Fatto:** documentazione della scelta rinnovo-token-OAuth-vs-chiave-API
per agenti non sorvegliati —
[`docs/mcp-oauth-vs-chiave-api-agenti-non-sorvegliati.md`](docs/mcp-oauth-vs-chiave-api-agenti-non-sorvegliati.md).

**P1-E (sezione 9, "Paletti per l'agente") è completa**, con un unico
scarto consapevole: `dry_run` sulle scritture massive non è costruito come
infrastruttura (nessuno strumento registrato oggi è "massivo" in quel
senso — righe/voci di UN documento, come `crea_bozza_fattura`, non
contano), solo documentato in `lib.ts` come convenzione per quando ne
arriverà uno. E una UI non costruita (configurare `tetto_per_strumento`/
`tetto_destinatario_giorno` su un collegamento — vedi punto 4 sopra).

**P1 è completo.** Marketing e vendita (sezione 11, P1-D, l'ultimo sotto-punto)
è fatto — vedi la sua sezione più sotto.

### P1-A — Chat di assistenza

**Stato: fatto** (in attesa di verifica). Due domini distinti del masterprompt,
costruiti entrambi in
[`supabase/functions/platform-mcp/assistenzaTools.ts`](supabase/functions/platform-mcp/assistenzaTools.ts)
(file nuovo, 10 strumenti), wired in `index.ts`/`permessiStrumenti.ts`:

**1. SLA — difetto reale trovato e corretto, non solo investigato.**
`support_conversations.sla_response_due_at`/`sla_resolution_due_at`/
`first_response_at` esistevano da prima come colonne ma **nessuna funzione o
cron le scriveva mai** (verificato con una ricerca esaustiva su `prosrc` di
tutte le funzioni `public`/`private` e su `cron.job`: zero risultati). Lo
strumento `assistenza_aperta` già esistente legge `sla_response_breached`
credendo sia calcolato: è sempre `false`, sempre stato un falso negativo.
Nessun audit su queste tre tabelle (`central_audit_log` non le copre): non si
può dire quanto questo abbia influenzato rapporti passati, solo che il buco
c'era.

Corretto **senza un cron nuovo** (vedi sezione "Cron e pg_net" di
CLAUDE.md): estesa la funzione trigger già esistente
`handle_support_message_conversation()` — migrazione
[`20290901720000_sla_chat_assistenza_piattaforma.sql`](supabase/migrations/20290901720000_sla_chat_assistenza_piattaforma.sql),
rivista e provata dal guardiano-accessi in transazione annullata con INSERT
veri (prima apertura, prima risposta, riapertura, messaggio normale: tutti i
casi provati prima/dopo) — su `support_messages`: alla prima apertura imposta
le due scadenze (**4h risposta / 48h risoluzione — default mio, non richiesto
da un valore preciso nel masterprompt, non configurabile per azienda in
questo giro**, costanti isolate nel corpo della funzione); alla riapertura
(stesso ramo che già rimetteva lo stato a 'open') azzera `first_response_at`
e rimette le scadenze; alla prima risposta `super_admin` imposta
`first_response_at` una sola volta (non si sovrascrive dopo). Le colonne
booleane `sla_*_breached` **non sono più scritte da nessuno**: restano in
tabella ma `assistenza_leggi`/`assistenza_aperta` calcolano "superato" al
volo da `first_response_at`/`sla_*_due_at` — un booleano scritto una volta e
mai aggiornato torna falso col tempo, lo stesso guasto di partenza.

Verifica di sicurezza fatta insieme (non solo la migrazione): `service_role`
ha `rolbypassrls = true` — le policy RLS di `support_tickets`/
`support_conversations`/`support_messages` **non proteggono in alcun modo**
gli strumenti MCP, che girano con quel client. Il filtro
`.eq("company_id", ctx.company_id)` scritto a mano nei gestori TypeScript
dei nuovi strumenti ambito azienda è **l'unica barriera reale** — non c'è
difesa in profondità dietro, trattato di conseguenza.

Test di contratto:
[`slaChatAssistenzaPiattaforma.test.ts`](src/test/logic/slaChatAssistenzaPiattaforma.test.ts)
(5 prove, rilegge l'ultima `CREATE OR REPLACE FUNCTION` dalle migrazioni
applicate, non un file fisso), nella prima tranche di `test:critical`.

**2. Sei strumenti ambito piattaforma** (scope `platform:read`/
`platform:write`, nessuna riga in `permessiStrumenti.ts`: come tutti gli
altri strumenti di piattaforma, riservati al super admin dallo scope
stesso): `assistenza_leggi` (messaggi, priorità, stato, SLA calcolato al
volo, attività CRM collegata), `assistenza_risposte_pronte`
(`support_canned_responses`), `assistenza_rispondi` (**`conferma: true`**:
scrive in chat come `super_admin`, stesso INSERT di
`AdminSupportChatSheet.tsx`), `assistenza_chiudi`/`assistenza_riapri` (stesso
upsert `onConflict: company_id` della pagina admin, con lo stesso messaggio
di sistema automatico alla risoluzione — "stessa strada della pagina", non
una logica duplicata), `assistenza_priorita`, `assistenza_crea_task` (crea
un'attività su `tasks` con `company_id = PLATFORM_COMPANY_ID`, un
marcatore testuale `[conversazione:<id azienda>]` nelle note — nessuna FK
tra `support_conversations` e le attività CRM, quindi nessun'altra scelta
per "collegare" senza una colonna nuova).

**3. Quattro strumenti ambito azienda** per `support_tickets` (i ticket che
l'azienda riceve dai SUOI clienti via WhatsApp — tabella diversa e senza
relazione con la chat sopra; apribili oggi solo da
`assistenza-ai-processor`, **mai aggiornati da nessun codice prima di
oggi**): `lista_ticket_assistenza`/`ticket_assistenza` (`can_view_tickets`),
`chiudi_ticket_assistenza`/`riapri_ticket_assistenza` (`can_edit_tickets` —
stesso permesso già usato da `crea_reclamo` sulla stessa tabella). Colonna
nuova `support_tickets.note_risoluzione` (nullable, stessa migrazione sopra)
per annotare come è stato risolto.

**Scarto consapevole, dalla sezione 3 del masterprompt ("fuori ambito:
WhatsApp e SMS"):** nessuno strumento manda nulla al cliente dell'azienda.
`chiudi_ticket_assistenza` registra solo una nota interna — il canale con
cui il cliente ha scritto (WhatsApp) resta fuori, di proposito, non per
dimenticanza.

**Test:** `mcpConnectorSafety.test.ts` esteso (`assistenzaTools.ts` incluso
nell'aggregato di sorgenti, conteggio strumenti 98→102);
`slaChatAssistenzaPiattaforma.test.ts` nuovo. Prima tranche di
`test:critical`: 51 file, 1138 test, tutti verdi. `deno check` pulito su
`platform-mcp/assistenzaTools.ts` (il grafo intero di
`platform-mcp/index.ts` fallisce su un errore preesistente e non collegato,
`shared/planimetrie/modelliArredo`, non toccato in questa fase).

### P1-B — Automazioni

**Stato: fatto** (in attesa di verifica). Dieci strumenti in
[`supabase/functions/platform-mcp/automazioniTools.ts`](supabase/functions/platform-mcp/automazioniTools.ts)
(file nuovo), ambito azienda, scope `contacts:read`/`contacts:write` (nessun
nuovo scope: `mcp_reserve_tool_call` già li dà, come per P1-A — nessuna
migrazione di scope). Nessuna tabella nuova: `automation_flows`,
`automation_nodes`, `automation_connections`, `automation_enrollments`,
`automation_execution_log`, `automation_dead_letter` esistevano già tutte.

**Strumenti:** `lista_automazioni`, `dettaglio_automazione`,
`esecuzioni_automazione` (lettura); `crea_automazione` (**solo "da
descrizione"**: chiama `ai-genera-automazione`, la stessa edge function di
`CreaAutomazioneAIDialog.tsx`, poi replica i suoi stessi INSERT su
flows/nodes/connections — nasce sempre in bozza); `modifica_automazione`
(solo campi di testata — nome, descrizione, `stop_on_reply`,
`allow_reentry`, finestra oraria — e **solo su una bozza**, come dice il
masterprompt: "Solo bozze. Una automazione attiva si modifica creando una
nuova versione" — qui non si costruisce un editor di nodi, resta nel
builder); `attiva_automazione`/`metti_in_pausa` (**`conferma: true`** —
pubblica/spubblica, cioè `status` draft↔published, lo stesso
`togglePublish` della pagina); `iscrivi_contatto`/`rimuovi_contatto` (via il
**token dell'utente**, non il service role — la RPC `enroll_entities_in_flow`
lo rifiuta esplicitamente: "Authenticated resource-aware reader required" —
stessa barriera che la pagina già rispetta, non un limite nostro);
`duplica_automazione` (replica l'INSERT di `AutomationFlowsList.tsx`: flow
+ nodi + collegamenti, sempre in bozza).

**Scarto consapevole 1 — `crea_automazione` "da modello" non costruito.** I
modelli (`AutomazioniTemplateGallery.tsx`) sono un catalogo statico
TypeScript lato frontend (`src/lib/flow-templates`), non una tabella:
usarli da qui vorrebbe dire duplicare il catalogo o importare codice
pensato per il browser dentro una edge function. Solo "da descrizione" (AI)
in questo giro — il masterprompt offre le due strade come alternative, non
come requisito di entrambe.

**Scarto consapevole 2 — `attiva_automazione` controlla solo le regole
strutturali più gravi** (flusso vuoto, azione senza tipo, connessioni
circolari — con un rilevatore di cicli scritto per questo, provato da solo
nel test), non l'intera `validateForPublish` del builder (oggetto/corpo
email, testo SMS, filtri del trigger, probe delle funzionalità custom
field). Quei controlli più fini restano nel builder: un'attivazione da
assistente è sicura sui casi gravi, non sostituisce una rifinitura nel
builder per i dettagli di configurazione di un'azione.

**`iscrivi_contatto`**: oltre 5 contatti richiede prima `dry_run: true` (chi
verrebbe iscritto, senza scrivere), come chiesto dal masterprompt
("tetto per chiamata, dry_run obbligatorio prima di iscrivere più di 5
contatti").

**Permessi:** `REGOLE_STRUMENTI` — una sola riga nell'app per l'intera
pagina automazioni (`can_view_automazioni`, verificato in
`src/routes/companyRoutes.tsx`: la route non distingue lettura da
scrittura), quindi tutti e dieci gli strumenti usano lo stesso requisito
`["can_view_automazioni", "can_view_marketing_automations"]`, `ampio: true`
(le automazioni non sono di un singolo venditore: uno staff "solo
assegnati" non le vede comunque, per com'è fatta la tabella dei permessi).

**Revisione di sicurezza (guardiano-accessi), senza migrazione — solo
lettura di RLS/funzioni esistenti più due prove dal vivo in transazione
annullata:** nessun buco di isolamento tra aziende.
- `enroll_entities_in_flow` **non si fida dei parametri**: rilegge
  `company_id` dal flow e scarta (skip, non errore) ogni `entity_id` che non
  appartenga alla stessa azienda — il filtro per `company_id` scritto a
  mano in `risolviContatti` è difesa in profondità, non l'unica barriera
  (diverso da `support_tickets` in P1-A, dove invece lo è).
- Le policy RLS di `automation_enrollments` bastano **da sole**: provato
  con un UPDATE impersonando un'azienda diversa, sia col filtro
  `company_id` sbagliato sia senza filtro affatto — zero righe toccate in
  entrambi i casi.

**Test:** `mcpConnectorSafety.test.ts` esteso di nuovo (`automazioniTools.ts`
incluso, conteggio strumenti 102→112); nuovo
[`automazioniTools.test.ts`](src/test/logic/automazioniTools.test.ts) (9
prove: rilevamento cicli — estratto dal file e provato isolato, nessuna
duplicazione dell'algoritmo — più le guardie testuali su soglia `dry_run` e
gate "solo bozze"). Prima tranche di `test:critical`: 52 file, 1147 test,
tutti verdi. `typecheck-ratchet`: 0 errori. `deno check` pulito su
`platform-mcp/automazioniTools.ts`.

### P1-C — CRM avanzato

**Stato: fatto.** Inventario prima di scrivere: `cerca_contatti`, `crea_contatto`,
`modifica_contatto`, `crea_lead`, `lista_opportunita`, `crea_opportunita`,
`aggiorna_opportunita`, `lista_attivita`, `crea_attivita`, `previsione_pipeline`,
`probabilita_chiusura` esistevano già. Nove strumenti nuovi in
[`supabase/functions/platform-mcp/crmAvanzatoTools.ts`](supabase/functions/platform-mcp/crmAvanzatoTools.ts)
(file nuovo), tutti sulle tabelle già esistenti — **nessuna migrazione**:

- `lista_pipeline` — pipeline e fasi con il numero di opportunità aperte per fase.
- `sposta_opportunita` — cambia `stage_id` dentro la stessa pipeline (cross-pipeline
  non costruito in questo giro: vedi scarto sotto). Lo storico delle fasi non lo
  scrive questo strumento: è già un trigger del database
  (`log_marketing_opportunity_stage`, migrazione `20271111000030`) su ogni cambio
  di `stage_id` — qui ci si limita ad aggiornare la riga. Se la fase di arrivo è
  persa/abbandonata (per `auto_status` o per il nome, stessa regola di
  `inferOpportunityStatusFromStage` in `src/types/opportunities.ts`, replicata
  come funzione pura e provata da sola), `motivo_categoria` è obbligatorio.
  L'annullamento non è un comando a parte: lo strumento restituisce
  `fase_precedente`, e richiamarlo con quella fase riporta indietro.
- `segna_vinta`/`segna_persa` — wrapper mirati su `status`, distinti da
  `aggiorna_opportunita` (che resta un patch generico senza questa regola):
  `segna_persa` rende `motivo_categoria` obbligatorio, scrivendo
  `lost_reason_category`/`lost_reason`/`loss_notes`/`competitor_won` — le stesse
  colonne del dialog "persa" nel Kanban (`OpportunityKanbanView.tsx`).
- `assegna_responsabile` — cambia `assigned_to` su un contatto o un'opportunità;
  il nuovo responsabile deve avere una riga in `staff_permissions` per
  quell'azienda ("solo staff", come altrove nel progetto).
- `cronologia_contatto` — note/attività (`marketing_contact_notes`), opportunità
  collegate ed email inviate. Le email passano dall'RPC `scheda_email_inviate`
  (la stessa di `useInviiEmailScheda.ts`), che **rifiuta il service role** —
  stessa barriera di `enroll_entities_in_flow` in P1-B: serve il token
  dell'utente, quindi solo per i collegamenti OAuth. **Scarto consapevole:**
  WhatsApp/SMS/appuntamenti restano fuori — `UnifiedContactTimeline.tsx` li
  unisce da molte tabelle diverse solo lato client; replicarli è un giro a
  parte, non necessario al criterio di accettazione.
- `candidati_duplicati` — solo proposta, mai un'unione automatica: coppie con
  stessa email o stesso `telefono_normalized` esatti. **Scarto consapevole:**
  nessun fuzzy-match sul nome (richiederebbe l'estensione `pg_trgm`, fuori
  scope senza una migrazione).
- `gestisci_tag_contatto` — aggiunge/rimuove un tag sull'array `tags` di
  `marketing_contacts` (nessuna tabella di tag a parte: è già così sullo schema).
- `gestisci_lista_contatti` — aggiunge/rimuove fino a 25 contatti da una lista
  (`marketing_contact_lists`/`marketing_contact_list_members`, le stesse tabelle
  di `AddToListDropdown.tsx`). Sopra 1 contatto, `dry_run: true` è obbligatorio
  alla prima chiamata (anteprima senza scrivere) — la convenzione per uno
  strumento "massivo" è già scritta in `lib.ts` (commento sopra `ToolError`).
  "Registro di annullamento": la risposta stessa riporta gli id toccati e il
  comando esatto per invertirli (richiamare lo strumento con l'azione opposta).

**Permessi:** riuso di `can_view_marketing_opportunities`/
`can_edit_marketing_opportunities` e della costante `CONTATTI` già in
`permessiStrumenti.ts` — nessun permesso nuovo nell'app.

**Revisione di sicurezza (guardiano-accessi), senza migrazione — solo lettura
più prove in transazione annullata:** nessun buco di isolamento tra aziende.
`assegna_responsabile` non può assegnare a chi non ha una riga di
`staff_permissions` per quella azienda; `gestisci_lista_contatti` rifiuta in
blocco se anche un solo contatto richiesto non appartiene all'azienda (la
tabella di collegamento non ha nemmeno la colonna `company_id`: l'isolamento
sta tutto nel codice, verificato). Confermato anche che il difetto "riga
appena creata" non tocca questi strumenti: girano col service role
(`rolbypassrls = true`, verificato su `pg_roles`), che salta le policy RLS a
monte — il meccanismo del difetto richiede che una regola venga valutata, e
col service role non lo è mai. Il trigger dello storico fasi legge/scrive
colonne tutte esistenti (controllato con `pg_get_functiondef` +
`information_schema.columns`, lo stesso controllo del difetto "colonna
fantasma" di `email_outbox` citato in CLAUDE.md).

**Test:** `mcpConnectorSafety.test.ts` esteso di nuovo (`crmAvanzatoTools.ts`
incluso, conteggio strumenti 112→121); nuovo
[`crmAvanzatoTools.test.ts`](src/test/logic/crmAvanzatoTools.test.ts) (13
prove: `statoDaFase` estratta e provata isolata, più le guardie testuali su
`motivo_categoria` obbligatorio, tetto dei 25 contatti, `dry_run` obbligatorio,
blocco cross-pipeline, token utente per le email, sola lettura di
`candidati_duplicati`). Prima tranche di `test:critical`: 53 file, 1160 test,
tutti verdi. `typecheck-ratchet`: 0 errori. `deno check` pulito su
`platform-mcp/crmAvanzatoTools.ts`.

### P1-D — Marketing e vendita

**Stato: fatto.** Ultimo sotto-punto di P1 — con questo, P1 è completo.
Inventario prima di scrivere: `previsione_pipeline`, `preventivi_da_ricontattare`,
`richieste_preventivo`, `performance_mensile`, `email_conversazioni`,
`posta_da_lavorare` esistevano già (non duplicati). Undici strumenti nuovi in
[`supabase/functions/platform-mcp/marketingVenditaTools.ts`](supabase/functions/platform-mcp/marketingVenditaTools.ts)
(file nuovo), tutti sulle tabelle già esistenti — **nessuna migrazione**:

**Marketing:**
- `riepilogo_campagne` — per ogni campagna Meta (struttura da `meta_campaigns`):
  lead e opportunità attribuiti dal CRM (`marketing_opportunities.meta_campaign_id`).
  **Scarto consapevole importante, controllato su dati veri l'11/12/2026:**
  niente spesa/costo-per-lead. Le colonne piatte di `meta_insights_cache`
  (`spend_cents`, `leads`, `cost_per_lead_cents`) sono **sempre NULL** in
  produzione; il payload nidificato del livello `report_v1` (quello che la
  pagina usa via `meta-api-proxy`/`get-ads-report` + `metaAdsReportModel.ts`)
  ha, nella riga più recente controllata, una sola chiave di primo livello
  (`"ads"`), diversa dal tipo `AdsReportPayload` del codice — costruire sopra
  un formato che diverge dal codice senza capirne il motivo avrebbe significato
  indovinare. Chi vuole la spesa resta sulla pagina Pubblicità.
- `lead_meta_ricevuti` — lead con `meta_lead_id` non nullo, filtro per periodo e
  qualità minima (`ai_score`).
- `lista_calendario_marketing`/`crea_contenuto_marketing` — il bullet unico del
  masterprompt ("calendario_marketing: lettura e creazione") diventa due
  strumenti, come lista_x/crea_x altrove nel server. Tabella `social_posts`
  (**non** `marketing_calendars`, che è il calendario appuntamenti/prenotazioni,
  non un calendario contenuti — scoperto durante l'inventario). Crea sempre in
  `status: "draft"`: nessuna pubblicazione.
- `performance_canali` — confronto canali (`marketing_contacts.attr_source`/
  `source`) nel periodo: lead, opportunità, vinte, tasso di chiusura. Stessa
  scelta di `riepilogo_campagne`: niente dati di spesa Meta/Google, solo
  attribuzione CRM.
- `bozza_email_campagna` — crea una riga in `email_campaigns`, sempre
  `status: "draft"`: nessun invio.

**Vendita:**
- `lead_da_richiamare` — contatti creati da più di N ore (default 24) senza
  nessuna attività dopo la creazione (`last_activity_at`).
- `follow_up_dovuti` — opportunità aperte ferme da più di N giorni (default 7)
  su `stage_changed_at`.
- `preventivi_in_scadenza` — preventivi con `status: "inviata"` e `expires_at`
  entro N giorni (default 7). Diverso da `preventivi_da_ricontattare` (già
  esistente, follow-up su preventivi inviati senza risposta): questo guarda
  la scadenza, non la mancata risposta.
- `rapporto_vendite` — aggregato del periodo (default 7 giorni): nuovi lead,
  appuntamenti, preventivi, chiusure, tasso di chiusura.
- `prossime_azioni` — lo strumento che risponde al criterio di accettazione
  ("cosa devo fare oggi in vendita"): unisce lead da richiamare, follow-up
  dovuti e preventivi in scadenza (le stesse tre ricerche, fattorizzate in
  funzioni condivise) in un unico elenco ordinato per urgenza, con motivo e
  azione suggerita. Nessuna scrittura.

**Scarto consapevole — "Super admin: le stesse viste su tutte le aziende".**
Non costruita come vista aggregata: `resolveCompany` supporta già
`company: "piattaforma"` per leggere con questi stessi strumenti, uno alla
volta; un ciclo automatico su tutte le aziende (con `lista_aziende` e un
limite di chiamate) è un giro a parte, non necessario al criterio di
accettazione di questo incremento.

**Scope dei permessi:** `contacts:write` riusato per le due scritture
(`crea_contenuto_marketing`, `bozza_email_campagna`) — non esiste uno scope
"email:write"/"marketing:write" in `lib.ts` (`scopesPerLivello`), stessa scelta
di riuso già fatta per le scritture CRM-adiacenti in P1-B/P1-C. Permessi
dell'app riusati (`can_view_marketing`, `can_edit_marketing`,
`can_view_marketing_reports`, `can_view_marketing_opportunities`,
`can_view_preventivi`, `CONTATTI`) — nessun permesso nuovo.

**Revisione di sicurezza (guardiano-accessi), senza migrazione — solo lettura
del codice:** nessun buco di isolamento tra aziende. Confermato che ogni query
del file ha `.eq("company_id", company.id)`, incluse le query con `.in(...)`
su id già filtrati (`riepilogo_campagne`, `performance_canali`: doppio filtro,
non uno solo) e tutte e quattro le tabelle di `rapporto_vendite`. Le due
scritture (`social_posts`, `email_campaigns`) sono insert semplici con
`company_id` fisso e `RETURNING` che proietta solo le colonne appena scritte,
senza rilettura per id: il difetto "riga appena creata" non si applica, né per
il service role (bypassa RLS) né per come sono scritte le query.

**Test:** `mcpConnectorSafety.test.ts` esteso di nuovo
(`marketingVenditaTools.ts` incluso, conteggio strumenti 121→132); nuovo
[`marketingVenditaTools.test.ts`](src/test/logic/marketingVenditaTools.test.ts)
(8 prove testuali: bozze sempre in `draft`, doppio filtro company_id su
`riepilogo_campagne`/`performance_canali`, filtro su tutte le tabelle di
`rapporto_vendite`, `deleted_at` escluso dove la colonna esiste,
`preventivi_in_scadenza` solo su preventivi inviati, `prossime_azioni` senza
RPC esterne). `deno check` pulito su `platform-mcp/marketingVenditaTools.ts`
isolato (il check sull'intero `index.ts` fallisce per un problema preesistente
e indipendente: un `npm:stripe@14` non installato, usato da funzioni non
collegate a `platform-mcp` — confermato riproducendo lo stesso errore sulla
versione di `index.ts` precedente a questo giro).

## Fase 3 · P2 — Riepiloghi e documentazione

**Stato: fatto** (in attesa di verifica — sezione 12, la fa Florin da chat).

**Inventario prima di scrivere.** `guida_piattaforma` (index.ts) elenca già i
tool a runtime (`tool_disponibili: TOOLS.filter(...)`): un tool nuovo ci
compare da solo, niente da aggiornare lì. Quello che NON si aggiorna da solo
sono i testi statici che spiegano le convenzioni — `SERVER_INSTRUCTIONS`
(condivisa azienda+piattaforma) e `ISTRUZIONI_PIATTAFORMA` (solo piattaforma,
in `platformTools.ts`) — rimasti fermi alla Fase 0, prima di P1-A..D.

**Cosa è cambiato:**
- `index.ts` — `SERVER_INSTRUCTIONS`: aggiunta la spiegazione del livello
  "proponi" (una scrittura non esegue subito, non ripetere la chiamata),
  l'obbligo di `dry_run=true` prima di spostamenti/iscrizioni di massa, ed un
  riepilogo dei quattro gruppi P1-A..D (assistenza, automazioni — bozza non
  attiva, CRM avanzato, marketing/vendita — `prossime_azioni` come punto di
  partenza, nessun invio automatico a una lista).
- `platformTools.ts` — `ISTRUZIONI_PIATTAFORMA`: aggiunta la riga sulla chat
  di assistenza ricevuta dai clienti EiC (`assistenza_leggi`/`assistenza_rispondi`/…)
  e la nota che automazioni/CRM avanzato/marketing-vendita funzionano anche con
  `company="piattaforma"` (le vendite di EiC stessa).
- `aziendaTools.ts` — **corretto un messaggio d'errore fuorviante**, trovato
  rileggendo il percorso di esecuzione "proponi" (non un bug nuovo, preesistente
  da prima di questa sessione): `funzioneComeUtente`/`clienteUtente` dicevano,
  quando manca `ctx.tokenUtente`, *"Disponibile solo collegando l'assistente
  con l'accesso… non con una chiave API"* — vero per una chiave API, ma falso
  e confuso per un'azione in coda "proponi" che fallisce in esecuzione: lì
  `ctx.tokenUtente` manca sempre (il token OAuth originale non si conserva,
  per non diventare un segreto in chiaro — vedi P1-E punto 1), **anche se
  l'assistente È collegato con OAuth**. Chi legge l'errore in "Da approvare"
  avrebbe letto "hai usato una chiave API" senza averne usata una. Nuovo helper
  `messaggioTokenUtenteMancante(ctx)`: distingue sul `ctx.livello` ricostruito
  (disponibile in quel punto, confermato leggendo `eseguiAzioneInAttesa`) e dà
  il messaggio giusto nei due casi, dicendo anche l'alternativa (livello
  "operativo", o eseguire l'azione diretta in chat).
- Pagine Integrazioni (admin e azienda): già buoni i testi d'aiuto scritti
  durante P1-E (card "Da approvare"/"Pausa", descrizione del livello "proponi"
  nella pagina di consenso OAuth). Un'aggiunta: in
  `ApprovazioniAgente.tsx` l'errore di un'azione "fallita" era in uno `<span
  className="truncate">` senza `title` — con il messaggio nuovo, più lungo e
  più utile (dice l'alternativa), sarebbe stato tagliato dal CSS e invisibile
  proprio nella parte che spiega cosa fare. Aggiunto `title={a.esito.error}`:
  il testo completo si legge al passaggio del mouse.

**Test:** nuovo file di contratto testuale (stesso pattern delle guardie
testuali già in uso in questa sessione — i file `platform-mcp` importano dal
CDN esm.sh e non sono importabili direttamente da vitest):
[`src/test/logic/guidaPiattaformaAggiornata.test.ts`](src/test/logic/guidaPiattaformaAggiornata.test.ts)
— 3 test, verificano che i testi citino i nuovi gruppi di strumenti e che le
due chiamate in `aziendaTools.ts` usino l'helper nuovo, non più il testo
fisso. Aggiunto a `test:critical`. Nessuna migrazione: solo testo e codice di
commento già pubblicato (nessuna scrittura nuova su dati, nessuna tabella).

**Prove eseguite:** `test:critical` per intero — 55 file/1137 test nella
tranche principale (comprende il file nuovo), tutte le sotto-suite verdi
(1137+154+905+239+145+51+413 test, nessun rosso). `typecheck-ratchet.mjs`
(progetto intero): 0 errori di tipo (soglia 0).

> **Nota per il guardiano-accessi:** nessuna modifica a policy, funzioni SQL o
> permessi in questa fase — solo testo (istruzioni del server, un messaggio
> d'errore). Non richiesta una revisione di sicurezza dedicata.

## File toccati in questa fase

- `supabase/functions/platform-mcp/lib.ts`, `index.ts` (livello "proponi";
  tetti per strumento/destinatario — `destinatarioDaArgs`).
- `src/lib/aiConnector.ts`, `src/pages/oauth/OAuthConsent.tsx` (card "proponi").
- `src/components/integrations/ApprovazioniAgente.tsx`,
  `PausaCollegamentiAi.tsx` (nuovi — coda di approvazione, interruttore).
- `src/pages/azienda/settings/SettingsDaApprovare.tsx` (nuovo).
- `src/components/admin/settings/AdminSettingsIntegrations.tsx` (sezione
  "Da approvare").
- `src/routes/companyRoutes.tsx`, `src/lib/impostazioni/navigazioneImpostazioni.tsx`,
  `src/lib/impostazioni/pianoImpostazioni.ts` (route, voce di menu,
  classificazione piano della nuova pagina azienda).
- `supabase/functions/silvio-morning-brief/index.ts` (riepilogo giornaliero
  — `riepilogoAzioniAgente`).
- `docs/mcp-oauth-vs-chiave-api-agenti-non-sorvegliati.md` (nuovo).
- `src/test/security/agenteLivelloProponiAccessi.test.ts` (corretto: vedi
  P1-E punto 5), `agenteLivelloProponiIndexTs.test.ts`,
  `agenteTettiPausaIndexTs.test.ts`, `agenteRiepilogoGiornalieroBrief.test.ts`
  (nuovi, in `test:critical`).
- `package.json` (prima tranche di `test:critical`).
- `supabase/functions/platform-mcp/assistenzaTools.ts` (nuovo — 10 strumenti,
  P1-A), `permessiStrumenti.ts` (4 righe nuove per i ticket ambito azienda).
- `src/test/logic/slaChatAssistenzaPiattaforma.test.ts` (nuovo),
  `src/test/logic/mcpConnectorSafety.test.ts` (sorgenti + conteggio
  strumenti aggiornati due volte, P1-A e P1-B).
- `supabase/functions/platform-mcp/automazioniTools.ts` (nuovo — 10
  strumenti, P1-B), `permessiStrumenti.ts` (10 righe nuove per le
  automazioni).
- `src/test/logic/automazioniTools.test.ts` (nuovo).
- `supabase/functions/platform-mcp/crmAvanzatoTools.ts` (nuovo — 9 strumenti,
  P1-C), `permessiStrumenti.ts` (9 righe nuove per il CRM avanzato).
- `src/test/logic/crmAvanzatoTools.test.ts` (nuovo).
- `supabase/functions/platform-mcp/marketingVenditaTools.ts` (nuovo — 11
  strumenti, P1-D), `permessiStrumenti.ts` (11 righe nuove per marketing e
  vendita).
- `src/test/logic/marketingVenditaTools.test.ts` (nuovo).
- `index.ts` (`SERVER_INSTRUCTIONS` aggiornata, P2), `platformTools.ts`
  (`ISTRUZIONI_PIATTAFORMA` aggiornata, P2), `aziendaTools.ts`
  (`messaggioTokenUtenteMancante`, corregge un messaggio d'errore fuorviante
  per il livello "proponi", P2).
- `src/test/logic/guidaPiattaformaAggiornata.test.ts` (nuovo, P2).
- Questo file.

## Migrazioni applicate

- `20290901660000_mcp_superadmin_chiama_sblocco_wrapper_commerciale.sql`
  (Fase 1/P0).
- `20290901661000_mcp_livello_proponi.sql` (Fase 2/P1-E punto 1).
- `20290901662000_mcp_pausa_tetti_per_strumento.sql` (Fase 2/P1-E punti 3-4).
- `20290901710000_agente_azioni_riepilogo_giornaliero.sql` (Fase 2/P1-E
  punto 5).
- `20290901720000_sla_chat_assistenza_piattaforma.sql` (Fase 2/P1-A: SLA +
  `support_tickets.note_risoluzione`).

## Prove eseguite

- Fase 0/1: `mcp_superadmin_chiama` per ciascun `p_cosa` di lettura, con
  `SET LOCAL ROLE service_role`, in sessioni separate, nessuna scrittura;
  lettura di `pg_get_functiondef` per `admin_home_soldi`,
  `private.commercial_rpc_restricted`; lettura di `api_usage_log`.
- Fase 2/P1-E punto 1: 19 controlli del guardiano-accessi in transazione
  annullata (vedi sopra); `test:critical` prima tranche rilanciata per
  intero prima e dopo l'aggiunta dei due nuovi file (conteggio file/test
  confrontato, non solo il file nuovo).

## Pubblicazione su main e CI (12/12/2026)

**Stato: fatto** (in attesa di verifica — sezione 12, la fa Florin da chat).
Tutte le fasi del masterprompt (P0, P1-A..E, P2) sono su `main`. Qui lo
storico della pubblicazione, compreso un incidente di deploy e la sua
correzione — da leggere prima di fidarsi di un commit sha isolato.

**Commit pubblicati, in ordine:**

1. `656e1fd052` — rinomina di un file di migrazione per una collisione di
   versione con un'altra sessione (vedi sopra, Fase 1/P0 non tocca).
2. `2b46f321df` — **P0+P1**: sblocco wrapper piattaforma, livello "proponi",
   paletti, assistenza/automazioni/CRM avanzato/marketing e vendita (tutti
   gli strumenti elencati in "File toccati in questa fase").
3. `5a3932c35d` — **P2**: `guida_piattaforma` aggiornata, messaggio d'errore
   corretto per il livello "proponi".
4. `5284136a07` / merge `dadfd686c7` — **non di questa sessione**: un'altra
   sessione ha corretto, con la PR #349, due rossi di CI introdotti dal
   commit 2 (voce menu "Da approvare" disallineata dalla sua rotta nel test
   di coerenza menu/rotte; crash di `ApprovazioniAgente.tsx` su uno stato
   sconosciuto). Vedi sotto: l'ha fatto apprendo la voce anche a chi ha solo
   "Integrazioni", creando un'altra incoerenza, poi corretta dal commit 6.
5. `6c9c502a92` (locale) → `6707e1508a` (pubblicato) — **ripristina** la voce
   "Da approvare" a solo amministratore, su richiesta esplicita del
   titolare: la correzione del punto 4 l'aveva apribile anche a chi ha solo
   "Integrazioni" nel menu, ma la rotta (`companyRoutes.tsx`, mai toccata)
   resta solo-admin — un utente con quel permesso vedeva la voce e poi si
   prendeva un accesso negato. Per ora resta solo admin, sia nel menu che
   nella rotta, coerente col commento originale della rotta. Eccezione
   documentata in `menuERotteCoerenti.test.ts` (`DIFFERENZE_NOTE`), stesso
   pattern di "branding".

**Incidente scoperto e risolto: il deploy non è mai partito finché il
commit 4 non è arrivato.** `.github/workflows/ci.yml` fa dipendere
`deploy-functions` e `deploy-frontend` (job "Deploy edge functions" /
"Deploy verified frontend artifact") dal job "Critical tests" via `needs:`.
Il commit 2 (P0+P1) ha introdotto due difetti che facevano fallire
"Critical tests" (la voce menu "Da approvare" fuori standard, il crash di
`ApprovazioniAgente.tsx` col mock di un test che non conosceva la nuova RPC
`agente_azioni_lista`): confermato comparando con l'ultimo commit buono su
`main` prima di questa sessione (`f7a0213e2e`, CI tutta verde, deploy
riusciti), tra quel commit e il commit 2 non c'erano altri commit di
nessuno. Risultato: **dal commit 2 al commit 3, nessun deploy è partito**
— né le edge function (incluso il server MCP stesso) né il frontend.
Trovata la correzione autonoma preparata da questa sessione, ma un'altra
sessione ha pubblicato per prima una correzione equivalente (commit 4),
rendendo superflua quella locale per il problema del deploy — la sessione
ha poi corretto solo l'incoerenza residua che quella correzione aveva
introdotto (commit 5).

**Esito CI finale, sul commit pubblicato `6707e1508a`:**
- `Deploy edge functions`: **success**.
- `Deploy verified frontend artifact`: **success**.
- `Cloudflare Pages`: **success**.
- `Critical tests` (tutte le sotto-suite, incluso `worksite`): **success**.
- `TypeScript check`, `No new lint errors`, `Frontend production build`:
  **success**.
- `Supabase Preview`: **failure** — non di questa sessione: il registro
  `supabase_migrations.schema_migrations` e i file in
  `supabase/migrations/` divergono su 3 mesi (`202612`, `202909`, `202912`),
  righe/file di altre sessioni mai riallineati. Confermato con
  `scripts/pubblica/registro-migrazioni.mjs` che nessuna di queste
  divergenze appartiene a questa sessione (nessuna migrazione toccata dai
  commit 2, 3 o 5).

**In sintesi:** il lavoro MCP di questa sessione è ora effettivamente
online (edge function e frontend pubblicati), con l'unica eccezione nota e
non collegata del drift del registro migrazioni, che resta un controllo
rosso a parte da sistemare (non in questa fase).
