-- Commessa interna: tappa 4 di docs/piano-nuovi-tipi-di-commessa.md.
-- Applicata il 22/12/2026. Va dopo 20291231200000 (usa orders.di_manutenzione e ridefinisce gli stessi trigger).
--
-- Un lavoro dell'azienda per sé (capannone, showroom): costi veri, nessun cliente, nessun prezzo.
-- 1. Il tipo «interna» e la sua forma: senza cliente, importo zero, fuori da generali e preventivi.
-- 2. L'interruttore, spento per tutti.
-- 3. Il budget, in una tabella sua: lo legge solo chi vede i costi della commessa.
-- 4. Creare e modificare: una funzione sola.
-- 5. Niente rate né lavori extra: creerebbero un ricavo.
-- 6. Nessuna automazione, webhook o fase da cantiere cliente.
-- 7. Fuori da venduto, medie e conteggi delle commesse dei clienti.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- 1. ----------------------------------------------------------------------------------------------
alter table public.orders drop constraint if exists orders_order_type_check;
alter table public.orders add constraint orders_order_type_check
  check (order_type = any (array['cliente', 'appaltatore_lavoro', 'interna'])) not valid;
alter table public.orders validate constraint orders_order_type_check;
alter table public.orders drop constraint if exists orders_interna_forma;
alter table public.orders add constraint orders_interna_forma check (
  order_type <> 'interna'
  or (customer_id is null and total_amount = 0 and workflow_kind = 'commessa'
      and commessa_generale_id is null and quote_id is null and not di_manutenzione)) not valid;
alter table public.orders validate constraint orders_interna_forma;

-- Dal browser non si cambia tipo: un lavoro vero segnato «interna» sparirebbe dal venduto.
create or replace function private.commessa_interna_protetta() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if current_user in ('authenticated', 'anon')
     and (new.order_type = 'interna') is distinct from (case when tg_op = 'UPDATE' then old.order_type = 'interna' else false end) then
    raise exception 'Una commessa interna si crea da «Nuova commessa» e non cambia tipo.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.commessa_interna_protetta() from public, anon, authenticated;
drop trigger if exists commessa_interna_protetta on public.orders;
create trigger commessa_interna_protetta before insert or update of order_type on public.orders
  for each row execute function private.commessa_interna_protetta();

-- 2. ----------------------------------------------------------------------------------------------
alter table public.company_commesse_generali_settings
  add column if not exists commessa_interna_attiva boolean not null default false;
comment on column public.company_commesse_generali_settings.commessa_interna_attiva is
  'true = in «Nuova commessa» compare «Commessa interna». Da sola non basta: resta il vincolo un_modo_di_creare.';

create or replace function public.commessa_interna_impostazione_salva(p_company_id uuid, p_attiva boolean) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null
     or not public.has_permission_for_company(auth.uid(), 'can_edit_settings_orders', p_company_id) then
    raise exception 'Non hai il permesso di cambiare queste impostazioni.' using errcode = '42501';
  end if;
  if p_attiva is null then
    raise exception 'Scelta non valida.' using errcode = '22023';
  end if;
  insert into public.company_commesse_generali_settings (company_id, modelli_attivi, commessa_interna_attiva, updated_by, updated_at)
  values (p_company_id, '{}', p_attiva, auth.uid(), now())
  on conflict (company_id) do update
    set commessa_interna_attiva = excluded.commessa_interna_attiva, updated_by = excluded.updated_by, updated_at = now();
  return p_attiva;
end $$;
revoke all on function public.commessa_interna_impostazione_salva(uuid, boolean) from public, anon;
grant execute on function public.commessa_interna_impostazione_salva(uuid, boolean) to authenticated;

