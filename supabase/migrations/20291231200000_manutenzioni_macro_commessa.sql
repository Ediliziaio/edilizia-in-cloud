-- Manutenzioni nelle commesse: tappa 3a (docs/piano-nuovi-tipi-di-commessa.md).
-- Applicata il 22/12/2026. Va dopo 20291231190000.
--
-- Macro  = commessa generale di tipo «manutenzione», una per cliente (più quella «senza contratto»).
-- Sotto  = una commessa per ogni cosa da curare; la scheda resta impianti_cliente, niente si copia.
-- Visita = resta un intervento (tickets), non una commessa.
--
-- 1. Il tipo nuovo, spento per tutti.
-- 2. orders.di_manutenzione: macro e sottocommesse non sono cantieri. Nessuna automazione, webhook,
--    fase automatica o avviso «commessa creata», e il cliente non le trova tra i suoi lavori.
-- 3. impianti_cliente.commessa_manutenzione_id: NON order_id, che è la commessa dell'installazione.
-- 4. L'intervento va da solo sulla sottocommessa, così il costo si conta lì e una volta sola.
-- 5. Portare dentro (con la prova prima) e tornare indietro.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- 1. ----------------------------------------------------------------------------------------------
alter table public.commesse_generali drop constraint if exists commesse_generali_modello;
alter table public.commesse_generali add constraint commesse_generali_modello
  check (modello in ('appalto', 'sviluppo', 'compravendita', 'manutenzione'));
alter table public.company_commesse_generali_settings drop constraint if exists company_commesse_generali_modelli;
alter table public.company_commesse_generali_settings add constraint company_commesse_generali_modelli
  check (modelli_attivi <@ array['appalto', 'sviluppo', 'compravendita', 'manutenzione']);

do $$
declare
  f record;
  v_prima text;
  v_dopo text;
begin
  for f in
    select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in ('commesse_generali_impostazioni_salva', 'generale_nome_modello')
       and p.prosrc not like '%manutenzione%'
  loop
    v_prima := pg_get_functiondef(f.oid);
    v_dopo := case f.proname
      when 'generale_nome_modello' then replace(v_prima, 'else p_modello end', 'when ''manutenzione'' then ''Manutenzioni'' else p_modello end')
      else replace(v_prima, 'array[''appalto'', ''sviluppo'', ''compravendita'']', 'array[''appalto'', ''sviluppo'', ''compravendita'', ''manutenzione'']') end;
    if v_dopo = v_prima then
      raise exception '% è cambiata: aggiungere «manutenzione» a mano.', f.proname;
    end if;
    execute v_dopo;
  end loop;
end $$;

-- 2. ----------------------------------------------------------------------------------------------
alter table public.orders add column if not exists di_manutenzione boolean not null default false;
comment on column public.orders.di_manutenzione is
  'Macro o sottocommessa di manutenzione: non è un cantiere. La scrivono solo le funzioni manutenzione_*.';

-- Su orders il browser legge per colonna: serve a non contare le manutenzioni tra i cantieri.
grant select (di_manutenzione) on public.orders to authenticated;

-- Il browser però non legge mai `orders`: ogni lettura passa da `orders_visibili`, che elenca le colonne una per una
-- (stesso caso e stesso metodo di 20290827130000). Senza, Cruscotto e Regia risponderebbero 42703.
do $vista$
declare d text; n int;
begin
  if to_regclass('public.orders_visibili') is null then return; end if;
  d := pg_get_viewdef('public.orders_visibili'::regclass, true);
  if position('di_manutenzione' in d) = 0 then
    if d !~* '\mFROM\M\s*\(?\s*(public\.)?orders\s+o\M' then
      raise exception 'Vista delle commesse non riconosciuta: non trovo «FROM orders o». Non la tocco.';
    end if;
    select count(*) into n from regexp_matches(d, E'\n   FROM\\M', 'g');
    if n <> 1 then raise exception 'Nella vista delle commesse trovo % punti dove finirebbe l''elenco delle colonne: non la tocco.', n; end if;
    execute 'create or replace view public.orders_visibili with (security_invoker = true, security_barrier = true) as '
      || regexp_replace(d, E'\n   FROM\\M', E',\n    o.di_manutenzione\n   FROM');
  end if;
  grant select (di_manutenzione) on public.orders_visibili to authenticated, service_role;
  if not has_column_privilege('authenticated', 'public.orders_visibili', 'di_manutenzione', 'SELECT') then
    raise exception 'orders_visibili.di_manutenzione c''è ma il browser non la può leggere.';
  end if;
