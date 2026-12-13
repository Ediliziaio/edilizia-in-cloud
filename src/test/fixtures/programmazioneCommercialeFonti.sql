-- SOLO QA: contratti minimi dei moduli nativi; nessun dato o servizio remoto.
-- Le decisioni, i grants e la risalita degli antenati NON sono stub: il test
-- carica le funzioni reali dalle migrazioni commerciali in main.
alter table public.companies add column if not exists subscription_plan_id uuid;
create table public.staff_permissions(user_id uuid,company_id uuid,permessi_dettagliati boolean default true,sola_lettura boolean default false,pipeline_visibili uuid[]default'{}',only_assigned boolean default false);
create table public.teams(id uuid primary key,company_id uuid,leader_id uuid);
create table public.team_members(team_id uuid,user_id uuid,company_id uuid);
create table public.marketing_pipelines(id uuid primary key,company_id uuid,name text);
create table public.marketing_calendars(id uuid primary key,company_id uuid,booking_settings jsonb);
create table public.marketing_opportunities(id uuid primary key,company_id uuid,pipeline_id uuid,assigned_to uuid,call_center_id uuid,follower_id uuid,deleted_at timestamptz);
create table public.marketing_contacts(id uuid primary key,company_id uuid);
create table public.company_feature_overrides(company_id uuid,feature_key text,is_enabled boolean,expires_at timestamptz);
create table public.plan_feature_defaults(plan_id uuid,feature_key text,is_enabled boolean);
create table public.platform_feature_flags(key text,plans_included text[],default_value boolean);
create table public.subscription_plans(id uuid primary key,slug text);
alter table public.orders add column if not exists commercial_pipeline_id uuid;
alter table public.tickets add column if not exists commercial_pipeline_id uuid;
alter table public.prelievi_campo add column if not exists commercial_pipeline_id uuid;
alter table public.campo_rapportini add column if not exists commercial_pipeline_id uuid;