-- 3. ----------------------------------------------------------------------------------------------
create table if not exists public.commesse_interne (
  order_id uuid primary key references public.orders(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  budget numeric(14,2) check (budget >= 0),
  created_by uuid,
  updated_at timestamptz not null default now()
);
create index if not exists commesse_interne_company_idx on public.commesse_interne (company_id);
comment on table public.commesse_interne is
  'Quanto si pensa di spendere per una commessa interna. Si scrive solo con commessa_interna_salva().';
alter table public.commesse_interne enable row level security;
revoke all on public.commesse_interne from anon, authenticated;
grant select on public.commesse_interne to authenticated;
drop policy if exists commesse_interne_lettura on public.commesse_interne;
create policy commesse_interne_lettura on public.commesse_interne for select to authenticated
  using (coalesce((private.office_order_rights(order_id) ->> 'costs')::boolean, false));
drop policy if exists blocco_utente_bloccato on public.commesse_interne;
create policy blocco_utente_bloccato on public.commesse_interne as restrictive for all to authenticated
  using (not (select public.utente_bloccato())) with check (not (select public.utente_bloccato()));

-- 4. ----------------------------------------------------------------------------------------------
-- p_commessa vuoto = se ne crea una. Il budget si tocca solo con p_con_budget, e solo chi vede i costi.
create or replace function public.commessa_interna_salva(
  p_azienda uuid, p_nome text, p_commessa uuid default null, p_budget numeric default null,
  p_con_budget boolean default false, p_indirizzo text default null
) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id uuid;
begin
  if auth.uid() is null or p_azienda is null
     or not public.has_permission_for_company(auth.uid(), 'can_edit_orders', p_azienda) then
    raise exception 'Non hai il permesso di creare o modificare commesse.' using errcode = '42501';
  end if;
  if private.commercial_rpc_restricted(p_azienda, case when p_commessa is null then array[]::uuid[] else array[p_commessa] end) then
    raise exception 'Chiedi a un amministratore di gestire le commesse interne.' using errcode = '42501';
  end if;
  if nullif(btrim(p_nome), '') is null then
    raise exception 'Scrivi il nome del lavoro.' using errcode = '22023';
  end if;
  if p_budget < 0 then
    raise exception 'Il budget non può essere negativo.' using errcode = '22023';
  end if;
  if p_con_budget and not coalesce((private.office_company_rights(p_azienda) ->> 'costs')::boolean, false) then
    raise exception 'Non hai il permesso di vedere i costi.' using errcode = '42501';
  end if;

  if p_commessa is null then
    if not exists (select 1 from public.company_commesse_generali_settings s
                    where s.company_id = p_azienda and s.commessa_interna_attiva) then
      raise exception 'Le commesse interne non sono attive: accendile in Impostazioni → Tipi di commessa.' using errcode = '22023';
    end if;
    insert into public.orders (company_id, created_by, description, order_type, workflow_kind, total_amount, work_address,
                               weekly_report_enabled, current_status_id)
    values (p_azienda, auth.uid(), btrim(p_nome), 'interna', 'commessa', 0, nullif(btrim(p_indirizzo), ''), false,
            (select s.id from public.order_statuses s where s.company_id = p_azienda order by s.position limit 1))
    returning id into v_id;
  else
    update public.orders o
       set description = btrim(p_nome),
           work_address = case when p_indirizzo is null then o.work_address else nullif(btrim(p_indirizzo), '') end
     where o.id = p_commessa and o.company_id = p_azienda and o.order_type = 'interna' and o.deleted_at is null
       and private.office_visible_order(o.id)
    returning o.id into v_id;
    if v_id is null then
      raise exception 'La commessa interna non è disponibile.' using errcode = 'P0002';
    end if;
  end if;

  if p_con_budget then
    insert into public.commesse_interne (order_id, company_id, budget, created_by)
    values (v_id, p_azienda, p_budget, auth.uid())
    on conflict (order_id) do update set budget = excluded.budget, updated_at = now();
  end if;
  return v_id;
end $$;
revoke all on function public.commessa_interna_salva(uuid, text, uuid, numeric, boolean, text) from public, anon;
grant execute on function public.commessa_interna_salva(uuid, text, uuid, numeric, boolean, text) to authenticated;

-- 5. ----------------------------------------------------------------------------------------------
create or replace function private.commessa_interna_senza_ricavi() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from public.orders o where o.id = new.order_id and o.order_type = 'interna') then
    raise exception 'Una commessa interna non ha un cliente: niente rate né lavori extra.' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function private.commessa_interna_senza_ricavi() from public, anon, authenticated;
drop trigger if exists commessa_interna_senza_ricavi on public.order_installments;
create trigger commessa_interna_senza_ricavi before insert or update of order_id on public.order_installments
  for each row execute function private.commessa_interna_senza_ricavi();
