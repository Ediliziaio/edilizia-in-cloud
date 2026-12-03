-- Dipendenze sintetiche dei corpi nativi letti dal catalogo di main.
-- I dispatcher e i corpi raw/RLS vengono caricati dai DDL, senza riscriverli.
alter table public.programmazione_giornate alter column id set default gen_random_uuid();
-- Default nativo20290613150000: una giornata nuova parte da versione0.
alter table public.programmazione_giornate alter column versione set default 0;
alter table public.programmazione_giornate add column if not exists completa boolean default true,add column if not exists updated_by uuid;
create unique index programmazione_fixture_company_day on public.programmazione_giornate(company_id,giorno);
alter table public.programmazione_interventi add column if not exists tipo text default'commessa',add column if not exists fase_id uuid,add column if not exists fonte_id uuid,add column if not exists codice text,add column if not exists lat double precision,add column if not exists lng double precision,add column if not exists servono smallint,add column if not exists note text,add column if not exists richiede text[]default'{}',add column if not exists fase_assistenza_id uuid,add column if not exists fase_manutenzione_id uuid;
alter table public.order_work_phases add column if not exists order_id uuid,add column if not exists name text;
alter table public.tickets add column if not exists impianto_id uuid;
alter table public.hr_giornate add column if not exists stato text;
create table public.assistenza_lavorazioni(id uuid primary key,company_id uuid,ticket_id uuid,nome text);
create table public.manutenzione_lavorazioni(id uuid primary key,company_id uuid,impianto_id uuid,nome text);
create table public.mezzi(id uuid primary key,company_id uuid,deleted_at timestamptz,nome text,targa text);
create table public.programmazione_mezzi(intervento_id uuid references public.programmazione_interventi(id)on delete cascade,mezzo_id uuid,company_id uuid);
create table public.programmazione_esterni(intervento_id uuid references public.programmazione_interventi(id)on delete cascade,external_team_id uuid,company_id uuid);
create table public.user_action_log(company_id uuid,user_id uuid,azione text,tabella text,record_id text,etichetta text,campi_modificati text[]);
create table public.quotes(id uuid primary key,company_id uuid);
create table public.appointments(id uuid primary key,company_id uuid);
alter table public.programmazione_interventi add constraint programmazione_fixture_giornata foreign key(giornata_id)references public.programmazione_giornate(id)on delete cascade;
