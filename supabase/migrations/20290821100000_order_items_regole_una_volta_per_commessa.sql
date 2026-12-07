-- Materiali di commessa (order_items): le regole di lettura costano una volta per
-- commessa, non una volta per riga. Chi vede cosa NON cambia.
--
-- Il 07/12/2026, in Demo Azienda 2, leggere i materiali come utente costava 4-6 s
-- (1.974 righe), magazzino_riepilogo 2,9 s, e sotto carico le GET della pagina
-- Magazzino andavano in 500. Due controlli rifatti per OGNI riga:
--
-- 1. la restrittiva commercial_ancestor_select passava to_jsonb(order_items.*) —
--    la riga intera — a commercial_ancestor_access, che risale la catena
--    commessa → preventivo → … (~1,6 ms a riga);
-- 2. le permissive «Staff can manage order items if permitted» e
--    order_items_lettura_authenticated chiedevano EXISTS su orders_visibili, cioè
--    le regole di orders, per ogni riga (~1-2,5 ms a riga).
--
-- Ma per una riga di order_items l'esito di entrambi dipende solo da tre colonne:
--   * la catena commerciale legge della riga soltanto order_id, survey_id e
--     section_id (le altre chiavi che cerca — company_id, contact_id,
--     pipeline_id, calendar_id, entity_*, metadata… — order_items non le ha), e
--     usa la PRESENZA della chiave survey_id per decidere la tabella di
--     section_id: jsonb_build_object la mette sempre, anche a NULL, come
--     to_jsonb(riga);
--   * la visibilità della commessa dipende solo da order_id.
-- Quindi l'esito si calcola una volta per chiave e si ricorda per il resto
-- dell'istruzione (set_config locale, come già commercial_member e
-- commercial_governo_attivo), con nella chiave l'utente e statement_timestamp():
-- un'altra istruzione, o un altro utente, ricalcola.
--
-- order_items_ordine_visibile è SECURITY INVOKER: la visibilità passa dalla
-- stessa orders_visibili, con le regole di chi legge, come prima.
-- order_items_antenato_visibile è SECURITY DEFINER solo per leggere l'azienda
-- della commessa e chiamare private.commercial_member; la catena resta
-- commercial_ancestor_access, identica, con auth.uid() di chi legge.
--
-- Prova (07/12/2026, transazioni annullate, copia di order_items, 2.466 righe):
-- espressione vecchia e nuova confrontate riga per riga, per la restrittiva e
-- per le due permissive, su titolare, solo-vedere, staff che modifica,
-- magazzino, cliente, operaio assegnato, commercialista, staff di un'altra
-- azienda, super admin: 0 differenze. Tempi come titolare (1.974 righe):
-- 4,3 s → 0,75 s; operaio 0,9 s; magazzino_riepilogo 2,9 s → 0,1 s.
--
-- Restano come prima le restrittive di scrittura (commercial_ancestor_insert,
-- _update, _delete): toccano poche righe alla volta.