drop trigger if exists commessa_interna_senza_ricavi on public.ordini_variazione;
create trigger commessa_interna_senza_ricavi before insert or update of order_id on public.ordini_variazione
  for each row execute function private.commessa_interna_senza_ricavi();

-- 6. ----------------------------------------------------------------------------------------------
-- Gli stessi trigger di 20291231200000, con una condizione in più. Restano accesi quelli che servono anche
-- qui: codice, registro, calendario, avviso all'assegnatario.
drop trigger if exists automation_on_order_insert on public.orders;
create trigger automation_on_order_insert after insert on public.orders
  for each row when (not new.di_manutenzione and new.order_type <> 'interna') execute function public.trigger_automation_on_order();
drop trigger if exists automation_on_order_update on public.orders;
create trigger automation_on_order_update after update on public.orders
  for each row when (not new.di_manutenzione and new.order_type <> 'interna') execute function public.trigger_automation_on_order();
drop trigger if exists ia_order_created on public.orders;
create trigger ia_order_created after insert on public.orders
  for each row when (not new.di_manutenzione and new.order_type <> 'interna') execute function public.trigger_internal_automations('order_created', 'order');
drop trigger if exists ia_order_status on public.orders;
create trigger ia_order_status after update on public.orders
  for each row when (not new.di_manutenzione and new.order_type <> 'interna') execute function public.trigger_internal_auto_order_status();
drop trigger if exists trg_fire_order_automation on public.orders;
create trigger trg_fire_order_automation after insert or update on public.orders
  for each row when (not new.di_manutenzione and new.order_type <> 'interna') execute function public.fire_order_automation();
drop trigger if exists trg_flusso_su_commessa_nuova on public.orders;
create trigger trg_flusso_su_commessa_nuova after insert on public.orders
  for each row when (not new.di_manutenzione and new.order_type <> 'interna') execute function public.trg_applica_flusso_su_commessa_nuova();
drop trigger if exists global_webhook_record_event on public.orders;
create trigger global_webhook_record_event after insert or update on public.orders
  for each row when (not new.di_manutenzione and new.order_type <> 'interna') execute function private.global_webhook_record_event();
drop trigger if exists trg_orders_sal_raggiunto on public.orders;
create trigger trg_orders_sal_raggiunto after update of percentuale_avanzamento on public.orders
  for each row when (new.order_type <> 'interna') execute function public.fn_enqueue_sal_raggiunto();
drop trigger if exists trg_onboarding_first_order on public.orders;
create trigger trg_onboarding_first_order after insert on public.orders
  for each row when (new.order_type <> 'interna') execute function public._trg_onboarding_first_order();

-- 7. ----------------------------------------------------------------------------------------------
-- La vista da cui leggono i numeri di vendita e gli strumenti di Silvio.
do $$
declare
  v_def text := pg_get_viewdef('public.commesse_valore_pattuito'::regclass);
begin
  if v_def like '%''interna''%' then return; end if;
  if v_def !~ 'WHERE \(?deleted_at IS NULL\)?;\s*$' then
    raise exception 'commesse_valore_pattuito è cambiata: escludere le commesse interne a mano.';
  end if;
  execute 'create or replace view public.commesse_valore_pattuito with (security_invoker = true) as '
    || regexp_replace(v_def, 'WHERE \(?deleted_at IS NULL\)?;\s*$', 'WHERE deleted_at IS NULL AND order_type <> ''interna'';');
end $$;

-- Il numero nel nome delle funzioni interne è l'OID di quella pubblica: cambia da database a database, quindi si calcola.
-- Le funzioni che contano leggendo orders. I corpi stanno in due versioni, con e senza limiti di visibilità.
-- Restano dentro di proposito: programmazione dei cantieri, limite del piano, attività viste dalla piattaforma.
do $$
declare
  r record;
  f record;
  v_prima text;
  v_dopo text;
  v_trovate int;
