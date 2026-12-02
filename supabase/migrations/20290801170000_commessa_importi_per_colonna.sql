-- Gli importi della commessa si proteggono per colonna, non con una regola
-- restrittiva sulle righe.
--
-- Prima: su `public.orders` il ruolo `authenticated` aveva il GRANT di SELECT a
-- livello di TABELLA, quindi chiunque vedesse la commessa ne leggeva anche gli
-- importi con una GET su /rest/v1/orders, senza «Venduto e importi». A coprire
-- il buco c'era la regola RESTRITTIVA `office_financial_select`, che chiedeva
-- `amounts` per vedere LA RIGA: chi non aveva il permesso non vedeva gli
-- importi, ma non vedeva nemmeno la commessa. Il 02/12/2026 l'elenco commesse
-- era vuoto per 2 utenti in 2 aziende (erano 100 in 15 aziende finché la regola
-- chiedeva anche `costs` e `margins`, vedi 20290801140000).
--
-- Schema scelto, lo stesso di fasi e voci (20290327110000/110100) e dei
-- rapportini, vedi CLAUDE.md «Gli importi delle fasi e delle voci»:
--   * sulla tabella grezza `authenticated` ha il GRANT di SELECT PER COLONNA,
--     tutto tranne le colonne protette. Le righe visibili restano quelle di
--     sempre: nessuna regola nuova, e via quella sbagliata.
--   * `public.orders_visibili` (già esistente, security_invoker) dà le colonne
--     protette solo a chi ha il diritto. Siccome la vista è invoker, dopo la
--     revoca non può più leggere quelle colonne dalla tabella: i valori le
--     arrivano da una funzione definer, `private.ordine_valori_protetti`.
--   * il browser legge dalla vista senza cambiare le chiamate: il client
--     riscrive le GET e gli embed (lib/orders/protectedOrderRequests.ts), e le
--     scritture passano dal trigger INSTEAD OF `office_projection_write`.
--
-- CENSIMENTO delle colonne protette: NON è scritto qui, è la tabella
-- `private.office_projection_fields` (è già la fonte del mascheramento nella
-- vista e del rifiuto in scrittura nel trigger). Per `orders` sono 20:
--   amounts  (10): total_amount, deposit_amount, deposit_2_amount,
--                  balance_amount, financing_amount, payment_type, vat_rate,
--                  vat_breakdown, payment_terms, tetto_importo
--   costs     (2): financing_cost, financing_cost_mode
--   payments  (8): deposit_paid, deposit_paid_date, deposit_2_paid,
--                  deposit_2_paid_date, balance_paid, balance_paid_date,
--                  financing_paid, financing_paid_date
-- La revoca copre tutte e 20, così la tabella grezza non dà NIENTE di protetto
-- e l'invariante è controllabile: ogni colonna in office_projection_fields per
-- `orders` deve essere revocata. Aggiungere una riga a quella tabella senza
-- rilanciare i blocchi 2 e 6 di questa migrazione lascia la colonna leggibile.
--
-- Conseguenza da ricordare: `select *` (anche dentro un embed o un RETURNING)
-- su `public.orders` fallisce per TUTTI gli utenti, amministratori compresi.
-- Una colonna NUOVA su `orders` non è leggibile dal browser finché non si
-- rilanciano il blocco 2 (vista) e il blocco 6 (permessi per colonna).
--
-- Misurato prima di applicare, in una transazione annullata: con lo stato
-- finale simulato, l'utente 34f05307 (senza `amounts`) passa da 0 a 144 righe,
-- legge `order_code` e si vede negare `total_amount` sia in uscita sia come
-- filtro. Le regole restrittive che usano `to_jsonb(orders.*)`
-- (commercial_ancestor_select, commercial_child_scope,
-- commercial_financial_values) continuano a funzionare: i permessi per colonna
-- non si applicano alle espressioni delle policy.
set local lock_timeout = '3s';
set local statement_timeout = '180s';

