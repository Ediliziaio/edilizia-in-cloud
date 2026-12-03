-- SOLO TEST LOCALE: dipendenze condivise per PGlite e PostgreSQL nativo.
create table public.company_governance_settings(company_id uuid primary key references public.companies(id),created_at timestamptz default now(),updated_at timestamptz default now());
create table public.notifiche_preferenze(company_id uuid,utente_id uuid,canali text[]default'{in_app}',primary key(company_id,utente_id));
create table public.email_oauth_connections(id uuid primary key,company_id uuid,user_id uuid,email_address text,status text check(status in('active','expired','revoked','error')));
create table public.ai_whatsapp_numbers(id uuid primary key,company_id uuid,display_name text,numero text,deleted_at timestamptz,purpose text,stato text);
create table public.email_outbox(id uuid primary key default gen_random_uuid(),company_id uuid,user_id uuid,oauth_connection_id uuid,to_emails text[],subject text,body_text text,status text,origine text);
create table public.push_subscriptions(id uuid primary key default gen_random_uuid(),user_id uuid);
create table public.push_tokens(id uuid primary key default gen_random_uuid(),user_id uuid);
alter table public.profiles add column email text,add column if not exists phone text;
alter table public.notifications add column created_at timestamptz default now(),add column is_read boolean default false;
alter table public.programmazione_giornate add column stato text default'bozza',add column modificata_dopo boolean default false,add column if not exists versione integer default 1;
alter table public.programmazione_interventi add column company_id uuid,add column titolo text;
create table public.programmazione_persone(intervento_id uuid not null references public.programmazione_interventi(id)on delete cascade,hr_profilo_id uuid not null references public.hr_profili(id)on delete cascade,company_id uuid not null references public.companies(id)on delete cascade,posizione smallint not null default 0,primary key(intervento_id,hr_profilo_id));
create function public.utente_ha_dispositivi(u uuid)returns boolean language sql stable as $$select exists(select 1 from public.push_subscriptions s where s.user_id=u)or exists(select 1 from public.push_tokens t where t.user_id=u)$$;
create function public.utente_in_silenzio(u uuid)returns boolean language sql stable as $$select coalesce(current_setting('test.quiet',true),'false')='true'$$;
create or replace function public.e_amministratore_di(c uuid)returns boolean language sql stable as $$select c=public.get_effective_company_id()and auth.uid()='a0000000-0000-4000-a000-000000000002'::uuid$$;
alter table public.notifications enable row level security;
create policy notification_owner on public.notifications for select to authenticated using(user_id=auth.uid());
grant select,insert,update,delete on public.notifications to authenticated;
create policy notification_owner_write on public.notifications for all to authenticated using(user_id=auth.uid())with check(user_id=auth.uid());
grant select,insert,update on public.company_governance_settings to authenticated;

alter table public.campo_rapportini add column stato text default'bozza',add column annullato_at timestamptz,add column role_type text default'employee',add column presenze jsonb default'[]',add column presenze_registrate jsonb;

-- Contratto nativo del consenso amministratore del mittente personale.
create table public.multi_company_access(user_id uuid,company_id uuid,access_role text,status text,expires_at timestamptz);
insert into public.user_roles(user_id,role)values('a0000000-0000-4000-a000-000000000002','company_admin');
