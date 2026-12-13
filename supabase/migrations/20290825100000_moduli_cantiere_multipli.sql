-- Più moduli di cantiere per azienda, e la scelta di quale vale su una commessa (08/12/2026, lotto 1 del
-- piano docs/piano-personalizzazione-rapportini-rendiconti-20261208.md, lacune M1 e M9).
--
-- Perché. `moduli_cantiere_un_rapportino` era unico su company_id: un'impresa che fa edile E serramenti non
-- poteva avere due moduli di rapportino, né scegliere quale vale per tipo di commessa, committente o
-- lavorazione. Al censimento dell'08/12/2026 su 58 aziende solo 3 avevano un modulo: è il limite che lo
-- spiega. I modelli di verbale potevano già essere più d'uno, ma nessuno li assegnava: CampoVerbale
-- prendeva quello che trovava.
--
-- LA CATENA DI RISOLUZIONE, per ogni tipo di modulo (rapportino, verbale), in quest'ordine:
--   1. il modulo scelto a mano sulla commessa (orders.modulo_rapportino_id / orders.modulo_verbale_id):
--      è la forzatura dell'ufficio su quel singolo cantiere, e vince su tutto;
--   2. l'assegnazione che corrisponde (moduli_cantiere_assegnazioni), dalla più precisa alla più generica:
--      committente (orders.customer_id) → lavorazione (orders.tipo_lavoro) → tipo di commessa
--      (orders.order_type). Una sola assegnazione per azienda, tipo, criterio e valore;
--   3. il modulo predefinito dell'azienda per quel tipo (moduli_cantiere.predefinito), uno solo;
--   4. null → si lavora come oggi (SCHEMA_COME_OGGI nel client, nessun modello di verbale assegnato).
-- A ogni passo il modulo deve essere attivo e non cancellato: un modulo spento o cestinato non blocca il
-- cantiere, si scende al passo successivo.
--
-- Compatibilità. Chi ha già un modulo non cambia comportamento: il backfill marca `predefinito` ogni modulo
-- che è l'unico del suo tipo nella sua azienda (al 08/12/2026 sono tutti e cinque: tre rapportini e due
-- verbali, uno per azienda). Senza alcun modulo la catena torna null e non cambia niente.
--
-- Nota su `moduli_cantiere_uso`: conta i documenti per chiave di campo su tutta l'azienda, non per modulo.
-- Con più moduli una chiave usata dal modulo A irrigidisce anche il modulo B (il tipo non si cambia). È
-- conservativo di proposito: i valori stanno nei documenti con la loro chiave, non col modulo che li ha
-- generati, e abbassare la guardia riscriverebbe il passato.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- 1. Il modulo predefinito dell'azienda, al posto dell'unicità per azienda.
alter table public.moduli_cantiere add column if not exists predefinito boolean not null default false;
drop index if exists public.moduli_cantiere_un_rapportino;
-- Uno solo per azienda e per tipo.
create unique index if not exists moduli_cantiere_un_predefinito
  on public.moduli_cantiere (company_id, tipo) where predefinito and deleted_at is null;
-- Le due chiavi composte che reggono i riferimenti qui sotto: un'assegnazione e una commessa non possono
-- puntare al modulo di un'altra azienda, e un'assegnazione non può cambiare tipo sotto i piedi.
create unique index if not exists moduli_cantiere_id_azienda on public.moduli_cantiere (id, company_id);
create unique index if not exists moduli_cantiere_id_azienda_tipo on public.moduli_cantiere (id, company_id, tipo);

-- Chi ha un solo modulo di quel tipo lavora come prima: quello è il predefinito.
update public.moduli_cantiere m
   set predefinito = true
 where m.deleted_at is null and not m.predefinito
   and not exists (select 1 from public.moduli_cantiere p
                    where p.company_id = m.company_id and p.tipo = m.tipo and p.deleted_at is null and p.predefinito)
   and (select count(*) from public.moduli_cantiere q
         where q.company_id = m.company_id and q.tipo = m.tipo and q.deleted_at is null) = 1;