-- ---------------------------------------------------------------------------
-- 1. Le due funzioni definer che danno i valori delle colonne protette.
-- ---------------------------------------------------------------------------
-- (a) Per la vista: i valori MASCHERATI dai diritti, uno per riga. Una sola
--     chiamata definer per riga invece di una per colonna: la vista oggi fa già
--     una chiamata a office_diritti_commessa_visibile per riga, qui la stessa
--     chiamata restituisce anche i valori. I diritti per azienda sono in cache
--     per transazione (private.office_company_rights).
do $genera$
declare tipi text; espressioni text;
begin
  select string_agg(format('%I %s', f.column_name, format_type(a.atttypid, a.atttypmod)), ', ' order by a.attnum),
         string_agg(format('case when coalesce((d.r ->> %L)::boolean, false) then o.%I end', f.right_name, f.column_name), ', ' order by a.attnum)
    into tipi, espressioni
    from private.office_projection_fields f
    join pg_attribute a on a.attrelid = 'public.orders'::regclass and a.attname = f.column_name
                       and a.attnum > 0 and not a.attisdropped
   where f.table_name = 'orders';
  if tipi is null then
    raise exception 'private.office_projection_fields non elenca le colonne protette di orders';
  end if;
  execute format(
    'create or replace function private.ordine_valori_protetti(p_id uuid) returns table(%s) '
    'language sql stable security definer set search_path = '''' as $corpo$ '
    'select %s from public.orders o '
    'cross join lateral (select private.office_diritti_commessa_visibile(o.company_id) as r) d '
    'where o.id = p_id $corpo$', tipi, espressioni);
end $genera$;

revoke all on function private.ordine_valori_protetti(uuid) from public, anon;
grant execute on function private.ordine_valori_protetti(uuid) to authenticated, service_role;
comment on function private.ordine_valori_protetti(uuid) is
  'Valori delle colonne protette di orders, mascherati dai diritti di chi chiama. La usa orders_visibili, che e'' security_invoker e dopo la revoca non puo'' leggerle dalla tabella. Generata da private.office_projection_fields: migrazione 20290801170000.';

-- (b) Per il codice server che ha bisogno del valore VERO (un trigger di
--     controllo, la copia dei dati del contratto sull'intervento, il calcolo
--     dell'IVA). Sta in `private`, che PostgREST non espone: non e'
--     raggiungibile dal browser. Non va mai richiamata da una funzione in
--     `public` che restituisca quei valori a chi non ha il permesso.
create or replace function private.ordine_riga_reale(p_id uuid)
returns public.orders language sql stable security definer set search_path = '' as $f$
  select o.* from public.orders o
   where o.id = p_id
     and (coalesce(auth.role(), '') = 'service_role' or private.office_visible_order(o.id))
$f$;
revoke all on function private.ordine_riga_reale(uuid) from public, anon;
grant execute on function private.ordine_riga_reale(uuid) to authenticated, service_role;
comment on function private.ordine_riga_reale(uuid) is
  'La riga di orders coi valori VERI, per il codice server che ne ha bisogno dopo la revoca per colonna. Solo le righe che chi chiama puo'' gia'' vedere. Non esposta da PostgREST (schema private): non va mai restituita a chi non ha «Venduto e importi». Migrazione 20290801170000.';

-- ---------------------------------------------------------------------------
-- 2. La vista: colonne protette dalla funzione, e le colonne che mancavano.
-- ---------------------------------------------------------------------------
-- La vista aveva 92 colonne su 96: tariffa_manodopera_id,
-- commercial_pipeline_id, commercial_calendar_id e commercial_opportunity_id
-- non c'erano, perche' aggiunte alla tabella dopo. Siccome il client manda ogni
-- lettura di `orders` alla vista, una select su quelle colonne falliva già.
-- CREATE OR REPLACE VIEW non permette di rinominare o riordinare le colonne
-- esistenti, quindi le nuove si aggiungono IN CODA: l'ordine della vista non è
-- quello della tabella. Si usa CREATE OR REPLACE (non DROP) per non perdere il
-- trigger INSTEAD OF `office_projection_write`, che regge le scritture.
-- Le colonne protette si prendono con un CAST al tipo esatto della tabella:
-- una funzione `returns table(...)` perde il modificatore di tipo (restituisce
-- `numeric`, non `numeric(10,2)`), e CREATE OR REPLACE VIEW non permette di
-- cambiare il tipo di una colonna che la vista ha già.
do $vista$
declare protette text[]; esistenti text; mancanti text;
begin
  select array_agg(column_name) into protette
    from private.office_projection_fields where table_name = 'orders';

  select string_agg(case when a.attname = any(protette)
                           then format('cast(p.%I as %s) as %I', a.attname, format_type(t.atttypid, t.atttypmod), a.attname)
                         else format('o.%I', a.attname) end, ', ' order by a.attnum)
    into esistenti
    from pg_attribute a
    left join pg_attribute t on t.attrelid = 'public.orders'::regclass and t.attname = a.attname
                            and t.attnum > 0 and not t.attisdropped
   where a.attrelid = 'public.orders_visibili'::regclass and a.attnum > 0 and not a.attisdropped;

  select string_agg(case when a.attname = any(protette)
                           then format('cast(p.%I as %s) as %I', a.attname, format_type(a.atttypid, a.atttypmod), a.attname)
                         else format('o.%I', a.attname) end, ', ' order by a.attnum)
    into mancanti
    from pg_attribute a
   where a.attrelid = 'public.orders'::regclass and a.attnum > 0 and not a.attisdropped
     and not exists (select 1 from pg_attribute v
                      where v.attrelid = 'public.orders_visibili'::regclass
                        and v.attnum > 0 and not v.attisdropped and v.attname = a.attname);

  execute format(
    'create or replace view public.orders_visibili with (security_invoker = true, security_barrier = true) as '
    'select %s from public.orders o '
    'left join lateral private.ordine_valori_protetti(o.id) p on true '
    'where coalesce(auth.role(), '''') = ''service_role'' or private.office_visible_order(o.id)',
    esistenti || coalesce(', ' || mancanti, ''));
