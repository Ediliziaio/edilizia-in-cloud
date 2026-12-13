-- DDL incrementale sintetico, dopo programmazioneIncarichi.sql + migrazione 03.
-- Non si collega a database remoti. Riutilizzabile anche nel collaudo Postgres nativo.
alter table public.hr_profili add column if not exists ore_giornaliere numeric, add column if not exists giorni_lavorativi text[], add column if not exists data_assunzione date, add column if not exists data_cessazione date;
alter table public.programmazione_giornate add column if not exists stato text default 'pubblicata',add column if not exists modificata_dopo boolean default false, add column if not exists updated_at timestamptz default now();
alter table public.programmazione_interventi add column if not exists company_id uuid, add column if not exists inizio time, add column if not exists fine time;
create table if not exists public.programmazione_persone(intervento_id uuid,hr_profilo_id uuid,company_id uuid,posizione smallint not null default 0,primary key(intervento_id,hr_profilo_id));
alter table public.campo_rapportini add column if not exists stato text default 'inviato',add column if not exists role_type text default 'employee',add column if not exists annullato_at timestamptz,add column if not exists presenze jsonb default '[]',add column if not exists presenze_registrate jsonb default '[]',add column if not exists ore_lavorate numeric,add column if not exists ore_straordinario numeric,add column if not exists costo_registrato_at timestamptz,add column if not exists updated_at timestamptz default now();
create table if not exists public.hr_giornate(id uuid default gen_random_uuid(),company_id uuid,profilo_id uuid,data date,ore_lavorate numeric,ore_previste numeric);
create table if not exists public.hr_richieste(company_id uuid,profilo_id uuid,stato text,tipo text,ore_richieste numeric,data_inizio date,data_fine date);
create table if not exists public.hr_assenze_eventi(company_id uuid,hr_profilo_id uuid,data_inizio date,data_fine date);
create table if not exists public.tickets(id uuid primary key default gen_random_uuid(),company_id uuid,order_id uuid,assigned_to uuid,subject text,status text,merce_richiesta boolean,merce_arrivata_at timestamptz,merce_mancante text,merce_stato text,serve_entro date,created_at timestamptz default now());
create table if not exists public.prelievi_campo(id uuid default gen_random_uuid(),company_id uuid,order_id uuid,data date,stato text);
create function public.puo_vedere_persone(c uuid)returns boolean language sql stable as $$select c=public.get_effective_company_id()and coalesce(current_setting('test.hr',true),'true')='true'$$;
create function private.office_company_rights(c uuid)returns jsonb language sql stable as $$select jsonb_build_object('personal',coalesce(current_setting('test.cost',true),'true')='true')$$;
create function private.office_order_rights(o uuid)returns jsonb language sql stable as $$select private.office_company_rights(public.get_effective_company_id())$$;
create function public.manodopera_giorno_di_riposo(h uuid,d date)returns boolean language sql stable as $$select extract(isodow from d)in(6,7)$$;
create or replace function public.has_permission_for_company(u uuid,p text,c uuid)returns boolean language sql stable as $$
 select u is not null and c=public.get_effective_company_id()and(case
 when p='can_edit_orders'then coalesce(current_setting('test.edit',true),'true')='true'
 when p='can_view_orders'then coalesce(current_setting('test.orders',true),'true')='true'
 when p='can_view_tickets'then coalesce(current_setting('test.tickets',true),'true')='true'
 when p='can_view_warehouse'then coalesce(current_setting('test.warehouse',true),'true')='true'
 when p='can_view_operai'then coalesce(current_setting('test.operai',true),'true')='true'else true end)
$$;

create or replace function public.check_staff_visibility(u uuid,a uuid)returns boolean language sql stable as $$select coalesce(current_setting('test.ticket_own',true),'false')<>'true'or a=u$$;
