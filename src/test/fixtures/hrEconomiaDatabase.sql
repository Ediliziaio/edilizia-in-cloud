-- Schema sintetico dei soli oggetti usati dalla proposta, senza dati aziendali.
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create schema private;
grant usage on schema auth, private to authenticated, service_role;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('test.actor', true), '')::uuid
$$;
create function auth.role() returns text language sql stable as $$
  select current_setting('role')
$$;

create table public.profiles(id uuid primary key, company_id uuid, first_name text, last_name text);
create table private.test_access(
  company_id uuid, user_id uuid, permissions text[], solo_lettura boolean default false, admin boolean default false,
  primary key (company_id, user_id)
);
create function public.get_my_company_id() returns uuid language sql stable security definer as $$
  select p.company_id from public.profiles p where p.id = auth.uid()
$$;
create function public.user_can_access_company(uuid) returns boolean language sql stable security definer as $$
  select exists (select 1 from private.test_access where company_id = $1 and user_id = auth.uid())
$$;
create function public.has_permission_for_company(uuid, text, uuid) returns boolean language sql stable security definer as $$
  select exists (select 1 from private.test_access where company_id = $3 and user_id = $1 and ($2 = any(permissions) or admin))
$$;
create function public.utente_bloccato() returns boolean language sql stable as $$
  select coalesce(current_setting('test.blocked', true) = 'true', false)
$$;
create function public.utente_e_cliente_esterno() returns boolean language sql stable as $$
  select coalesce(current_setting('test.external', true) = 'true', false)
$$;
create function public.user_can_read_accountant_company(uuid) returns boolean language sql stable as $$ select false $$;
create function public.utente_sola_lettura(uuid) returns boolean language sql stable security definer as $$
  select exists (select 1 from private.test_access where company_id = $1 and user_id = auth.uid() and solo_lettura)
$$;
create function public.e_amministratore_di(uuid) returns boolean language sql stable security definer as $$
  select not public.utente_bloccato() and exists (
    select 1 from private.test_access where company_id = $1 and user_id = auth.uid() and admin
  )
$$;

create table public.employees(
  id uuid primary key default gen_random_uuid(), company_id uuid, first_name text, last_name text, email text, phone text,
  user_id uuid, is_active boolean, role_type text, area text, data_assunzione date, qualifica text,
  profilo_costo text, costo_orario numeric, gross_salary numeric, monthly_hours int, inps_rate numeric
);
create table public.hr_profili(
  id uuid primary key, company_id uuid, employee_id uuid references public.employees(id), user_id uuid,
  nome text, cognome text, email text, telefono text, attivo boolean, lavora_in_cantiere boolean,
  data_assunzione date, mansione text, rimborso_km_abilitato boolean
);
create table public.costi_orari_storico(company_id uuid, tipo text, risorsa_id uuid, valido_dal date, costo_orario numeric);
alter table public.costi_orari_storico enable row level security;
grant select on public.costi_orari_storico to authenticated;
create table public.costo_personale_parametri(company_id uuid, profilo text, inps numeric);
create table public.campo_rapportini(
  id uuid primary key default gen_random_uuid(), company_id uuid, order_id uuid, user_id uuid, approvato boolean,
  annullato_at timestamptz, data_lavoro date, presenze jsonb, presenze_registrate jsonb, fasi_lavorate jsonb,
  costo_manodopera numeric, costo_registrato_at timestamptz, ore_lavorate numeric, ore_straordinario numeric
);
create table public.hr_chiusure_mensili(company_id uuid, mese date, stato text);
create table public.order_employees(
  id uuid primary key default gen_random_uuid(), order_id uuid, employee_id uuid, phase_id uuid,
  hourly_rate numeric, hours_worked numeric, total_cost numeric
);
create function public.numero_italiano(text) returns numeric language sql immutable as $$
  select nullif(replace($1, ',', '.'), '')::numeric
$$;
create function public.profilo_costo_dipendente(text, text, text, text) returns text language sql immutable as $$
  select coalesce($1, 'operaio')
$$;
create function public.costo_personale_preset(text) returns table(inps numeric) language sql immutable as $$ select 29.6 $$;
create function public.manodopera_costo_orario(uuid) returns numeric language sql stable security definer as $$
  select costo_orario from public.employees where id = $1
$$;
create function public.costo_orario_calcolato(uuid) returns numeric language sql stable as $$
  select costo_orario from public.employees where id = $1
$$;
create function private.costo_orario_dipendente_al(uuid, date) returns numeric language sql stable as $$
  select costo_orario from public.costi_orari_storico where risorsa_id = $1 and valido_dal <= $2 order by valido_dal desc limit 1
$$;
create function public.hr_profilo_da_user(uuid, uuid) returns uuid language sql stable as $$
  select p.id from public.hr_profili p where p.user_id = $1 and p.company_id = $2