end $vista$;

-- I permessi della vista non si toccano: CREATE OR REPLACE VIEW li conserva, e
-- authenticated e service_role ci scrivono attraverso il trigger INSTEAD OF.
revoke all on public.orders_visibili from public, anon;
comment on view public.orders_visibili is
  'Lettura del browser: stesse righe della tabella, importi e stato dei pagamenti solo a chi ha il permesso (private.ordine_valori_protetti). Le colonne aggiunte dopo stanno in coda, non nell''ordine della tabella. Migrazione 20290801170000.';

-- ---------------------------------------------------------------------------
-- 3. Le sei viste security_invoker che leggevano gli importi dalla tabella.
-- ---------------------------------------------------------------------------
-- Sono viste economiche: con la vista al posto della tabella danno gli stessi
-- numeri a chi ha il permesso e zero a chi non ce l'ha, invece di fallire.
do $letture_viste$
declare v record; def text; nuova text;
begin
  for v in select c.relname
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public'
              and c.relname in ('commesse_valore_pattuito', 'v_cg_lavori_in_corso',
                                'v_cg_portafoglio_commesse', 'v_ordine_esposizione',
                                'v_rate_commesse_dettaglio', 'v_rate_commesse_unificate')
  loop
    def := pg_get_viewdef(format('public.%I', v.relname)::regclass, true);
    nuova := regexp_replace(def, '((?:from|join)\s+)orders(\s+o\M)', '\1orders_visibili\2', 'gi');
    if nuova = def then
      if def ~ 'orders_visibili\s+o\M' then continue; end if;  -- già sistemata
      raise exception 'vista %: non trovo la lettura di orders, controllare a mano', v.relname;
    end if;
    execute format('create or replace view public.%I with (security_invoker = true) as %s', v.relname, nuova);
  end loop;
