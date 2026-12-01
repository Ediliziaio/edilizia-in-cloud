# Registrazione manuale atomica — rilascio in due fasi

Dieci funzioni, cinque trigger; nessuna tabella, policy RLS, permesso globale o dato storico modificato. La migrazione base è `supabase/migrations/20290728100000_prima_nota_manuale_atomica.sql`. La fase stretta è `supabase/migrations/20290728101000_prima_nota_manuale_attiva_guardia.sql`: va applicata e pubblicata soltanto dopo aver verificato il nuovo frontend online.

Collaudo finale del 1 dicembre 2026: **60 scenari PostgreSQL 17** superati su dati sintetici con due connessioni realmente concorrenti, più **147 test frontend/contratto/autenticazione/lingue** in 12 file e **527 test di regressione finanziaria** in altri 49 file. Il test iniziale riproduce due INSERT manuali identici non protetti; il nuovo percorso richiede verifica e consenso per una seconda operazione distinta e non duplica il replay della stessa richiesta. Il report della corsa si stampa in JSON; non contiene né richiede dati di produzione.

## Contratto

`public.prima_nota_registra_manuale(p_company uuid,p_request uuid,p_dati jsonb,p_impronta text DEFAULT NULL,p_conferma boolean DEFAULT false,p_anteprima boolean DEFAULT false) RETURNS jsonb`, SECURITY INVOKER.

`p_dati` contiene soltanto i campi `DatiRegistrazione` della UI: direction/category/description/amount/entry_date/payment_method/reference_number/account_label/bank_account_id/conto_liquidita_id/supplier_id/order_id/invoice_id/attachment_url/attachment_name/notes. UUID null normalizzati, testi ripuliti, importi positivi al centesimo; campi origine/is_auto/request/gruppo/rata/created_by non ammessi. L'etichetta derivata del conto non prevale sull'identificativo.

Risposte:

- `anteprima`: candidati/impronta, zero scritture; UUID richiesto ma non persistito.
- `da_verificare`: candidati/impronta, zero scritture, consenso mancante o snapshot cambiato anche se i candidati sono ora vuoti. Ritentare con lo stesso UUID finché nessuna write è avvenuta.
- `creata`: id/invoice_id/replayed=false.
- `gia_registrata`: id/invoice_id/replayed=true. Restituisce la registrazione corrente senza ripristinare campi successivamente modificati; nessun nuovo pagamento o push provider.

Candidati: id/description/amount/entry_date/is_auto/auto_source/bank_transaction_id/updated_at/versione_hash. Massimo50, stesso tenant/conto/data/verso/centesimi, esclusi storni e originali stornati. Il token MD5 del JSON economico normalizzato e degli snapshot completi ordinati non prova l'identità di due pagamenti: il consenso distinto consente comunque due eventi realmente diversi. Allegati esclusi soltanto dall'impronta, per fare anteprima prima dell'upload; fanno parte della ricevuta durevole.

## Integrità server

RPC, canonicalizzazione, controllo candidati, validazione riferimenti, BEFORE guard e AFTER incasso sono INVOKER: RLS native in vigore. Solo i due trigger di archivio tombstone (scrive audit) e coerenza finale (sola lettura, nessun dato esposto) sono Definer, non invocabili direttamente. Nessun JWT o GUC fidato.

Advisory azienda2810 prima di ricerca/scrittura; lettura fattura sotto RLS senza FOR UPDATE, così un utente billing-only non necessita di un permesso UPDATE aggiuntivo; indice unico nativo su company/payment_request_id. Payment_payload immutabile `{origine:'prima_nota_manuale_v1',dati,impronta,impronta_richiesta,conferma}`. Replay verifica anche autore e token richiesto originario, oltre ai dati normalizzati. Una ricevuta cancellata non può ricrearsi grazie al tombstone nativo.