-- 2. Le assegnazioni: quale modulo vale per quale tipo di commessa, committente o lavorazione.
create table if not exists public.moduli_cantiere_assegnazioni (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  modulo_id uuid not null,
  -- Ripetuto dal modulo e tenuto fermo dalla chiave composta: serve all'unicità per tipo.
  tipo text not null check (tipo in ('rapportino', 'verbale')),
  criterio text not null check (criterio in ('tipo_commessa', 'committente', 'lavorazione')),
  valore text not null check (btrim(valore) <> '' and length(valore) <= 120),
  creato_il timestamptz not null default now(),
  creato_da uuid references auth.users(id) on delete set null,
  constraint moduli_cantiere_assegnazioni_modulo_fkey
    foreign key (modulo_id, company_id, tipo) references public.moduli_cantiere (id, company_id, tipo) on delete cascade
);
create unique index if not exists moduli_cantiere_assegnazioni_una
  on public.moduli_cantiere_assegnazioni (company_id, tipo, criterio, lower(btrim(valore)));
create index if not exists moduli_cantiere_assegnazioni_modulo on public.moduli_cantiere_assegnazioni (modulo_id);

alter table public.moduli_cantiere_assegnazioni enable row level security;
-- Si legge come i moduli; si scrive solo con le funzioni qui sotto.
drop policy if exists moduli_cantiere_assegnazioni_lettura on public.moduli_cantiere_assegnazioni;
create policy moduli_cantiere_assegnazioni_lettura on public.moduli_cantiere_assegnazioni for select to authenticated
  using (not (select public.utente_bloccato())
         and (public.has_permission_for_company((select auth.uid()), 'can_view_settings_orders', company_id)
              or public.has_permission_for_company((select auth.uid()), 'can_view_orders', company_id)));
grant select on public.moduli_cantiere_assegnazioni to authenticated;
revoke insert, update, delete on public.moduli_cantiere_assegnazioni from authenticated, anon;

-- 3. La forzatura sulla singola commessa.
alter table public.orders add column if not exists modulo_rapportino_id uuid;
alter table public.orders add column if not exists modulo_verbale_id uuid;
do $$ begin
  alter table public.orders add constraint orders_modulo_rapportino_fkey
    foreign key (modulo_rapportino_id, company_id) references public.moduli_cantiere (id, company_id)
    on delete set null (modulo_rapportino_id);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.orders add constraint orders_modulo_verbale_fkey
    foreign key (modulo_verbale_id, company_id) references public.moduli_cantiere (id, company_id)
    on delete set null (modulo_verbale_id);
exception when duplicate_object then null; end $$;

-- La chiave composta tiene l'azienda, non il tipo: senza questo si potrebbe mettere un modello di verbale
-- nel posto del rapportino, e la catena lo ignorerebbe in silenzio.
create or replace function public.orders_modulo_cantiere_coerente()
returns trigger language plpgsql set search_path = public
as $$
begin
  if new.modulo_rapportino_id is not null
     and not exists (select 1 from public.moduli_cantiere m where m.id = new.modulo_rapportino_id and m.tipo = 'rapportino') then
    raise exception 'Il modulo scelto per i rapportini non è un modulo di rapportino.' using errcode = '22023';
  end if;
  if new.modulo_verbale_id is not null
     and not exists (select 1 from public.moduli_cantiere m where m.id = new.modulo_verbale_id and m.tipo = 'verbale') then
    raise exception 'Il modello scelto per i verbali non è un modello di verbale.' using errcode = '22023';
  end if;
  return new;
end $$;
drop trigger if exists trg_orders_modulo_cantiere on public.orders;
create trigger trg_orders_modulo_cantiere before insert or update on public.orders
  for each row when (new.modulo_rapportino_id is not null or new.modulo_verbale_id is not null)
  execute function public.orders_modulo_cantiere_coerente();

