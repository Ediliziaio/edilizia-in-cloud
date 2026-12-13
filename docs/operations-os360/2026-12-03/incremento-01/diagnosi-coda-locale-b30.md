# B30 — diagnosi locale della lettura coda esistente

3 dicembre2026. Nessun accesso cloud, invio, provider, modifica configurazione, dato cliente, migrazione o prodotto in questo incarico. WhatsApp Locale resta escluso dalle nuove automazioni OS. Questa verifica riguarda soltanto la pagina di lettura già esistente.

## Esito

**Causa dell'errore UI online non determinabile dal solo contratto locale ispezionato.** Non viene dichiarato risolto. Non è stato applicato un fallback a query diretta, un grant più ampio o un bypass dei filtri per trasformare il diniego in successo.

Il messaggio osservato dal coordinatore nell'app ufficiale (“Impossibile leggere gli invii in coda. Riprova.”) è il ramo `q.isError` di CompanyWhatsappLocaleQueue: comprime volutamente diversi errori API/rete/autorizzazione nello stesso testo. Dai soli file non si può distinguere403, JWT scaduto, errore RPC, divergenza di deploy o altro problema runtime. Non è evidenza di una colonna mancante o di concessioni insufficienti da correggere alla cieca.

## Percorso effettivo e confini

1. `src/components/whatsapp-locale/CompanyWhatsappLocaleQueue.tsx`: `companyWaInvoke('list_queue',companyId)`, chiave ReactQuery con companyId, nessuna query diretta alla tabella. Retryfalse; errori rendono il messaggio, non un elenco vuoto di finto successo.
2. `src/hooks/useCompanyWhatsappLocale.ts`: POST `company-openwa`, body `{...params,action,company_id:companyId}`; params non può sostituire azienda o azione. Le credenziali rimangono nel client autenticato esistente. Nessuna modifica dell’helper.
3. `supabase/functions/_shared/companyOpenWaHandler.ts:558`: authorize con permessi automazioni/editmarketing; `list_queue` usa l'utente restituito da authenticate, non eventuali actor_id inviati nel corpo.
4. `supabase/functions/_shared/companyOpenWaQueue.ts:160`: validazione UUID tenant/attore e RPC `commercial_openwa_visible_jobs`, limite50. Non passa da gateway/provider WhatsApp.
5. `supabase/migrations/20290802130400_commercial_openwa_remaining_visible_reads.sql:24`: RPC INVOKER eseguibile dal solo service_role; filtro company + `private.commercial_actor_row_allowed` **prima** del LIMIT. Restituisce metadata, non body/recipient.
6. `supabase/migrations/20261201172931_company_openwa_automation_queue.sql:2`: tabella canonica contiene tutte le colonne richieste, incluso provider. Revoca intenzionale da anon/authenticated; grantservice_role. L'helper commerciale ha grantservice_role dalla130300. Nessun motivo dimostrato per aprire tabelle o RPC ai client.
7. `src/pages/azienda/whatsapp/CompanyWhatsappLocalePage.tsx`: coda montata solo con `canManageCompanyWhatsappQueue`, non in sola lettura né record_only. Il solo accesso globale marketing non concede la coda.

I types generati non contengono una definizione company_openwa_jobs; questa pagina usa il contratto della edge, quindi quell'assenza non dimostra l'errore runtime né richiede una select dal browser.

## Verifiche svolte

Nove controlli statici PASS: action/tenant client; protezione parametri; attore autenticato nel handler; parametri RPC; filtro prima LIMIT; colonna provider; RPC service-only; rawtable chiusa ai client; nessun fallback grezzo. Non sono test API/RLS runtime né collaudo online.

Suite esistenti pertinenti individuate: `commercialOpenwaVisiblePagination.test.ts` (query native con attore/visibilità/cancellazione e handler), `companyWhatsappLocalePage.test.tsx` (tab/permessi/cambioazienda), `companyOpenWaQueue.node.ts` (coda). Non rieseguite durante la build globale in corso per non aggiungere pressione su memoria/swap; il coordinatore può accodarle ai controlli del candidato dopo la build. Nessun test duplicativo aggiunto solo per riscrivere gli stessi assert statici.

## Passo necessario

Riprodurre la chiamata **soltanto nell'ambiente locale isolato** con il backend corrispondente e catturare classe/status del primo errore; poi confrontare implementazione RPC e privilegi con il catalogo locale ricostruito. Se l'errore non si riproduce e non è disponibile evidenza API del precedente episodio, tenere B30 aperto come anomalia osservata non attribuita. Le prove sul cloud richiedono coordinamento del root nel solo perimetro di lettura, non un intervento SQL remoto. Non usare dati clienti o effettuare cancellazioni/invii per questa diagnosi.