begin
  for r in select * from (values
    ('public', 'get_metric', '(select * from public.orders where deleted_at is null)',
                             '(select * from public.orders where deleted_at is null and order_type <> ''interna'')'),
    ('public', 'agenzia_percorso', 'AND r.opportunity_id IS NULL AND r.quote_id IS NULL',
                                   'AND r.order_type <> ''interna'' AND r.opportunity_id IS NULL AND r.quote_id IS NULL'),
    ('public', 'bot_report_mattino_dati', 'o.status in (''active'',''in_corso'',''confermato'') and o.deleted_at is null',
                                          'o.status in (''active'',''in_corso'',''confermato'') and o.deleted_at is null and o.order_type <> ''interna'''),
    -- cruscotto_indicatori
    ('private', 'commercial_raw_rpc_' || 'public.cruscotto_indicatori(uuid)'::regprocedure::oid, 'and o.workflow_kind <> ''generale''', 'and o.workflow_kind <> ''generale'' and o.order_type <> ''interna'''),
    ('private', 'commercial_rls_rpc_' || 'public.cruscotto_indicatori(uuid)'::regprocedure::oid, 'and o.workflow_kind <> ''generale''', 'and o.workflow_kind <> ''generale'' and o.order_type <> ''interna'''),
    -- cg_get_marginalita_commesse: le interne hanno la loro riga, fuori da preventivato e margini
    ('private', 'commercial_raw_rpc_' || 'public.cg_get_marginalita_commesse(uuid,integer,text)'::regprocedure::oid, 'WHERE v.company_id = v_company_id', 'WHERE v.company_id = v_company_id AND o.order_type <> ''interna'''),
    ('private', 'commercial_rls_rpc_' || 'public.cg_get_marginalita_commesse(uuid,integer,text)'::regprocedure::oid, 'WHERE v.company_id = v_company_id', 'WHERE v.company_id = v_company_id AND o.order_type <> ''interna'''),
    -- commesse_da_completare: chiederebbe cliente, prezzo e rate che qui non esistono
    ('private', 'commercial_raw_rpc_' || 'public.commesse_da_completare(uuid,uuid,integer)'::regprocedure::oid, 'and coalesce(o.status, '''') not in (''completato'', ''annullato'')',
                                              'and o.order_type <> ''interna'' and coalesce(o.status, '''') not in (''completato'', ''annullato'')'),
    ('private', 'commercial_rls_rpc_' || 'public.commesse_da_completare(uuid,uuid,integer)'::regprocedure::oid, 'and coalesce(o.status, '''') not in (''completato'', ''annullato'')',
                                              'and o.order_type <> ''interna'' and coalesce(o.status, '''') not in (''completato'', ''annullato'')')
  ) x(schema, nome, cerca, metti)
  loop
    v_trovate := 0;
    for f in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = r.schema and p.proname = r.nome
    loop
      v_trovate := v_trovate + 1;
      v_prima := pg_get_functiondef(f.oid);
      continue when v_prima like '%order_type <> ''interna''%';
      v_dopo := replace(v_prima, r.cerca, r.metti);
      if v_dopo = v_prima then
        raise exception '%.% è cambiata: escludere le commesse interne a mano.', r.schema, r.nome;
      end if;
      execute v_dopo;
    end loop;
    if v_trovate = 0 then raise exception '%.% non esiste più.', r.schema, r.nome; end if;
  end loop;
end $$;

-- Due di quei corpi sono registrati con la loro impronta: cambiato il corpo, senza riallinearla ogni salvataggio
-- dell'accesso commerciale e dei calendari verrebbe rifiutato con 42501 (stesso caso di 20291227150100).
-- Il cambio aggiunge solo un filtro sul tipo di commessa: nessuna nuova lettura di importi.
do $impronta$
declare v_scoperte text;
begin
  if to_regclass('private.commessa_importi_lettori_verificati') is null then return; end if;
  update private.commessa_importi_lettori_verificati v
     set body_md5 = md5(p.prosrc), verificato_il = now()::date,
         motivo = 'Riallineato con commessa_interna: aggiunto solo il filtro che lascia fuori le commesse interne.'
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and v.funzione = 'private.' || p.proname and v.body_md5 is not null and v.body_md5 <> md5(p.prosrc)
     and p.proname in ('commercial_rls_rpc_' || 'public.cruscotto_indicatori(uuid)'::regprocedure::oid,
                       'commercial_rls_rpc_' || 'public.commesse_da_completare(uuid,uuid,integer)'::regprocedure::oid)
     and p.prosrc like '%order_type <> ''interna''%';
  select string_agg(funzione, ', ') into v_scoperte from private.commessa_importi_lettori_scoperti;
  if v_scoperte is not null then raise exception 'commessa_interna: restano funzioni da verificare: %', v_scoperte; end if;
end $impronta$;