BEFORE INSERT intercetta solo il singolo movimento manuale libero e ricalcola dati reali, riferimenti, token e consenso anche per INSERT diretti API. Esclude quote, rate, costi, SAL, unità, banca, documenti nativi, movimenti, reversal, F24 e dipendenti solo con parent strutturali reali, dello stesso tenant e visibili sotto RLS; un UUID inventato non è un'origine. `is_auto` o `auto_source` da soli non autorizzano alcun salto. Solo il ruolo DB proprietario reale della PN o service_role, con is_auto=true e source nonvuota, preserva il producer automatico privilegiato già esistente; auth.uid/GUC/JSON non possono fingersi current_user. Un marker client non concede autorità: se corrisponde davvero allo snapshot attuale con consenso esplicito, equivale alla scelta deliberata prevista dal prodotto. La normale coerenza tenant del conto resta anche nel trigger nativo.

AFTER INSERT crea l'eventuale invoice_payment reference `prima_nota:<id>` nella stessa transazione e come stesso utente: se RLS rifiuta il pagamento, anche la PN viene annullata. La RPC ne verifica esattamente uno e non inserisce una seconda riga. I constraint trigger differiti sui soli nuovi marker verificano coerenza a fine transazione: modifica nativa PN→pagamento passa; raw UPDATE isolato o DELETE pagamento non possono lasciare un incasso orfano. Le altre origini legacy non vengono validate da questi nuovi vincoli.

BEFORE UPDATE rende immutabili id/company/created_by/request/payload delle nuove ricevute; gli altri dati seguono la modifica nativa. BEFORE DELETE rifiuta la PN con pagamenti reference ancora presenti, indirizzando al comando nativo. Archivia nel registro cancellazioni esistente anche la cancellazione diretta consentita, con auth.uid reale; ON CONFLICT non sovrascrive lo storico e controlla identità immutabile se la RPC ha già archiviato la versione precedente al riallineamento dei linkage.

## Residui e provider

Fatture native: paid_amount deve quadrare con SUM(invoice_payments), altrimenti verifica senza write. XML import: paid_amount segue la semantica delta della funzione nativa, quindi può comprendere storico senza ledger locale. Altri provider: paid_amount remoto nonzero richiede confronto esplicito dello storico senza write; con remotozero la somma locale limita gli incassi ripetuti mentre il provider è offline. Non si inventano overlap tra storico remoto e pagamenti nuovi, non si modifica il flag degli acconti FIC né si scrive sul provider. Questo è un limite prudenziale dichiarato per gli storici misti.

## Rilascio e ripristino

Forward idempotente: se non esiste alcuno degli oggetti nuovi esegue il DDL originale; se esistono esattamente dieci funzioni e cinque trigger con corpi/owner/ACL noti, non esegue DDL o DML. Preserva sia FALSE sia TRUE del rollout e le ricevute già confermate. Stato parziale, overload omonimi sconosciuti o drift vengono rifiutati senza sovrascrivere codice concorrente. Controllare catalogo, indice unico, trigger nativi e permessi effettivi prima di confezionare la migrazione. Il rollback separato verifica corpi/owner/ACL/trigger e rifiuta se esistono ricevute attive o tombstone nuove: dopo il primo uso confermato serve una correzione forward, non la rimozione delle guardie che proteggono la richiesta durevole. Non usa CASCADE e non elimina dati.


Il rollback richiede una finestra di manutenzione senza richieste in volo; blocca PN/pagamenti/tombstone prima di verificare che non esistano nuove ricevute. Dopo uso, per fermare nuove chiamate mantenendo le protezioni, il coordinatore può revocare EXECUTE della sola nuova RPC agli authenticated e disabilitare il nuovo comando UI, lasciando intatti helper/trigger/ricevute/tombstone. Non ripristinare il vecchio INSERT client per aggirare il blocco: preparare una correzione forward. Nessuna disabilitazione è eseguita automaticamente dalla bozza.


## Rilascio in due fasi, senza interrompere il frontend precedente