-- 07/12/2026: `begin;`/`commit;` espliciti. `apply_migration` avvolge da sé il
-- file in una transazione, ma il deploy delle migrazioni dei rami di anteprima
-- no: lì `lock table` qui sotto rispondeva «LOCK TABLE can only be used in
-- transaction blocks» (25P01) e il controllo Supabase Preview si è fermato.
-- Senza transazione anche i `set local` non varrebbero niente.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- ---------------------------------------------------------------------------
-- 1. La catena commerciale della riga, una volta per (commessa, rilievo, sezione)
-- ---------------------------------------------------------------------------
create or replace function private.order_items_antenato_visibile(p_order uuid, p_survey uuid, p_section uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $f$
declare k text; m text; chiave text; pos int; ok boolean; comp uuid;
begin
  -- Una sola variabile per utente e istruzione, con dentro «,chiave=esito» per ogni
  -- chiave già vista. NON una variabile per chiave: ogni set_config locale resta
  -- nella pila dei GUC fino alla fine della transazione, e PostgreSQL ripercorre
  -- quella pila all'uscita di ogni funzione con SET search_path (tutto il motore
  -- commerciale): con una variabile per commessa i tempi crescevano col quadrato.
  k := 'commercial.oia' || md5(coalesce(auth.uid()::text, '-') || '|' || statement_timestamp()::text);
  chiave := ',' || coalesce(p_order::text, '-') || coalesce('|' || p_survey::text, '')
            || coalesce('/' || p_section::text, '') || '=';
  m := coalesce(current_setting(k, true), '');
  pos := strpos(m, chiave);
  if pos > 0 then
    case substr(m, pos + length(chiave), 1)
      when 't' then return true; when 'f' then return false; else return null;
    end case;
  end if;
  -- Chi non è membro dell'azienda della commessa riceve «no» dalla catena in ogni
  -- suo ramo: governo spento → commercial_member(azienda della riga, cioè della
  -- commessa); catena semplice → commercial_member(stessa azienda); catena
  -- completa → commercial_actor_row_allowed(…, azienda della commessa), che
  -- comincia con commercial_member. Lo si chiede prima (il motore lo ricorda per
  -- utente e azienda), così la catena gira solo per le commesse della propria
  -- azienda: PostgreSQL valuta le restrittive PRIMA delle permissive, su tutte le
  -- righe lette. Solo se la commessa esiste e ha un'azienda; altrimenti decide la catena.
  select o.company_id into comp from public.orders o where o.id = p_order;
  if comp is not null and not private.commercial_member(auth.uid(), comp) then
    ok := false;
  else
    -- Le sole chiavi di order_items che la catena legge; survey_id va messa anche
    -- se NULL (la catena ne guarda la presenza).
    ok := public.commercial_ancestor_access(null::uuid,
            jsonb_build_object('order_id', p_order, 'survey_id', p_survey, 'section_id', p_section), 'view');
  end if;
  m := coalesce(current_setting(k, true), '');
  perform set_config(k, m || chiave || case when ok then 't' when not ok then 'f' else 'n' end, true);
  return ok;
end $f$;

comment on function private.order_items_antenato_visibile(uuid, uuid, uuid) is
  'Restrittiva di lettura di order_items: commercial_ancestor_access sulla riga, calcolata una volta per chiave e istruzione. Vedi 20290821100000.';

-- ---------------------------------------------------------------------------
-- 2. La commessa è in orders_visibili (e, per chi modifica, can_see_order)
-- ---------------------------------------------------------------------------
create or replace function private.order_items_ordine_visibile(p_order uuid, p_modifica boolean)
returns boolean
language plpgsql
stable
set search_path = ''
as $f$
declare k text; m text; chiave text; pos int; v text; vis boolean := false; vede boolean := false;
begin
  if p_order is null then return false; end if;
  -- Stessa memoria della funzione sopra: una variabile per utente, ruolo e istruzione.
  k := 'commercial.oiv' || md5(coalesce(auth.uid()::text, '-') || '|' || coalesce(auth.role(), '-') || '|'
       || current_user || '|' || statement_timestamp()::text);
  chiave := ',' || p_order::text || '=';
  m := coalesce(current_setting(k, true), '');
  pos := strpos(m, chiave);
  if pos > 0 then
    v := substr(m, pos + length(chiave), 2);
  else
    -- Le stesse due domande di prima, sulla stessa vista, con le regole di chi legge.
    select true, coalesce(public.can_see_order(o.id, o.assigned_to, o.destination_warehouse_id), false)
      into vis, vede
      from public.orders_visibili o
     where o.id = p_order;
    vis := coalesce(vis, false);
    vede := coalesce(vede, false);
    v := case when vis then 't' else 'f' end || case when vede then 't' else 'f' end;
    m := coalesce(current_setting(k, true), '');
    perform set_config(k, m || chiave || v, true);
  end if;
  if p_modifica then return v = 'tt'; end if;
  return left(v, 1) = 't';
end $f$;

comment on function private.order_items_ordine_visibile(uuid, boolean) is
  'Regole di order_items: EXISTS su orders_visibili (e can_see_order se p_modifica), una volta per commessa e istruzione. Vedi 20290821100000.';

