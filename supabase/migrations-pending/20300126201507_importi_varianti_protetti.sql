-- Gli importi delle varianti arrivano solo a chi ha «Venduto e importi». Prima parte: la vista e i lettori.
--
-- IN ATTESA DEL SÌ DEL TITOLARE. Prima di spostarla in supabase/migrations/ ricontrollare che la versione sia ancora
-- libera e successiva all'ultima registrata.
--
-- Prima: chi non ha «Venduto e importi» vedeva la commessa senza prezzo, ma delle sue varianti riceveva dal database
-- l'importo, i prezzi delle voci scritti dentro la descrizione e il link di firma, che apre il documento col prezzo.
--
-- Lo schema è quello delle fasi (20290327110000), NON una regola restrittiva sulle righe:
--   * la vista `ordini_variazione_visibili` è security_invoker: stesse righe della tabella, stesse regole. Chi vede la
--     commessa continua a vedere numero, titolo, stato, giorni e date di ogni variante;
--   * le colonne protette passano da una funzione che guarda il permesso: importo e link vuoti, e nella
--     descrizione gli importi in euro diventano «—» (il testo dei lavori resta);
--   * il browser legge dalla vista senza cambiare le chiamate: lo fa il client, che riscrive le letture
--     (lib/orders/protectedVariationRequests.ts). Le scritture restano sulla tabella.
--
-- In due migrazioni, e in questo ordine:
--   1. questa, che non toglie niente a nessuno (crea la vista e ci sposta chi legge da utente);
--   2. l'app e la funzione `variante-commessa` online;
--   3. `importi_varianti_colonne`, che toglie la lettura diretta delle colonne. Prima, il `select("*")` delle pagine vecchie
--      fallirebbe per tutti, amministratori compresi.
--
-- Le bozze (`order_variation_workspaces`) e i documenti (`order_variation_documents`) non hanno una vista: nessuna
-- pagina li legge dal database. Li dà solo la funzione `variante-commessa`, che toglie prezzi e costi a chi non può
-- vederli.
--
-- Il cliente della commessa vede gli importi delle sue varianti, come prima; il link di firma non passa da qui. Le note
-- interne no: sono dell'azienda. Quali varianti riceve lo decide `varianti_portale_cliente`.
-- Si può rilanciare: ogni passo riconosce il lavoro già fatto.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- ── 1. Chi vede cosa ─────────────────────────────────────────────────────────────────────────────────────────
-- Il servizio, i cron e i conti interni non hanno un utente davanti: leggono tutto, come dalla tabella.
create or replace function private.variante_importi_visibili(p_company uuid)
returns boolean language sql stable set search_path = ''
as $f$
 select coalesce(auth.role(), '') not in ('authenticated', 'anon')
     or coalesce((private.diritti_economici_azienda(p_company) ->> 'amounts')::boolean, false)
$f$;

-- Gli importi in euro scritti in un testo diventano «—»: «2 pz x 85,00 € = 170,00 €» → «2 pz x — = —». Riconosce la cifra
-- col simbolo o la parola euro, prima o dopo; una cifra senza «euro» accanto non si distingue da una misura e resta.
-- La stessa regola è nell'app (lib/orders/variationImporti.ts, `testoSenzaImporti`): si cambiano insieme, le confronta
-- src/test/security/variantiImportiProtetti.test.ts.
create or replace function private.testo_senza_importi(p_testo text)
returns text language sql immutable set search_path = ''
as $f$
 select regexp_replace(p_testo,
   '[-−]?[0-9]+(?:[.,''’\u00a0\u202f][0-9]+| [0-9]{3}(?![0-9]))*(?:[.,][-–]{1,2})?[ \u00a0\u202f]*(?:(?:mila|mln|milion[ei](?: di)?|k)[ \u00a0\u202f]*)?(?:€|euro?\M)(?:[ \u00a0\u202f]*[-−]?[0-9]+(?:[.,''’\u00a0\u202f][0-9]+| [0-9]{3}(?![0-9]))*)?'
   || '|(?:€|\meuro?)(?:/[a-z0-9²³]{1,6})?[ \u00a0\u202f:]*[-−]?[0-9]+(?:[.,''’\u00a0\u202f][0-9]+| [0-9]{3}(?![0-9]))*',
   '—', 'gi')