1. **Base compatibile**, `supabase/migrations/20290728100000_prima_nota_manuale_atomica.sql`: installa RPC/helper/trigger. Il marker nuovo è sempre protetto, compresi atomicità, coerenza differita e tombstone. L’helper privato IMMUTABLE INVOKER `prima_nota_manuale_legacy_protetta()` restituisce FALSE: le richieste legacy senza marker conservano temporaneamente il comportamento precedente. Non dichiarare protetti i vecchi client in questa fase.
2. Il coordinatore pubblica il nuovo frontend e verifica la versione realmente online. Il backend deve essere disponibile prima del push: il build Cloudflare può richiedere diversi minuti.
3. **Attivazione server stretta**, `supabase/migrations/20290728101000_prima_nota_manuale_attiva_guardia.sql`: soltanto dopo la verifica frontend il coordinatore porta l’helper a TRUE tramite DDL del proprietario. Il client non può cambiare questa impostazione via JSON/GUC o chiamando l’helper; possiede soltanto EXECUTE della lettura booleana. Da questo momento il vecchio INSERT manuale senza richiesta viene rifiutato dal server.
4. **Disattivazione compatibile**, `prima-nota-manuale-attiva-guardia-rollback.sql`: ripristina esclusivamente FALSE; la nuova RPC e i nuovi marker rimangono protetti e tutte le ricevute/tombstone restano intatti. È utilizzabile anche dopo registrazioni confermate. Non è il rollback integrale della funzionalità.

Attivazione e disattivazione verificano prima i corpi esatti delle dieci funzioni, owner/ACL e definizioni/abilitazione dei cinque trigger. Accettano solo i due corpi noti FALSE/TRUE dell’helper; reapply è consentito, versioni future o grant inattesi sono rifiutati. Non eseguono DML su dati aziendali. Gli hash booleani del catalogo QA: FALSE `e8785b5993cef52218c984cf770f9771`, TRUE `2eb93a8b53abdecfb203d504f3170e0b`.

Il rollback integrale separato `prima-nota-manuale-atomica-rollback.sql` può essere usato soltanto prima di nuove ricevute/tombstone, con gli stessi guard di fonte/ACL/trigger e senza CASCADE. Il runbook non invita mai a rimuovere le protezioni di richieste già confermate.


Il wrapper idempotente finale conserva byte-per-byte il DDL di prima installazione all’interno di un EXECUTE con dollar tag univoco. Al reapply usa lo stesso gate della fase2; non reimposta FALSE dopo attivazione, non ricrea trigger e non reinserisce né modifica richieste. Il coordinatore verifica l’impronta delle funzioni installate contro il catalogo precedente nella corsa finale. SHA256 del file base con wrapper (DDL congelato): `b993d2dbe5baee11385ff8e8100784b1ddb16941ae220570c91907d362e8d7f2`.


Compatibilità billing-only: la validazione della fattura non usa `SELECT FOR UPDATE`, come il percorso nativo corretto nella migrazione `20290211150000_prima_nota_modifica_senza_blocco.sql`. L’advisory azienda2810 serializza le nuove creazioni manuali di questa RPC e del suo guard; i trigger dei pagamenti applicano gli aggiornamenti reali con i propri lock nativi. Questo non promette coordinamento universale con writer legacy che non acquisiscono lo stesso lock aziendale. Non viene introdotto alcun nuovo Definer né ampliata una policy invoice per ottenere il lock.


Freeze successivo alla correzione billing-only: il catalogo PostgreSQL rigenerato dal coordinatore rileva `private.prima_nota_manuale_valida(uuid,jsonb)` MD5 `550f96293d269b3d8f703410898a6fda`; gli altri nove corpi risultano invariati. Tale singolo fingerprint è stato riallineato nei quattro gate (base/reapply, rollback integrale, attivazione, disattivazione). I corpi non saranno modificati durante il collaudo finale del coordinatore. Nessun aggiornamento di produzione è stato eseguito da questo agente.

## Verifica riproducibile e limiti