$$;
create function public.impostazioni_benefit(uuid) returns table(km_tariffa_eur numeric) language sql stable as $$ select 0.4 $$;
create table public.hr_timbrature(profilo_id uuid, data_evento date, order_id uuid);

create table public.orders(id uuid primary key, company_id uuid, deleted_at timestamptz, distanza_sede_km numeric);
create table private.test_assegnazioni(user_id uuid, order_id uuid);
create function public.campo_lavoro_su_commessa(uuid) returns boolean language sql stable security definer as $$
  select exists (select 1 from private.test_assegnazioni where user_id = auth.uid() and order_id = $1)
$$;
create table public.purchase_orders(id uuid primary key, company_id uuid, order_id uuid, status text);
create table public.order_external_teams(id uuid primary key, order_id uuid, total_cost numeric, vat_rate numeric);
create table public.company_costs(
  id uuid primary key default gen_random_uuid(), company_id uuid, name text, cost_type text, amount numeric,
  recurrence text, due_date date, is_paid boolean, paid_date date, category text, notes text,
  order_id uuid references public.orders(id), payment_method text, senza_fattura boolean, documento_data date, mese_competenza date,
  allocations jsonb, annullato_il timestamptz, purchase_order_id uuid, order_external_team_id uuid
);
create table public.contratti_subappalto(id uuid primary key, company_id uuid, order_id uuid);
create table public.sal_subappaltatori(
  id uuid primary key, company_id uuid, contratto_id uuid, stato text, importo_lordo numeric, acconto_recuperato numeric default 0
);
create table public.fatture_ricevute(
  id uuid primary key default gen_random_uuid(), company_id uuid, contratto_subappalto_id uuid, sal_subappaltatore_id uuid,
  company_cost_id uuid, stato text, subappalto_acconto boolean not null default false
);
create table public.bank_transactions(id uuid primary key, company_id uuid, status text, currency text, amount numeric, booking_date date);
create table public.expense_reports(
  id uuid primary key default gen_random_uuid(), employee_id uuid, employee_name text, company_id uuid, title text,
  description text, status text default 'draft', currency text, period_from date, period_to date, notes text,
  total_amount numeric default 0, approved_by uuid, approved_at timestamptz,
  created_at timestamptz default now(), updated_at timestamptz default now()
);
create table public.expense_report_items(
  id uuid primary key default gen_random_uuid(), company_id uuid, report_id uuid references public.expense_reports(id),
  description text, category text, amount numeric, currency text, expense_date date, receipt_name text, notes text
);
create function public.update_expense_report_total() returns trigger language plpgsql as $$
begin
  update public.expense_reports set total_amount = (
    select coalesce(sum(amount), 0) from public.expense_report_items where report_id = new.report_id
  ) where id = new.report_id;
  return null;
end
$$;
create trigger trg_expense_report_total after insert on public.expense_report_items
  for each row execute function public.update_expense_report_total();

create table public.campo_spese(
  id uuid primary key default gen_random_uuid(), company_id uuid not null, user_id uuid not null default auth.uid(),
  order_id uuid references public.orders(id), giorno date not null default current_date, tipo text not null default 'altro',
  importo numeric(10,2) not null check (importo > 0 and importo < 100000), descrizione text, foto_path text,
  pagata_con text not null default 'soldi_miei' check (pagata_con in ('soldi_miei', 'carta_aziendale')),
  stato text not null default 'inviata' check (stato in ('inviata', 'approvata', 'rifiutata', 'rimborsata')),
  nota_ufficio text, deciso_da uuid, deciso_il timestamptz, updated_at timestamptz default now()
);
alter table public.campo_spese enable row level security;
create policy campo_spese_select on public.campo_spese for select to authenticated
  using (user_id = auth.uid() or public.e_amministratore_di(company_id));
create policy campo_spese_insert on public.campo_spese for insert to authenticated
  with check (user_id = auth.uid() and company_id = public.get_my_company_id()
    and stato = 'inviata' and deciso_da is null and deciso_il is null and nota_ufficio is null);
create policy campo_spese_ufficio on public.campo_spese for update to authenticated
  using (public.e_amministratore_di(company_id)) with check (public.e_amministratore_di(company_id));
grant select, insert, update on public.campo_spese to authenticated;

-- Percorso contabile di Tesoreria già autorizzato nel prodotto.
grant select, update on public.expense_reports to authenticated;
alter table public.expense_reports enable row level security;
create policy expense_report_admin on public.expense_reports for all to authenticated
  using (public.e_amministratore_di(company_id)) with check (public.e_amministratore_di(company_id));
grant select on public.expense_report_items, public.bank_transactions to authenticated;