-- Dentro la stessa permissiva, il controllo su orders_visibili va dopo quelli
-- economici (permesso, azienda della commessa): costo alto.
alter function private.order_items_antenato_visibile(uuid, uuid, uuid) cost 1000;
alter function private.order_items_ordine_visibile(uuid, boolean) cost 1000;

revoke all on function private.order_items_antenato_visibile(uuid, uuid, uuid) from public, anon;
revoke all on function private.order_items_ordine_visibile(uuid, boolean) from public, anon;
grant execute on function private.order_items_antenato_visibile(uuid, uuid, uuid) to authenticated, service_role;
grant execute on function private.order_items_ordine_visibile(uuid, boolean) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Le regole: stesso testo, i due controlli per riga sostituiti
-- ---------------------------------------------------------------------------
-- Scorciatoia del titolare. «Company admins can manage their order items» (FOR
-- ALL) concede già tutto a chi è company_admin sulle commesse della propria
-- azienda: has_role(company_admin) AND get_order_company_id = la mia azienda.
-- Le permissive si sommano in OR, e PostgreSQL le valuta in ordine inverso di
-- nome: quella del titolare per ULTIMA, dopo aver chiesto orders_visibili per
-- ogni commessa. Ripetere la stessa condizione davanti al controllo su
-- orders_visibili non cambia l'OR complessivo (né per SELECT né per le scritture,
-- dove anche quella del titolare vale): lo rende solo inutile per il titolare.
--
-- 07/12/2026: la scorciatoia chiede `e_amministratore_di` dell'azienda dell'utente,
-- non `has_role('company_admin')` nudo. Il ruolo nudo non dice di quale azienda si è
-- amministratore, e il guardiano di `amministratoreDiQualeAzienda` lo ferma: il
-- controllo «Critical tests / core» era rosso su main per queste due regole. Qui la
-- riga era gia' legata all'azienda dell'utente dalla condizione sopra, quindi il
-- significato non cambia: si aggiunge soltanto l'utente bloccato, che non deve
-- passare. Resta una `select` senza colonne della riga, cioe' calcolata una volta per
-- richiesta e non per riga: e' il motivo di questa migrazione.
lock table public.order_items in access exclusive mode;

drop policy if exists commercial_ancestor_select on public.order_items;
create policy commercial_ancestor_select on public.order_items
  as restrictive for select to authenticated
  using (private.order_items_antenato_visibile(order_id, survey_id, section_id));

drop policy if exists "Staff can manage order items if permitted" on public.order_items;
create policy "Staff can manage order items if permitted" on public.order_items
  as permissive for all to authenticated
  using (
    (select public.has_permission((select auth.uid()), 'can_edit_orders'::text))
    and public.get_order_company_id(order_id) = (select public.get_user_company_id((select auth.uid())))
    and ((select public.e_amministratore_di((select public.get_user_company_id((select auth.uid())))))
         or private.order_items_ordine_visibile(order_id, true))
  )
  with check (
    (select public.has_permission((select auth.uid()), 'can_edit_orders'::text))
    and public.get_order_company_id(order_id) = (select public.get_user_company_id((select auth.uid())))
    and ((select public.e_amministratore_di((select public.get_user_company_id((select auth.uid())))))
         or private.order_items_ordine_visibile(order_id, true))
  );

drop policy if exists order_items_lettura_authenticated on public.order_items;
create policy order_items_lettura_authenticated on public.order_items
  as permissive for select to authenticated
  using (
    (
      (select public.has_permission((select auth.uid()), 'can_view_orders'::text))
      and public.get_order_company_id(order_id) = (select public.get_user_company_id((select auth.uid())))
      and ((select public.e_amministratore_di((select public.get_user_company_id((select auth.uid())))))
           or private.order_items_ordine_visibile(order_id, false))
    )
    or public.user_can_read_accountant_company(public.get_order_company_id(order_id))
    or (public.is_warehouse_user() and destination_warehouse_id = any (public.get_my_warehouse_ids()))
  );

commit;