Eseguire `node scripts/test-prima-nota-manuale-atomica-native.mjs` con PostgreSQL 17 disponibile; `EIC_QA_PG_BIN` seleziona i binari e `EIC_QA_CLUSTER_ROOT` una directory scrivibile per il cluster usa-e-getta. In CI il test gira nel container PostgreSQL esistente, rete disabilitata e repository in sola lettura. Non avvia richieste AI, bancarie o Fatture in Cloud e non accede alla produzione.

Le claim auth e parte dello schema lookup sono sintetiche; policy RLS e funzioni contabili revisionate sono sorgenti reali nel fixture versionato. I test coprono atomicità PN/pagamento, RLS billing-only, blocchi utente, immutabilità, tombstone, rollback, replay, due connessioni concorrenti e forme rappresentative dei produttori legacy. Non equivalgono a una prova di ogni RPC legacy, di tutto il libro giornale fiscale o dei webhook/provider esterni. Gli storici esterni non riconciliabili vengono fermati per verifica. Nessun nuovo record contabile aziendale viene creato per il collaudo live.

Il deposito del browser conserva in sessionStorage soltanto il DTO necessario al retry, per utente e azienda; non contiene file o token. Logout e cambio identità lo puliscono anche con dialogo smontato. Un invio con esito incerto mantiene UUID e allegato; la scadenza del deposito non autorizza un nuovo inserimento.

## Attivazione del rilascio

La prima fase è stata pubblicata su main nel commit `a428c04bb25d1185ccde561c7a181acbec598a83`; tutti i 18 controlli sono passati, compreso Cloudflare. Prima della seconda fase è stato verificato nel sito pubblico il caricamento del nuovo modulo RPC dalle rotte aziendali. Il lavoro è stato quindi riallineato al main concorrente `7d509b1d51f4fa259e62f80b331feac6ce6c3c7f` senza modificarne i file. La migrazione di attivazione è stata applicata e il catalogo live verificato: helper TRUE, dieci funzioni e cinque trigger conformi, ACL invariate e hash della chiusura bancaria precedente invariato. Il registro Supabase è allineato a entrambe le versioni di migrazione.

La verifica live non crea registrazioni contabili, incassi o movimenti di magazzino di prova. Il controllo aggregato su 1.969 movimenti bancari collegati in quattro aziende non rileva il vecchio pattern di duplicazione né eccedenze multiple o associazioni tra aziende differenti. Si tratta di un controllo sui pattern specificati, non di una certificazione dell’intera contabilità. I flussi legacy con origine strutturale valida restano gestiti dalle proprie regole native.

## Compatibilità dei permessi predefiniti della piattaforma

La ricostruzione completa nel container Supabase usa il ruolo `supabase_admin`, che nello schema `public` assegna EXECUTE anche a `postgres` non proprietario. La prima installazione revoca già PUBLIC/anon/authenticated/service_role prima dei grant espliciti, ma quel grant infrastrutturale ulteriore faceva fallire correttamente il controllo stretto della fase2. Il problema è stato riprodotto su PostgreSQL e il relativo caso è ora nella suite nativa.

La migrazione separata `20290728100500_prima_nota_manuale_privilegi_piattaforma.sql`, ordinata tra base e attivazione, rimuove soltanto quel grant dalla sola RPC pubblica quando il proprietario/caller è `supabase_admin` e corpo, grantor e ACL corrispondono esattamente al caso previsto. Se le ACL sono già pulite è un no-op; owner, corpi, permessi applicativi e dati restano invariati. In produzione il proprietario è già `postgres`, perciò non esegue REVOKE. Qualsiasi grant aggiuntivo, opzione di delega, owner diverso o corpo inatteso ferma la migrazione. Non cambia le default privileges globali né i nove helper privati.

Le migrazioni base e attivazione già applicate non sono state riscritte. Ulteriori dieci prove isolate hanno verificato default reali della piattaforma, idempotenza, no-op con `pg_proc.xmin` invariato e rifiuto atomico delle varianti inattese.