$f$;

create or replace function private.variante_importo(p_id uuid)
returns numeric language sql stable security definer set search_path = ''
as $f$
 select v.impatto_economico from public.ordini_variazione v
  where v.id = p_id and private.variante_importi_visibili(v.company_id)
$f$;

create or replace function private.variante_descrizione(p_id uuid)
returns text language sql stable security definer set search_path = ''
as $f$
 select case when private.variante_importi_visibili(v.company_id) then v.descrizione
             else private.testo_senza_importi(v.descrizione) end
   from public.ordini_variazione v where v.id = p_id
$f$;

-- Il link di firma apre il documento col prezzo: chi non vede gli importi non lo riceve.
create or replace function private.variante_token_firma(p_id uuid)
returns text language sql stable security definer set search_path = ''
as $f$
 select v.firma_token from public.ordini_variazione v
  where v.id = p_id and private.variante_importi_visibili(v.company_id)
$f$;

-- Le note interne sono di chi lavora nell'azienda (stessa condizione di `company_access_odv`): il cliente della commessa legge
-- le sue varianti dalla stessa vista, e non le riceve.
create or replace function private.variante_note_interne(p_id uuid)
returns text language sql stable security definer set search_path = ''
as $f$
 select v.note_interne from public.ordini_variazione v
  where v.id = p_id
    and (coalesce(auth.role(), '') not in ('authenticated', 'anon')
      or (v.company_id = public.get_my_company_id() and not public.utente_e_cliente_esterno()))
$f$;

-- Il costo previsto di un lavoro extra sta nella bozza: lo legge chi vede i costi, o chi ha importi e margini, da cui si
-- ricava. È la stessa regola di `variation_workspace_read`.
create or replace function private.variante_costo_previsto(p_id uuid)
returns text language sql stable security definer set search_path = ''
as $f$
 select nullif(btrim(w.content ->> 'estimatedCost'), '')
   from public.order_variation_workspaces w
  where w.variation_id = p_id
    and (coalesce(auth.role(), '') not in ('authenticated', 'anon')
      or coalesce((private.diritti_economici_azienda(w.company_id) ->> 'costs')::boolean, false)
      or (coalesce((private.diritti_economici_azienda(w.company_id) ->> 'margins')::boolean, false)
          and coalesce((private.diritti_economici_azienda(w.company_id) ->> 'amounts')::boolean, false)))
$f$;

revoke all on function private.variante_importi_visibili(uuid), private.testo_senza_importi(text), private.variante_importo(uuid),
  private.variante_descrizione(uuid), private.variante_token_firma(uuid), private.variante_note_interne(uuid), private.variante_costo_previsto(uuid) from public, anon;
grant execute on function private.variante_importi_visibili(uuid), private.testo_senza_importi(text), private.variante_importo(uuid),
  private.variante_descrizione(uuid), private.variante_token_firma(uuid), private.variante_note_interne(uuid), private.variante_costo_previsto(uuid) to authenticated, service_role;

-- ── 2. La vista: stesse colonne nello stesso ordine; le protette passano dalla funzione ──────────────────────
-- Una colonna nuova della tabella arriva al browser rilanciando questo blocco e quello dei permessi (`importi_varianti_colonne`).
do $viste$
declare
 protette constant jsonb := '{"impatto_economico":"private.variante_importo","descrizione":"private.variante_descrizione","firma_token":"private.variante_token_firma","note_interne":"private.variante_note_interne"}';
 cols text;