end $vista$;

-- Dal browser non si marca niente: un cantiere vero segnato così smetterebbe di avvisare e sparirebbe
-- dal portale del cliente. Le funzioni manutenzione_* girano da proprietario e passano.
create or replace function private.manutenzione_segno_protetto() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if current_user in ('authenticated', 'anon')
     and new.di_manutenzione is distinct from (case when tg_op = 'UPDATE' then old.di_manutenzione else false end) then
    raise exception 'Le schede di manutenzione si creano da Assistenza → Manutenzioni.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.manutenzione_segno_protetto() from public, anon, authenticated;
drop trigger if exists manutenzione_segno_protetto on public.orders;
create trigger manutenzione_segno_protetto before insert or update of di_manutenzione on public.orders
  for each row execute function private.manutenzione_segno_protetto();

-- Dieci caldaie non sono dieci cantieri: fuori dal riquadro delle generali e dal rapporto del mattino.
do $$
declare
  f record;
  v_prima text;
  v_dopo text;
begin
  for f in
    select p.oid, p.proname,
           case when p.proname = 'bot_report_mattino_dati'
                then $a$o.status in ('active','in_corso','confermato') and o.deleted_at is null$a$
                else 'and public.can_see_order(o.id, o.assigned_to, o.destination_warehouse_id)' end as cerca,
           case when p.proname = 'bot_report_mattino_dati'
                then $a$o.status in ('active','in_corso','confermato') and o.deleted_at is null and not o.di_manutenzione$a$
                else 'and not o.di_manutenzione and public.can_see_order(o.id, o.assigned_to, o.destination_warehouse_id)' end as metti
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where (n.nspname = 'public' and p.proname = 'bot_report_mattino_dati')
        -- cruscotto_commesse_generali: il corpo sta nelle due versioni, con e senza limiti di visibilità
        -- (il numero nel nome è l'OID della funzione pubblica: cambia da database a database, quindi si calcola)
        or (n.nspname = 'private' and p.proname in (
             'commercial_raw_rpc_' || 'public.cruscotto_commesse_generali(uuid)'::regprocedure::oid,
             'commercial_rls_rpc_' || 'public.cruscotto_commesse_generali(uuid)'::regprocedure::oid))
  loop
    v_prima := pg_get_functiondef(f.oid);
    continue when v_prima like '%di_manutenzione%';
    v_dopo := replace(v_prima, f.cerca, f.metti);
    if v_dopo = v_prima then
      raise exception '% è cambiata: escludere le manutenzioni a mano.', f.proname;
    end if;
    execute v_dopo;
  end loop;
end $$;

drop trigger if exists automation_on_order_insert on public.orders;
create trigger automation_on_order_insert after insert on public.orders
  for each row when (not new.di_manutenzione) execute function public.trigger_automation_on_order();
drop trigger if exists automation_on_order_update on public.orders;
create trigger automation_on_order_update after update on public.orders
  for each row when (not new.di_manutenzione) execute function public.trigger_automation_on_order();
drop trigger if exists ia_order_created on public.orders;
create trigger ia_order_created after insert on public.orders
  for each row when (not new.di_manutenzione) execute function public.trigger_internal_automations('order_created', 'order');
drop trigger if exists ia_order_status on public.orders;
create trigger ia_order_status after update on public.orders
  for each row when (not new.di_manutenzione) execute function public.trigger_internal_auto_order_status();
drop trigger if exists trg_fire_order_automation on public.orders;
create trigger trg_fire_order_automation after insert or update on public.orders
  for each row when (not new.di_manutenzione) execute function public.fire_order_automation();
drop trigger if exists trg_flusso_su_commessa_nuova on public.orders;
create trigger trg_flusso_su_commessa_nuova after insert on public.orders
  for each row when (not new.di_manutenzione) execute function public.trg_applica_flusso_su_commessa_nuova();
drop trigger if exists trg_cliente_stato_commessa on public.orders;
create trigger trg_cliente_stato_commessa after update of current_status_id on public.orders
  for each row when (not new.di_manutenzione) execute function public.trg_fn_cliente_stato_commessa();
drop trigger if exists trg_notify_order_status_change on public.orders;
create trigger trg_notify_order_status_change after update on public.orders
  for each row when (not new.di_manutenzione) execute function public.notify_order_status_change();
-- Per una commessa eliminata il webhook non manda comunque niente: DELETE si può lasciare fuori.
drop trigger if exists global_webhook_record_event on public.orders;
create trigger global_webhook_record_event after insert or update on public.orders
  for each row when (not new.di_manutenzione) execute function private.global_webhook_record_event();

-- Il cliente vede le sue commesse dal portale: le schede di manutenzione non sono lavori suoi.
do $$
declare
  v_regola text;
begin
  select qual into v_regola from pg_policies
   where schemaname = 'public' and tablename = 'orders' and policyname = 'orders_lettura_authenticated';
  if v_regola like '%di_manutenzione%' then return; end if;
  if v_regola is null or strpos(v_regola, '(customer_id = ( SELECT auth.uid() AS uid))') = 0 then
    raise exception 'orders_lettura_authenticated è cambiata: escludere le manutenzioni a mano.';
  end if;
  execute 'alter policy orders_lettura_authenticated on public.orders using ('
    || replace(v_regola, '(customer_id = ( SELECT auth.uid() AS uid))',
                         '((customer_id = ( SELECT auth.uid() AS uid)) AND (NOT di_manutenzione))') || ')';
end $$;

-- 3. ----------------------------------------------------------------------------------------------
alter table public.impianti_cliente add column if not exists commessa_manutenzione_id uuid;
comment on column public.impianti_cliente.commessa_manutenzione_id is
  'La sottocommessa di questa cosa da curare. order_id è un''altra cosa: la commessa che l''ha installata.';
alter table public.impianti_cliente drop constraint if exists impianti_cliente_commessa_manutenzione_fkey;
-- Niente chiave esterna di proposito: con due legami fra impianti_cliente e orders l'API non sa più quale usare e il
-- calendario, che legge «commessa:orders(…)», perderebbe le manutenzioni di tutte le aziende. Il legame lo tengono i
-- due trigger: qui sotto chi scrive, e questo quando la commessa viene cancellata davvero.
create or replace function private.manutenzione_commessa_cancellata() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.impianti_cliente set commessa_manutenzione_id = null where commessa_manutenzione_id = old.id;
  return old;
end $$;
revoke all on function private.manutenzione_commessa_cancellata() from public, anon, authenticated;
drop trigger if exists manutenzione_commessa_cancellata on public.orders;
create trigger manutenzione_commessa_cancellata after delete on public.orders
  for each row when (old.di_manutenzione) execute function private.manutenzione_commessa_cancellata();
create unique index if not exists impianti_cliente_commessa_manutenzione_uidx
  on public.impianti_cliente (commessa_manutenzione_id) where commessa_manutenzione_id is not null;

-- Il collegamento lo scrivono solo le funzioni qui sotto: dal browser si potrebbe puntare a
-- una commessa di un'altra azienda, o a un cantiere vero.
create or replace function private.manutenzione_collegamento_valido() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.commessa_manutenzione_id is not null and not exists (
    select 1 from public.orders o
     where o.id = new.commessa_manutenzione_id and o.company_id = new.company_id
       and o.di_manutenzione and o.workflow_kind = 'commessa'
  ) then
    raise exception 'Questa commessa non è una scheda di manutenzione.' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function private.manutenzione_collegamento_valido() from public, anon, authenticated;
drop trigger if exists manutenzione_collegamento_valido on public.impianti_cliente;
create trigger manutenzione_collegamento_valido
  before insert or update of commessa_manutenzione_id, company_id on public.impianti_cliente
  for each row execute function private.manutenzione_collegamento_valido();

-- 4. ----------------------------------------------------------------------------------------------
create or replace function private.manutenzione_intervento_sulla_sottocommessa() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_sotto uuid;
  v_installazione uuid;
begin
  -- Un intervento già assegnato resta dov'è, salvo quando si decide (o si toglie) la garanzia.
  if new.impianto_id is null
     or (tg_op = 'UPDATE' and new.order_id is not null
         and coalesce(new.motivo_gratuito = 'garanzia', false) = coalesce(old.motivo_gratuito = 'garanzia', false)) then
    return new;
  end if;
  select o.id, i.order_id into v_sotto, v_installazione
    from public.impianti_cliente i
    join public.orders o on o.id = i.commessa_manutenzione_id and o.deleted_at is null
   where i.id = new.impianto_id and i.company_id = new.company_id;
  -- La garanzia la paga il cantiere che ha installato, non la manutenzione.
  if new.motivo_gratuito = 'garanzia' and v_installazione is not null and v_sotto is not null then
    if new.order_id is null or new.order_id = v_sotto then
      new.order_id := v_installazione;
    end if;
  elsif v_sotto is not null
     and (new.order_id is null or (new.order_id = v_installazione and new.motivo_gratuito is distinct from 'garanzia')) then
    new.order_id := v_sotto;
  end if;
  return new;
end $$;
revoke all on function private.manutenzione_intervento_sulla_sottocommessa() from public, anon, authenticated;
drop trigger if exists manutenzione_intervento_sulla_sottocommessa on public.tickets;
create trigger manutenzione_intervento_sulla_sottocommessa
  before insert or update of impianto_id, motivo_gratuito, costo_materiale, costo_trasferta, costo_orario_applicato, ore_effettive, durata_ore
  on public.tickets for each row execute function private.manutenzione_intervento_sulla_sottocommessa();

-- impianto_id in più: collegare la cosa a un intervento già chiuso ne porta anche il costo.
drop trigger if exists trg_costo_da_ticket on public.tickets;
create trigger trg_costo_da_ticket
  after insert or update of order_id, impianto_id, motivo_gratuito, costo_materiale, costo_trasferta, costo_orario_applicato, ore_effettive, durata_ore, subject
  on public.tickets for each row execute function public.sincronizza_costo_da_ticket();

-- Aprire un intervento sposta la commessa in «Assistenza»: vale per i cantieri, non per una scheda.
do $$
declare
  v_def text;
begin
  select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'auto_move_order_to_assistenza';
  if v_def like '%di_manutenzione%' then return; end if;
  if v_def is null or strpos(v_def, 'from public.orders where id = new.order_id;') = 0 then
    raise exception 'auto_move_order_to_assistenza è cambiata: escludere le manutenzioni a mano.';
  end if;
  execute replace(v_def, 'from public.orders where id = new.order_id;',
                         'from public.orders where id = new.order_id and not di_manutenzione;');
end $$;

-- 5. ----------------------------------------------------------------------------------------------
create or replace function private.manutenzione_controlla_chi(p_azienda uuid, p_impianti uuid[]) returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or p_azienda is null
     or not (public.has_permission_for_company(auth.uid(), 'can_edit_orders', p_azienda)
             or public.has_permission_for_company(auth.uid(), 'can_edit_tickets', p_azienda)) then
    raise exception 'Non hai il permesso di organizzare le manutenzioni.' using errcode = '42501';
  end if;
  if private.commercial_rpc_restricted(p_azienda, p_impianti) then
    raise exception 'Chiedi a un amministratore di organizzare le manutenzioni.' using errcode = '42501';
  end if;
end $$;
revoke all on function private.manutenzione_controlla_chi(uuid, uuid[]) from public, anon, authenticated;

-- Spostare la commessa di un intervento non è una novità per il cliente: niente automazioni.
-- created_at = now(): solo quelle nate in questa transazione.
create or replace function private.manutenzione_zitta(p_impianto uuid) returns void
language sql security definer set search_path = public, pg_temp as $$
  delete from public.internal_automation_queue q using public.tickets t
   where q.entity_type = 'ticket' and q.entity_id = t.id and q.created_at = now() and t.impianto_id = p_impianto;
  delete from public.internal_automation_enrollments e using public.tickets t
   where e.entity_type = 'ticket' and e.entity_id = t.id and e.created_at = now() and t.impianto_id = p_impianto;
$$;
revoke all on function private.manutenzione_zitta(uuid) from public, anon, authenticated;

-- Le cose di un cliente stanno sotto la sua macro. Un cliente con una cosa sola e nessun contratto
-- sta nella macro comune (senza cliente): quando si aggiunge la seconda, o il contratto, passa nella sua.
create or replace function private.manutenzione_porta(p_azienda uuid, p_impianti uuid[], p_macro uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r record;
  v_macro uuid;
  v_cliente text;
  v_sotto uuid;
  v_attuale uuid;
  v_toccate uuid[] := '{}';
  v_nuove uuid[] := '{}';
begin
  perform pg_advisory_xact_lock(hashtextextended('manutenzione_macro:' || p_azienda::text, 0));

  if p_macro is not null and not exists (
    select 1 from public.orders o join public.commesse_generali g on g.order_id = o.id
     where o.id = p_macro and o.company_id = p_azienda and o.deleted_at is null and g.modello = 'manutenzione'
  ) then
    raise exception 'La commessa di manutenzioni non è disponibile.' using errcode = 'P0002';
  end if;

  for r in
    select i.id, i.codice, i.customer_id, i.order_id as installazione, i.tipo_impianto, i.marca, i.modello, i.commessa_manutenzione_id,
           coalesce(nullif(btrim(p.business_name), ''), nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), 'Cliente') as cliente,
           (select coalesce(nullif(btrim(w.work_address), ''), nullif(btrim(w.indirizzo_lavori), ''))
              from public.orders w where w.id = i.order_id and w.company_id = p_azienda) as indirizzo,
           (select count(*) from public.impianti_cliente a
             where a.company_id = p_azienda and a.customer_id = i.customer_id and a.attivo) > 1
           or exists (select 1 from public.contratti_manutenzione c
                       where c.company_id = p_azienda and c.customer_id = i.customer_id and c.stato = 'attivo') as macro_sua
      from public.impianti_cliente i
      left join public.profiles p on p.id = i.customer_id
     where i.company_id = p_azienda
       -- Chi passa nella sua macro si porta dietro le altre sue cose già nella macro comune.
       and (i.id = any (p_impianti) or (p_macro is null and i.commessa_manutenzione_id is not null and exists (
             select 1 from public.impianti_cliente s where s.id = any (p_impianti)
                and s.company_id = p_azienda and s.customer_id = i.customer_id)))
     order by i.codice nulls last, i.id
     for update of i
  loop
    v_attuale := null;
    select o.commessa_generale_id into v_attuale
      from public.orders o join public.orders m on m.id = o.commessa_generale_id
     where o.id = r.commessa_manutenzione_id and o.deleted_at is null and m.deleted_at is null;
    -- Già sotto una macro del suo cliente: resta dov'è.
    if p_macro is null and v_attuale is not null
       and exists (select 1 from public.orders m where m.id = v_attuale and m.customer_id is not null) then
      continue;
    end if;
    if p_macro is not null and exists (
      select 1 from public.orders m where m.id = p_macro and m.customer_id is distinct from r.customer_id and m.customer_id is not null
    ) then
      raise exception 'Questa commessa di manutenzioni è di un altro cliente.' using errcode = '23514';
    end if;

    v_macro := p_macro;
    if v_macro is null then
      select o.id into v_macro
        from public.orders o join public.commesse_generali g on g.order_id = o.id
       where o.company_id = p_azienda and o.deleted_at is null and g.modello = 'manutenzione'
         and o.customer_id = r.customer_id
       order by o.created_at, o.id limit 1;
    end if;
    if v_macro is null and not r.macro_sua then
      select o.id into v_macro
        from public.orders o join public.commesse_generali g on g.order_id = o.id
       where o.company_id = p_azienda and o.deleted_at is null and g.modello = 'manutenzione'
         and o.customer_id is null
       order by o.created_at, o.id limit 1;
    end if;
    if v_macro is null then
      v_cliente := case when r.macro_sua then r.cliente end;
      insert into public.orders (company_id, created_by, description, workflow_kind, total_amount, di_manutenzione,
                                 customer_id, client_name, weekly_report_enabled, giornale_auto_enabled)
      values (p_azienda, auth.uid(),
              case when r.macro_sua then 'Manutenzioni — ' || r.cliente else 'Manutenzioni senza contratto' end,
              'generale', 0, true, case when r.macro_sua then r.customer_id end, v_cliente, false, false)
      returning id into v_macro;
      insert into public.commesse_generali (order_id, company_id, modello, created_by)
      values (v_macro, p_azienda, 'manutenzione', auth.uid());
      v_nuove := v_nuove || v_macro;
    end if;

    if v_attuale is distinct from v_macro then
      if exists (select 1 from public.orders o where o.id = r.commessa_manutenzione_id) then
        -- C'era già, sotto un'altra macro o nel cestino: si riprende la stessa, con la sua storia.
        update public.orders set commessa_generale_id = v_macro, deleted_at = null
         where id = r.commessa_manutenzione_id;
        v_sotto := r.commessa_manutenzione_id;
      else
        insert into public.orders (company_id, created_by, description, workflow_kind, total_amount, di_manutenzione,
                                   commessa_generale_id, customer_id, client_name, work_address, order_code,
                                   weekly_report_enabled, giornale_auto_enabled)
        values (p_azienda, auth.uid(),
                upper(left(replace(r.tipo_impianto, '_', ' '), 1)) || substr(replace(r.tipo_impianto, '_', ' '), 2)
                  || coalesce(' — ' || nullif(btrim(concat_ws(' ', r.marca, r.modello)), ''), ''),
                'commessa', 0, true, v_macro, r.customer_id, r.cliente, r.indirizzo,
                -- Il codice della manutenzione, se è libero; altrimenti il numero commessa dell'azienda.
                case when nullif(btrim(r.codice), '') is not null and not exists (
                  select 1 from public.orders x where x.company_id = p_azienda and lower(x.order_code) = lower(btrim(r.codice))
                ) then btrim(r.codice) end,
                false, false)
        returning id into v_sotto;
        update public.impianti_cliente set commessa_manutenzione_id = v_sotto where id = r.id;
      end if;
      -- Gli interventi ancora aperti e senza commessa vengono con lei. Quelli chiusi no: il loro costo
      -- comparirebbe oggi nei conti di mesi già passati. Restano nella storia della scheda.
      -- Le riparazioni in garanzia vanno sul cantiere che ha installato.
      update public.tickets t
         set order_id = case when t.motivo_gratuito = 'garanzia' then coalesce(r.installazione, v_sotto) else v_sotto end
       where t.impianto_id = r.id and t.company_id = p_azienda and t.order_id is null
         and coalesce(t.status::text, '') not in ('risolto', 'chiuso', 'annullato', 'preventivo_rifiutato');
      perform private.manutenzione_zitta(r.id);
      v_toccate := v_toccate || r.id;
    end if;
  end loop;

  return coalesce((
    select jsonb_agg(m order by m ->> 'nome', m ->> 'macro_id') from (
      select jsonb_build_object(
               'macro_id', g.id, 'nome', g.description, 'cliente', g.client_name, 'nuova', g.id = any (v_nuove),
               'cose', jsonb_agg(jsonb_build_object('impianto_id', i.id, 'commessa_id', o.id, 'nome', o.description,
                                                    'codice', i.codice, 'cliente', o.client_name) order by i.codice, i.id)) as m
        from public.impianti_cliente i
        join public.orders o on o.id = i.commessa_manutenzione_id
        join public.orders g on g.id = o.commessa_generale_id
       where i.id = any (v_toccate)
       group by g.id, g.description, g.client_name) x), '[]'::jsonb);
end $$;
revoke all on function private.manutenzione_porta(uuid, uuid[], uuid) from public, anon, authenticated;

-- Un contratto attivo dà al cliente la sua macro: chi stava in quella comune ci passa da solo.
create or replace function private.manutenzione_contratto_attivo() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_comune uuid[];
begin
  select array_agg(i.id) into v_comune
    from public.impianti_cliente i
    join public.orders o on o.id = i.commessa_manutenzione_id and o.deleted_at is null
    join public.orders m on m.id = o.commessa_generale_id and m.customer_id is null
   where i.company_id = new.company_id and i.customer_id = new.customer_id;
  if v_comune is not null then
    begin
      perform private.manutenzione_porta(new.company_id, v_comune, null);
    exception when others then
      -- Il contratto si salva comunque: la manutenzione resta nella macro comune.
      raise warning 'manutenzione_contratto_attivo: %', sqlerrm;
    end;
  end if;
  return null;
end $$;
revoke all on function private.manutenzione_contratto_attivo() from public, anon, authenticated;
drop trigger if exists manutenzione_contratto_attivo on public.contratti_manutenzione;
create trigger manutenzione_contratto_attivo after insert or update of stato, customer_id on public.contratti_manutenzione
  for each row when (new.stato = 'attivo') execute function private.manutenzione_contratto_attivo();

create or replace function public.manutenzione_porta_in_commesse(
  p_azienda uuid, p_impianti uuid[], p_macro uuid default null, p_prova boolean default false
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_esito jsonb;
begin
  perform private.manutenzione_controlla_chi(p_azienda, p_impianti);
  if not exists (select 1 from public.company_commesse_generali_settings s
                  where s.company_id = p_azienda and 'manutenzione' = any (s.modelli_attivi)) then
    raise exception 'Le manutenzioni nelle commesse non sono attive. Si accendono da Impostazioni → Tipi di commessa.' using errcode = '22023';
  end if;
  if not p_prova then
    return private.manutenzione_porta(p_azienda, p_impianti, p_macro);
  end if;
  -- La prova è il lavoro vero, annullato: quello che si vede è quello che succederà.
  begin
    v_esito := private.manutenzione_porta(p_azienda, p_impianti, p_macro);
    raise exception 'prova' using errcode = 'EIC01';
  exception when sqlstate 'EIC01' then
    return v_esito;
  end;
end $$;
revoke all on function public.manutenzione_porta_in_commesse(uuid, uuid[], uuid, boolean) from public, anon;
grant execute on function public.manutenzione_porta_in_commesse(uuid, uuid[], uuid, boolean) to authenticated, service_role;

-- Tornare indietro: la sottocommessa va nel cestino (il collegamento resta, così riportandola dentro
-- si riprende la stessa). Se ci si è lavorato sopra come commessa, non si nasconde niente: si rifiuta.
create or replace function public.manutenzione_togli_dalle_commesse(p_azienda uuid, p_impianti uuid[]) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r record;
  v_tolte integer := 0;
begin
  perform private.manutenzione_controlla_chi(p_azienda, p_impianti);
  perform pg_advisory_xact_lock(hashtextextended('manutenzione_macro:' || p_azienda::text, 0));
  for r in
    select i.id, o.id as sotto, o.commessa_generale_id as macro, o.description
      from public.impianti_cliente i
      join public.orders o on o.id = i.commessa_manutenzione_id and o.deleted_at is null
     where i.company_id = p_azienda and i.id = any (p_impianti)
     order by i.id
     for update of o
  loop
    if exists (select 1 from public.company_costs c where c.order_id = r.sotto and c.ticket_id is null)
       or exists (select 1 from public.campo_rapportini c where c.order_id = r.sotto)
       or exists (select 1 from public.order_work_phases f where f.order_id = r.sotto)
       or exists (select 1 from public.purchase_orders a where a.order_id = r.sotto)
       or exists (select 1 from public.documenti_fiscali d where d.ordine_id = r.sotto) then
      raise exception '«%» ha già costi, rapportini, fasi, ordini o fatture suoi: non si può togliere dalle commesse.', r.description
        using errcode = '23514';
    end if;
    update public.orders set deleted_at = now() where id = r.sotto;
    -- Gli interventi restano nella scheda, senza commessa: una visita a canone non deve finire
    -- sul margine del cantiere che ha installato, magari chiuso da anni.
    update public.tickets t set order_id = null where t.order_id = r.sotto;
    perform private.manutenzione_zitta(r.id);
    -- Macro rimasta vuota: nel cestino anche lei, se nessuno ci ha fatturato sopra.
    update public.orders m set deleted_at = now()
     where m.id = r.macro and m.di_manutenzione and m.deleted_at is null
       and not exists (select 1 from public.orders f where f.commessa_generale_id = m.id and f.deleted_at is null)
       and not exists (select 1 from public.documenti_fiscali d where d.ordine_id = m.id)
       and not exists (select 1 from public.company_costs c where c.order_id = m.id);
    v_tolte := v_tolte + 1;
  end loop;
  return v_tolte;
end $$;
revoke all on function public.manutenzione_togli_dalle_commesse(uuid, uuid[]) from public, anon;
grant execute on function public.manutenzione_togli_dalle_commesse(uuid, uuid[]) to authenticated, service_role;