-- 4. La catena, in un posto solo. Interna: nessun controllo di permesso, lo fa chi la chiama.
create or replace function private.modulo_cantiere_risolvi(p_order_id uuid, p_tipo text)
returns uuid language sql stable security definer set search_path = public, private
as $$
  with o as (
    select id, company_id, order_type, customer_id, tipo_lavoro,
           case when p_tipo = 'verbale' then modulo_verbale_id else modulo_rapportino_id end as scelto
      from public.orders where id = p_order_id and deleted_at is null
  ), usabili as (
    select m.id, m.company_id, m.predefinito from public.moduli_cantiere m
     where m.tipo = p_tipo and m.attivo and m.deleted_at is null
  )
  select coalesce(
    -- 1. scelto sulla commessa
    (select u.id from usabili u join o on u.company_id = o.company_id and u.id = o.scelto),
    -- 2. l'assegnazione che corrisponde, dalla più precisa
    (select u.id
       from public.moduli_cantiere_assegnazioni a
       join usabili u on u.id = a.modulo_id
       join o on o.company_id = a.company_id
      where a.tipo = p_tipo
        and case a.criterio
              when 'committente' then o.customer_id is not null and lower(btrim(a.valore)) = lower(o.customer_id::text)
              when 'tipo_commessa' then lower(btrim(a.valore)) = lower(o.order_type)
              when 'lavorazione' then o.tipo_lavoro is not null and lower(btrim(a.valore)) = lower(btrim(o.tipo_lavoro))
            end
      order by case a.criterio when 'committente' then 1 when 'lavorazione' then 2 else 3 end
      limit 1),
    -- 3. il predefinito dell'azienda
    (select u.id from usabili u join o on u.company_id = o.company_id where u.predefinito)
  )
$$;
revoke all on function private.modulo_cantiere_risolvi(uuid, text) from public, anon, authenticated;