begin
 select string_agg(case when protette ? a.attname
     then format('%s(v.id) as %I', protette ->> a.attname, a.attname)
     else format('v.%I', a.attname) end, ', ' order by a.attnum)
   into cols
   from pg_attribute a
  where a.attrelid = 'public.ordini_variazione'::regclass and a.attnum > 0 and not a.attisdropped;
 execute format('create or replace view public.ordini_variazione_visibili with (security_invoker = true) as select %s from public.ordini_variazione v', cols);
 revoke all on public.ordini_variazione_visibili from public, anon;
 grant select on public.ordini_variazione_visibili to authenticated, service_role;
 comment on view public.ordini_variazione_visibili is
  'Lettura del browser: stesse righe di ordini_variazione (security_invoker); importo, prezzi nella descrizione e link di firma solo a chi ha «Venduto e importi»; note interne solo a chi lavora nell''azienda.';
end $viste$;

-- ── 3. Il totale delle varianti approvate ────────────────────────────────────────────────────────────────────
-- Lo usano le funzioni interne, che fanno i loro controlli e devono avere il numero vero, e quelle che girano coi
-- permessi di chi chiama, che lo hanno solo col permesso. Due letture separate: chi non può leggere la colonna della
-- tabella non deve nemmeno nominarla nella sua.
create or replace function public.commessa_varianti_approvate(p_order uuid)
returns numeric language plpgsql stable set search_path to 'public'
as $f$
begin
 if current_user in ('authenticated', 'anon') then
  return (select coalesce(sum(coalesce(v.impatto_economico, 0)), 0)
            from public.ordini_variazione_visibili v
           where v.order_id = p_order and v.status = 'approvato');
 end if;
 return (select coalesce(sum(coalesce(v.impatto_economico, 0)), 0)
           from public.ordini_variazione v
          where v.order_id = p_order and v.status = 'approvato');
end $f$;
revoke all on function public.commessa_varianti_approvate(uuid) from public, anon;
grant execute on function public.commessa_varianti_approvate(uuid) to authenticated, service_role;

-- ── 4. Chi legge le varianti coi permessi di chi chiama passa dalla vista ────────────────────────────────────
-- Si cambia solo il pezzo indicato, sulla versione che c'è. A chi ha il permesso arrivano gli stessi numeri.
-- Delle funzioni dietro il controllo commerciale si cambia la copia che gira coi permessi di chi chiama; quella
-- ufficiale gira da proprietario, fa i suoi controlli e resta com'è. Rifare una copia dal testo ufficiale, dopo la
-- seconda migrazione, darebbe un errore di permesso: qui si rilancia questo blocco.
do $lettori$
declare
  passo record;
  pubblica regprocedure;
  numero text;
  copia regprocedure;
  prima record;
  dopo record;
  corpo text;
  lettore text;