end $letture_viste$;

-- ---------------------------------------------------------------------------
-- 4. Le sei funzioni NON definer che leggevano le colonne protette.
-- ---------------------------------------------------------------------------
-- Girano col ruolo di chi chiama, quindi dopo la revoca fallirebbero. Le altre
-- quattro trovate dal censimento (commessa_assegna_subappaltatore,
-- crea_oda_materiali_atomica, rdo_aggiudica, scheda_commessa) leggono solo
-- colonne non protette e restano come sono; i trigger
-- check71_proteggi_incassi_storici e validate_order_total leggono NEW/OLD, che
-- non richiede alcun permesso di colonna.
do $funzioni$
declare def text; nuova text;
begin
  -- (a) check71_verifica_erogazione: trigger su orders E su order_installments,
  --     scatta a ogni scrittura. `select *` sulla commessa, e le serve il valore
  --     vero per il controllo.
  --     NB: l'ordine qui sotto (lettura, poi PERFORM … FOR UPDATE) e' SBAGLIATO
  --     e lo corregge 20290801170500: separa la lettura dal lock, e fra le due
  --     un'altra transazione puo' cambiare la riga. Il lock va messo prima.
  --     `FOUND` non c'entra: un'assegnazione in plpgsql non lo tocca.
  def := coalesce(pg_get_functiondef(to_regprocedure('public.check71_verifica_erogazione()')), '');
  nuova := replace(def,
    'select * into o from public.orders where id=oid for update;',
    'o := private.ordine_riga_reale(oid); perform 1 from public.orders where id=oid for update;');
  if nuova <> def then execute nuova;
  elsif def ~ 'select \* into o from public\.orders' then
    raise exception 'check71_verifica_erogazione: testo cambiato, controllare a mano';
  end if;

  -- (b) create_contract_intervention: due `select *`, le servono i valori veri
  --     del contratto da copiare sull'intervento.
  --     Si cerca per nome con `limit 1`, come gli altri blocchi qui sotto:
  --     `create_contract_intervention` ha una sola firma (verificato), quindi
  --     non c'e' ambiguita'. Con un overload `limit 1` prenderebbe una funzione
  --     a caso e andrebbe messa la firma per esteso in to_regprocedure().
  select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'create_contract_intervention' limit 1;
  def := coalesce(def, '');
  nuova := replace(def,
    'select * into v_parent from public.orders where id=p_contract_id and company_id=p_company_id and workflow_kind=''contratto'' for update;',
    'v_parent := private.ordine_riga_reale(p_contract_id); if v_parent.company_id is distinct from p_company_id or v_parent.workflow_kind is distinct from ''contratto'' then v_parent := null; end if; perform 1 from public.orders where id=p_contract_id and company_id=p_company_id and workflow_kind=''contratto'' for update;');
  nuova := replace(nuova,
    'select * into v_existing from public.orders where id=p_id;',
    'v_existing := private.ordine_riga_reale(p_id); perform 1 from public.orders where id=p_id;');
  if nuova <> def then execute nuova;
  elsif def ~ 'select \* into v_(parent|existing) from public\.orders' then
    raise exception 'create_contract_intervention: testo cambiato, controllare a mano';
  end if;

  -- (c) riclassifica_righe_storiche: `select *` solo per prendere la riga e
  --     bloccarla; usa campi non protetti, ma `select *` fallirebbe comunque.
  select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'riclassifica_righe_storiche' limit 1;
  def := coalesce(def, '');
  nuova := replace(def,
    'select * into o from public.orders where id=p_order_id and company_id=p_company_id and deleted_at is null for update;',
    'o := private.ordine_riga_reale(p_order_id); if o.company_id is distinct from p_company_id or o.deleted_at is not null then o := null; end if; perform 1 from public.orders where id=p_order_id and company_id=p_company_id and deleted_at is null for update;');
  if nuova <> def then execute nuova;
  elsif def ~ 'select \* into o from public\.orders' then
    raise exception 'riclassifica_righe_storiche: testo cambiato, controllare a mano';
  end if;

  -- (d) commessa_iva: calcola l'IVA della commessa e il risultato finisce anche
  --     nelle fatture. Deve restare il valore VERO, non quello mascherato,
  --     altrimenti chi non ha «Venduto e importi» emetterebbe fatture a IVA 0.
  select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'commessa_iva' limit 1;
  def := coalesce(def, '');
  nuova := replace(def,
    'from public.orders where id = p_order_id and deleted_at is null',
    'from private.ordine_riga_reale(p_order_id) orders where id = p_order_id and deleted_at is null');
  if nuova <> def then execute nuova;
  elsif def ~ 'from public\.orders where id = p_order_id' then
    raise exception 'commessa_iva: testo cambiato, controllare a mano';
  end if;

  -- (e) scadenzario_fonti: mostra payment_type nello scadenzario → dalla vista.
  select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'scadenzario_fonti' limit 1;
  def := coalesce(def, '');
  nuova := replace(def,
    'join public.orders o on o.id=r.order_id',
    'join public.orders_visibili o on o.id=r.order_id');
  if nuova <> def then execute nuova;
  elsif def ~ 'join public\.orders o on o\.id=r\.order_id' then
    raise exception 'scadenzario_fonti: testo cambiato, controllare a mano';
  end if;

  -- (f) scheda_cliente: mostra total_amount nella scheda → dalla vista.
  select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'scheda_cliente' limit 1;
  def := coalesce(def, '');
  nuova := replace(def, 'from public.orders o', 'from public.orders_visibili o');
  if nuova <> def then execute nuova;
  elsif def ~ 'from public\.orders o\M' then
    raise exception 'scheda_cliente: testo cambiato, controllare a mano';
  end if;