-- Chi può leggere il modulo di una commessa: chi configura, chi vede le commesse, chi ci lavora col telefono
-- (anche un subappaltatore: vale sempre il modulo dell'azienda della commessa). Gli stessi controlli di prima.
create or replace function private.modulo_cantiere_leggibile(p_order_id uuid, p_company uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select auth.uid() is not null and p_company is not null and (
    coalesce(public.has_permission_for_company(auth.uid(), 'can_view_settings_orders', p_company), false)
    or coalesce(public.has_permission_for_company(auth.uid(), 'can_view_orders', p_company), false)
    or coalesce(public.campo_lavoro_su_commessa(p_order_id), false))
$$;
revoke all on function private.modulo_cantiere_leggibile(uuid, uuid) from public, anon, authenticated;

-- Lo schema del rapportino che vale su questa commessa. null = nessun modulo, si lavora come oggi.
create or replace function public.modulo_rapportino_per_ordine(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, private
as $$
declare v_company uuid;
begin
  select company_id into v_company from public.orders where id = p_order_id and deleted_at is null;
  if not private.modulo_cantiere_leggibile(p_order_id, v_company) then
    raise exception 'Non puoi leggere il modulo di questa commessa' using errcode = '42501';
  end if;
  return (select m.schema from public.moduli_cantiere m where m.id = private.modulo_cantiere_risolvi(p_order_id, 'rapportino'));
end $$;
revoke all on function public.modulo_rapportino_per_ordine(uuid) from public, anon;
grant execute on function public.modulo_rapportino_per_ordine(uuid) to authenticated;

-- Il modello di verbale che vale su questa commessa: {id, nome, schema}, oppure null se l'azienda non ha
-- deciso niente — e allora in cantiere si scelgono tutti i modelli pronti, come prima.
create or replace function public.modulo_verbale_per_ordine(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, private
as $$
declare v_company uuid;
begin
  select company_id into v_company from public.orders where id = p_order_id and deleted_at is null;
  if not private.modulo_cantiere_leggibile(p_order_id, v_company) then
    raise exception 'Non puoi leggere il modulo di questa commessa' using errcode = '42501';
  end if;
  return (select jsonb_build_object('id', m.id, 'nome', m.nome, 'schema', m.schema)
            from public.moduli_cantiere m where m.id = private.modulo_cantiere_risolvi(p_order_id, 'verbale'));
end $$;
revoke all on function public.modulo_verbale_per_ordine(uuid) from public, anon;
grant execute on function public.modulo_verbale_per_ordine(uuid) to authenticated;

-- 5. Chi configura: predefinito e assegnazioni.
create or replace function private.moduli_cantiere_assert_config(p_company_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or public.utente_bloccato() then
    raise exception using errcode = '42501', message = 'Sessione non autorizzata.';
  end if;
  perform public.assert_company_access(p_company_id);
  if public.utente_sola_lettura(p_company_id)
     or not coalesce(public.has_permission_for_company(auth.uid(), 'can_edit_settings_orders', p_company_id), false) then
    raise exception using errcode = '42501', message = 'Non puoi cambiare queste impostazioni.';
  end if;
end $$;
revoke all on function private.moduli_cantiere_assert_config(uuid) from public, anon, authenticated;

create or replace function public.moduli_cantiere_predefinito(p_company_id uuid, p_modulo_id uuid)
returns void language plpgsql security definer set search_path = public, private
as $$
declare v_tipo text;
begin
  perform private.moduli_cantiere_assert_config(p_company_id);
  select tipo into v_tipo from public.moduli_cantiere
   where id = p_modulo_id and company_id = p_company_id and deleted_at is null;
  if v_tipo is null then
    raise exception using errcode = '42501', message = 'Modello non trovato in questa azienda.';
  end if;
  update public.moduli_cantiere set predefinito = false, aggiornato_il = now(), aggiornato_da = auth.uid()
   where company_id = p_company_id and tipo = v_tipo and predefinito and id <> p_modulo_id;
  update public.moduli_cantiere set predefinito = true, attivo = true, aggiornato_il = now(), aggiornato_da = auth.uid()
   where id = p_modulo_id;
end $$;
revoke all on function public.moduli_cantiere_predefinito(uuid, uuid) from public, anon;
grant execute on function public.moduli_cantiere_predefinito(uuid, uuid) to authenticated;

create or replace function public.moduli_cantiere_assegna(p_company_id uuid, p_modulo_id uuid, p_criterio text, p_valore text)
returns uuid language plpgsql security definer set search_path = public, private
as $$
declare v_tipo text; v_valore text := btrim(coalesce(p_valore, '')); v_id uuid;
begin
  perform private.moduli_cantiere_assert_config(p_company_id);
  select tipo into v_tipo from public.moduli_cantiere
   where id = p_modulo_id and company_id = p_company_id and deleted_at is null;
  if v_tipo is null then
    raise exception using errcode = '42501', message = 'Modello non trovato in questa azienda.';
  end if;
  if p_criterio not in ('tipo_commessa', 'committente', 'lavorazione') then
    raise exception using errcode = '22023', message = 'Criterio di assegnazione non valido.';
  end if;
  if v_valore = '' or length(v_valore) > 120 then
    raise exception using errcode = '22023', message = 'Scegli a cosa assegnare il modello.';
  end if;
  if p_criterio = 'tipo_commessa' and v_valore not in ('cliente', 'appaltatore_lavoro') then
    raise exception using errcode = '22023', message = 'Tipo di commessa non valido.';
  end if;
  if p_criterio = 'committente' then
    if v_valore !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       -- Il committente di una commessa è un profilo dell'azienda (orders.customer_id → profiles.id).
       or not exists (select 1 from public.profiles p where p.id = v_valore::uuid and p.company_id = p_company_id) then
      raise exception using errcode = '22023', message = 'Committente non trovato in questa azienda.';
    end if;
  end if;
  insert into public.moduli_cantiere_assegnazioni (company_id, modulo_id, tipo, criterio, valore, creato_da)
  values (p_company_id, p_modulo_id, v_tipo, p_criterio, v_valore, auth.uid())
  on conflict (company_id, tipo, criterio, lower(btrim(valore)))
    do update set modulo_id = excluded.modulo_id, valore = excluded.valore, creato_il = now(), creato_da = auth.uid()
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.moduli_cantiere_assegna(uuid, uuid, text, text) from public, anon;
grant execute on function public.moduli_cantiere_assegna(uuid, uuid, text, text) to authenticated;

create or replace function public.moduli_cantiere_assegnazione_togli(p_company_id uuid, p_id uuid)
returns void language plpgsql security definer set search_path = public, private
as $$
begin
  perform private.moduli_cantiere_assert_config(p_company_id);
  delete from public.moduli_cantiere_assegnazioni where id = p_id and company_id = p_company_id;
end $$;
revoke all on function public.moduli_cantiere_assegnazione_togli(uuid, uuid) from public, anon;
grant execute on function public.moduli_cantiere_assegnazione_togli(uuid, uuid) to authenticated;

-- 6. Il salvataggio di un modulo: prende `p_predefinito` e non riusa più il modulo di rapportino che c'è
-- già — era quello a renderne impossibile un secondo. Il resto è identico a 20281113100000.
drop function if exists public.moduli_cantiere_salva(uuid, uuid, text, text, jsonb, boolean);
create or replace function public.moduli_cantiere_salva(p_company_id uuid, p_id uuid, p_tipo text, p_nome text, p_schema jsonb,
                                                        p_attivo boolean default true, p_predefinito boolean default null)
returns uuid language plpgsql security definer set search_path = public, private
as $$
declare
  v_id uuid := p_id;
  v_prima jsonb;
  v_uso jsonb;
  c jsonb;
  v_nuovo jsonb;
  v_predefinito boolean;
begin
  perform private.moduli_cantiere_assert_config(p_company_id);
  if p_tipo not in ('rapportino', 'verbale') then
    raise exception using errcode = '22023', message = 'Tipo di modulo non valido.';
  end if;
  if btrim(coalesce(p_nome, '')) = '' or length(p_nome) > 80 then
    raise exception using errcode = '22023', message = 'Dai un nome al modello (al massimo 80 caratteri).';
  end if;
  if jsonb_typeof(p_schema) is distinct from 'object' or jsonb_typeof(p_schema->'campi') is distinct from 'array' then
    raise exception using errcode = '22023', message = 'Modello non valido.';
  end if;

  if v_id is not null then
    select schema, predefinito into v_prima, v_predefinito from public.moduli_cantiere
     where id = v_id and company_id = p_company_id and tipo = p_tipo and deleted_at is null for update;
    if not found then
      raise exception using errcode = '42501', message = 'Modello non trovato in questa azienda.';
    end if;
    -- Un campo con dati non cambia tipo e non sparisce: si archivia.
    v_uso := public.moduli_cantiere_conta_uso(p_company_id, p_tipo);
    for c in select value from jsonb_array_elements(coalesce(v_prima->'campi', '[]'::jsonb)) loop
      if coalesce((v_uso->>(c->>'chiave'))::int, 0) > 0 then
        select value into v_nuovo from jsonb_array_elements(p_schema->'campi') where value->>'chiave' = c->>'chiave' limit 1;
        if not found then
          raise exception using errcode = '22023', message = format('«%s» è già in %s documenti: si può solo archiviare.', c->>'etichetta', v_uso->>(c->>'chiave'));
        elsif v_nuovo->>'tipo' is distinct from c->>'tipo' then
          raise exception using errcode = '22023', message = format('«%s»: il tipo non si cambia, %s documenti contengono già questo campo.', c->>'etichetta', v_uso->>(c->>'chiave'));
        elsif coalesce(v_nuovo->>'livello', 'rapportino') is distinct from coalesce(c->>'livello', 'rapportino') then
          raise exception using errcode = '22023', message = format('«%s»: non si sposta tra rapportino e fase, %s documenti contengono già questo campo.', c->>'etichetta', v_uso->>(c->>'chiave'));
        end if;
      end if;
    end loop;
    update public.moduli_cantiere
       set nome = btrim(p_nome), schema = p_schema, attivo = coalesce(p_attivo, true), aggiornato_il = now(), aggiornato_da = auth.uid()
     where id = v_id;
  else
    -- Il primo modulo di un tipo nasce predefinito: senza, l'azienda lo configurerebbe e non lo vedrebbe mai.
    v_predefinito := not exists (select 1 from public.moduli_cantiere
                                  where company_id = p_company_id and tipo = p_tipo and deleted_at is null);
    insert into public.moduli_cantiere (company_id, tipo, nome, schema, attivo, predefinito, aggiornato_da)
    values (p_company_id, p_tipo, btrim(p_nome), p_schema, coalesce(p_attivo, true), v_predefinito, auth.uid())
    returning id into v_id;
  end if;
  if coalesce(p_predefinito, false) and not coalesce(v_predefinito, false) then
    perform public.moduli_cantiere_predefinito(p_company_id, v_id);
  end if;
  return v_id;
end $$;
revoke all on function public.moduli_cantiere_salva(uuid, uuid, text, text, jsonb, boolean, boolean) from public, anon;
grant execute on function public.moduli_cantiere_salva(uuid, uuid, text, text, jsonb, boolean, boolean) to authenticated;