begin
  for passo in select * from (values
    ('public.commessa_iva', '(uuid)', 'sum(ov.impatto_economico) from public.ordini_variazione ov', 'sum(ov.impatto_economico) from public.ordini_variazione_visibili ov'),
    ('public.scheda_commessa', '(uuid,uuid,boolean,boolean)', 'from public.ordini_variazione v where', 'from public.ordini_variazione_visibili v where'),
    ('public.commessa_generale_riepilogo', '(uuid)', 'sum(v.impatto_economico) from public.ordini_variazione v where', 'sum(v.impatto_economico) from public.ordini_variazione_visibili v where'),
    ('public.cruscotto_trend_12m', '(uuid)', 'sum(coalesce(v.impatto_economico, 0)) from public.ordini_variazione v', 'sum(coalesce(v.impatto_economico, 0)) from public.ordini_variazione_visibili v'),
    ('public.cliente_rate_commesse', '(uuid)', 'sum(coalesce(v.impatto_economico, 0)) from public.ordini_variazione v', 'sum(coalesce(v.impatto_economico, 0)) from public.ordini_variazione_visibili v'),
    ('public.cruscotto_indicatori', '(uuid)', 'sum(coalesce(v.impatto_economico, 0)) from ordini_variazione v', 'sum(coalesce(v.impatto_economico, 0)) from ordini_variazione_visibili v'),
    ('public.generale_varianti_elenco', '(uuid)', 'from public.ordini_variazione v', 'from public.ordini_variazione_visibili v'),
    ('public.generale_varianti_elenco', '(uuid)', 'nullif(btrim(w.content ->> ''estimatedCost''), '''')', 'private.variante_costo_previsto(w.variation_id)')
  ) v(api, argomenti, vecchio, nuovo)
  loop
    pubblica := to_regprocedure(passo.api || passo.argomenti);
    if pubblica is null then raise exception 'Manca %.', passo.api || passo.argomenti using errcode = '55000'; end if;
    select substring(p.prosrc from 'commercial_(?:rls|raw|guard)_rpc_([0-9]+)') into numero
      from pg_catalog.pg_proc p where p.oid = pubblica;
    copia := case when numero is null then pubblica
                  else to_regprocedure('private.commercial_rls_rpc_' || numero || passo.argomenti) end;
    if copia is null then raise exception 'Manca la copia di % coi permessi di chi chiama.', pubblica using errcode = '55000'; end if;

    select * into strict prima from pg_catalog.pg_proc where oid = copia;
    if prima.prosecdef then continue; end if;                            -- gira da proprietario: fa i suoi controlli
    if position(passo.nuovo in prima.prosrc) > 0 then continue; end if;  -- già fatta
    if cardinality(string_to_array(prima.prosrc, passo.vecchio)) <> 2 then
      raise exception 'Versione inattesa di %: il punto da correggere non c''è una volta sola.', copia using errcode = '55000';
    end if;
    corpo := replace(prima.prosrc, passo.vecchio, passo.nuovo);
    execute replace(pg_get_functiondef(copia), prima.prosrc, corpo);
    select * into strict dopo from pg_catalog.pg_proc where oid = copia;
    if dopo.prosrc is distinct from corpo
       or row(prima.proowner, prima.proacl, prima.proconfig, prima.prosecdef, prima.proargtypes, prima.prorettype, prima.prolang, prima.provolatile)
          is distinct from row(dopo.proowner, dopo.proacl, dopo.proconfig, dopo.prosecdef, dopo.proargtypes, dopo.prorettype, dopo.prolang, dopo.provolatile)
    then raise exception 'Contratto di % alterato.', copia using errcode = '55000'; end if;

    -- Chi legge gli importi delle commesse è registrato con l'impronta del corpo: si aggiorna solo se quella di prima è
    -- quella verificata. Qui si legge un importo in meno, non uno in più.
    if to_regclass('private.commessa_importi_lettori_verificati') is not null then
      lettore := case when numero is null then 'public.' else 'private.' end || prima.proname;
      if exists (select 1 from private.commessa_importi_lettori_verificati v
                  where v.funzione = lettore and v.body_md5 is not null and v.body_md5 <> md5(prima.prosrc)) then
        raise exception 'Il lettore % ha altre modifiche da verificare.', lettore using errcode = '55000';
      end if;
      update private.commessa_importi_lettori_verificati v
         set body_md5 = md5(corpo), verificato_il = current_date,
             motivo = v.motivo || ' · importi_varianti_protetti: legge le varianti da ordini_variazione_visibili.'
       where v.funzione = lettore and v.body_md5 = md5(prima.prosrc);
    end if;
  end loop;
end
$lettori$;

-- ── 5. Il registro della commessa ────────────────────────────────────────────────────────────────────────────
-- «Chi ha cambiato cosa» conserva i valori cambiati: `private.office_log_values` toglie quelli che qui risultano importi.
do $registro$
begin
 if to_regclass('private.office_projection_fields') is not null then
  insert into private.office_projection_fields(table_name, column_name, right_name) values
    ('ordini_variazione', 'impatto_economico', 'amounts'),
    ('ordini_variazione', 'descrizione', 'amounts')
  on conflict (table_name, column_name) do update set right_name = excluded.right_name;
 end if;
end $registro$;