end $funzioni$;

-- ---------------------------------------------------------------------------
-- 5. Via le due regole restrittive della forma sbagliata.
-- ---------------------------------------------------------------------------
-- `office_financial_select` chiedeva `amounts` per vedere la riga: adesso gli
-- importi sono protetti per colonna, la regola non serve più e togliendola
-- l'elenco commesse torna a chi ha «can_view_orders» e non gli importi.
drop policy if exists office_financial_select on public.orders;

-- `office_log_financial_read` chiedeva amounts AND costs AND margins AND
-- personal per vedere la RIGA del registro attività, quindi il registro delle
-- commesse era vuoto per chi non ha costi e margini. Quello che può contenere
-- importi è il payload `valori`: si protegge quella colonna. Il client legge il
-- registro con un elenco di colonne esplicito che non la comprende
-- (UserActivityLogTab), quindi non cambia niente per nessuno.
drop policy if exists office_log_financial_read on public.user_action_log;

do $log$
declare libere text;
begin
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into libere
    from pg_attribute a
   where a.attrelid = 'public.user_action_log'::regclass and a.attnum > 0
     and not a.attisdropped and a.attname <> 'valori';
  execute 'revoke select on public.user_action_log from authenticated, anon';
  execute 'revoke select (valori) on public.user_action_log from authenticated, anon';
  execute format('grant select (%s) on public.user_action_log to authenticated', libere);
end $log$;

-- ---------------------------------------------------------------------------
-- 6. Permessi per colonna su orders: tutto tranne le colonne protette.
-- ---------------------------------------------------------------------------
-- Prima si toglie il GRANT di TABELLA: senza questo, revocare le singole
-- colonne non fa niente (il permesso di tabella le copre tutte).
do $colonne$
declare protette text; libere text;
begin
  select string_agg(quote_ident(column_name), ', ') into protette
    from private.office_projection_fields where table_name = 'orders';
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into libere
    from pg_attribute a
   where a.attrelid = 'public.orders'::regclass and a.attnum > 0 and not a.attisdropped
     and a.attname not in (select column_name from private.office_projection_fields where table_name = 'orders');
  if protette is null or libere is null then
    raise exception 'orders: elenco colonne protette o libere vuoto, non applico la revoca';
  end if;
  execute 'revoke select on public.orders from authenticated, anon';
  execute 'revoke select (' || protette || ') on public.orders from authenticated, anon';
  execute 'grant select (' || libere || ') on public.orders to authenticated';
end $colonne$;

-- ---------------------------------------------------------------------------
-- 7. Quarantena: i cloni dell'RPC commerciale restano da sistemare.
-- ---------------------------------------------------------------------------
-- 20290801124900 ha creato 35 copie NON definer delle RPC commerciali in
-- `private.commercial_rls_rpc_*`: girano col ruolo di chi chiama (per averne la
-- RLS) e leggono gli importi di orders, quindi dopo questa revoca non
-- funzionano. Oggi quel ramo è irraggiungibile — `private.commercial_rpc_restricted`
-- lo sceglie solo per le aziende con `commercial_resource_policies` o con
-- `marketing_calendars.booking_settings`, e non ce n'è nessuna (misurato il
-- 02/12/2026) — quindi la revoca non rompe niente dal vivo. Sono copie generate
-- dal corpo delle RPC definer originali: sistemarle vuol dire cambiare gli
-- originali (leggere gli importi da private.ordine_riga_reale) e rigenerare i
-- cloni, lavoro che non entra in questa migrazione.
-- Perché nessuno accenda la funzione commerciale senza accorgersene, la vista
-- qui sotto elenca chi è ancora scoperto e un trigger rifiuta di configurarla
-- finché non è vuota.
create or replace view private.commessa_importi_lettori_scoperti as
select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as funzione
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where not p.prosecdef and p.prokind = 'f' and n.nspname in ('public', 'private')
   and has_function_privilege('authenticated', p.oid, 'EXECUTE')
   and p.prosrc ~* '\morders\M'
   and p.prosrc !~ 'ordine_riga_reale|ordine_valori_protetti|orders_visibili'
   and exists (select 1 from private.office_projection_fields f
                where f.table_name = 'orders'
                  and p.prosrc ~* ('\m' || f.column_name || '\M'));
revoke all on private.commessa_importi_lettori_scoperti from public, anon, authenticated;
comment on view private.commessa_importi_lettori_scoperti is
  'Funzioni non definer, eseguibili da authenticated, che leggono ancora le colonne protette di orders dalla tabella grezza: una riga qui e'' una funzione che fallisce per chi la chiama. NON nasce vuota: ci sono i 35 cloni private.commercial_rls_rpc_* (vedi il blocco 7). 20290801170200 la ridefinisce escludendo le funzioni controllate a mano. Migrazione 20290801170000.';

create or replace function private.commessa_importi_guardia() returns trigger
language plpgsql security definer set search_path = '' as $g$
declare scoperte text;
begin
  select string_agg(funzione, ', ') into scoperte
    from private.commessa_importi_lettori_scoperti;
  if scoperte is not null then
    raise exception 'Prima di configurare l''accesso commerciale vanno sistemate le funzioni che leggono gli importi della commessa dalla tabella grezza: %', scoperte
      using errcode = '42501',
            hint = 'Far leggere gli importi da private.ordine_riga_reale nelle RPC originali e rigenerare i cloni private.commercial_rls_rpc_* (migrazioni 20290801124900 e 20290801170000).';
  end if;
  return new;
end $g$;
revoke all on function private.commessa_importi_guardia() from public, anon;

drop trigger if exists zz_commessa_importi_guardia on public.commercial_resource_policies;
create trigger zz_commessa_importi_guardia
  before insert or update on public.commercial_resource_policies
  for each row execute function private.commessa_importi_guardia();

drop trigger if exists zz_commessa_importi_guardia on public.marketing_calendars;
create trigger zz_commessa_importi_guardia
  before insert or update of booking_settings on public.marketing_calendars
  for each row when (new.booking_settings is not null and new.booking_settings <> 'null'::jsonb)
  execute function private.commessa_importi_guardia();
