/**
 * Database di prova per l'SQL dell'area agenzia: le tabelle del gestionale ridotte alle colonne
 * che le funzioni leggono, poi le migrazioni vere (170000, 190000, 190100) e, a richiesta, le
 * migrazioni successive. Niente dati veri: tutto nasce e muore in memoria.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

export const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const SCHEMA = `
  create schema auth; create schema private; create role authenticated; create role anon;
  grant usage on schema auth, public to authenticated, anon;
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid', true), '')::uuid$$;
  create table companies(id uuid primary key, name text, logo_url text, legal_city text, is_platform_admin_company boolean);
  create table profiles(id uuid primary key, company_id uuid references companies(id) on delete cascade, is_blocked boolean, first_name text, last_name text, email text, deleted_at timestamptz);
  create view auth.users as select id, email, created_at email_confirmed_at from (select id, email, now() created_at from public.profiles) p;
  create table user_roles(user_id uuid, role text);
  create function utente_bloccato() returns boolean language sql stable security definer as $$select coalesce((select is_blocked from public.profiles where id=auth.uid()),false)$$;
  create table staff_permissions(user_id uuid, company_id uuid, only_assigned boolean);
  create table multi_company_access(user_id uuid, company_id uuid, access_role text, status text, expires_at timestamptz, updated_at timestamptz);
  create function e_amministratore_di(p uuid) returns boolean language sql stable security definer as
   $$select exists(select 1 from public.multi_company_access m where m.user_id=auth.uid() and m.company_id=p and m.access_role='company_admin' and m.status='active')$$;
  create table permessi_test(user_id uuid, company_id uuid, permesso text);
  create function has_permission_for_company(_user_id uuid,_permission text,_company_id uuid) returns boolean language sql stable as
   $$select exists(select 1 from public.permessi_test p where p.user_id=_user_id and p.permesso=_permission and p.company_id=_company_id)$$;
  create function private.commercial_rpc_restricted(uuid,uuid[]) returns boolean language sql stable as $$select false$$;
  create table valori_protetti(opportunity_id uuid, value numeric, visibile boolean);
  -- Come quella vera: il valore in chiaro passa, quello protetto solo a chi ha il diritto.
  create function private.commercial_reporting_value(uuid,uuid,numeric) returns numeric language sql stable as
   $$select coalesce($3, (select v.value from public.valori_protetti v where v.opportunity_id=$2 and v.visibile))$$;
  create table diritti_test(user_id uuid, company_id uuid, importi boolean);
  create function private.office_diritti_commessa_visibile(uuid) returns jsonb language sql stable as
   $$select jsonb_build_object('amounts', coalesce((select d.importi from public.diritti_test d where d.user_id=auth.uid() and d.company_id=$1), true))$$;
  create function mkt_obiettivo_awareness(p text) returns boolean language sql immutable as $$select coalesce(p,'')='OUTCOME_AWARENESS'$$;
  create table marketing_contacts(id uuid primary key, company_id uuid, created_at timestamptz, deleted_at timestamptz, first_name text, last_name text, company_name text, email text, phone text, city text,
    source text, source_channel text, meta_lead_id text, fbclid text, gclid text, meta_campaign_id text, google_campaign_id text, attr_campaign text, assigned_to uuid);
  create table marketing_opportunities(id uuid primary key, company_id uuid, contact_id uuid, created_at timestamptz, updated_at timestamptz, won_at timestamptz, deleted_at timestamptz, status text, value numeric,
    next_action_date date, stage_id uuid, assigned_to uuid, pipeline_id uuid, probability int, lost_at timestamptz, last_activity_at timestamptz, stage_changed_at timestamptz, lost_reason_category text, loss_reason text, lost_reason text);
  create table marketing_opportunity_stage_history(opportunity_id uuid, company_id uuid, stage_id uuid, entered_at timestamptz);
  create table marketing_contact_activities(contact_id uuid, company_id uuid, activity_type text, created_at timestamptz, created_by uuid);
  create table marketing_pipelines(id uuid, name text, position int);
  create table marketing_pipeline_stages(id uuid, name text, pipeline_id uuid, position int, win_probability int, stalled_threshold_days int);
  create table meta_assets(company_id uuid, asset_id text, asset_name text, asset_type text, selected boolean, metadata jsonb);
  create table meta_lead_forms(company_id uuid, status text);
  create table integrations(company_id uuid, provider text, status text, updated_at timestamptz, health text, last_healthy_at timestamptz);
  create table google_ads_connections(company_id uuid, status text, customer_descriptive_name text, google_account_email text, last_sync_at timestamptz, last_error text, updated_at timestamptz);
  create table appointments(id uuid default gen_random_uuid(), company_id uuid, opportunity_id uuid, contact_id uuid, appointment_date date, status text, is_blocked_slot boolean,
    calendar_id uuid, assigned_to uuid, created_at timestamptz default now(), is_completed boolean);
  create table quotes(id uuid default gen_random_uuid(), company_id uuid, contact_id uuid, opportunity_id uuid, status text, sent_at timestamptz, created_at timestamptz default now(), deleted_at timestamptz);
  create table orders(id uuid default gen_random_uuid(), company_id uuid, opportunity_id uuid, quote_id uuid, status text, total_amount numeric, created_at timestamptz default now(), deleted_at timestamptz);
  create table mkt_spesa_giornaliera(company_id uuid, canale text, giorno date, spesa numeric);
  create table mkt_spesa_inserzione(company_id uuid, campagna_id text, campagna_nome text, gruppo_id text, inserzione_id text, giorno date, spesa numeric, canale text default 'meta', obiettivo text, lead_dichiarati int, account_esterno_id text, sincronizzato_il timestamptz);
  create table google_ads_campaigns(id uuid, company_id uuid, google_campaign_id text, name text);
  create table google_ads_insights_cache(company_id uuid, campaign_id uuid, ad_group_id uuid, ad_id uuid, date_start date, cost_micros int8);
  create table campaign_costs(company_id uuid, date date, spend_amount numeric);
  -- Stessa forma di quella vera: la proposta aggiunge righe prima della chiusura dei VALUES.
  create function admin_backup_esclusioni() returns table(tabella text, motivo text) language sql stable set search_path to 'public' as $function$
  SELECT v.tabella, v.motivo FROM (VALUES
    ('accountant_audit_log',              'registro di controllo')
  ) AS v(tabella, motivo)
$function$;
`;

const funzione = (file: string, nome: string, fine: string) => {
  const s = readFileSync(`supabase/migrations/${file}`, "utf8"), da = s.indexOf(`create or replace function public.${nome}(`);
  return s.slice(da, s.indexOf(fine, da) + fine.length);
};

export async function creaDb(proposte: string[] = []) {
  const db = new PGlite();
  await db.exec(SCHEMA);
  await db.exec(funzione("20280915410001_vendite_una_definizione.sql", "vendite_appuntamenti", "\n$$;"));
  await db.exec(funzione("20290323123000_sales_os_stati_e_probabilita.sql", "vendite_opportunita", "\n$function$;"));
  const comune = readFileSync("supabase/migrations/20291216170000_quadro_studio_e_agenzia.sql", "utf8");
  await db.exec(comune.slice(comune.indexOf("-- ─── Agenzia:")).split("\n").filter((r) => !/^(REVOKE|GRANT).*studio_/.test(r)).join("\n"));
  // SET LOCAL fuori da una transazione dà solo un avviso: le migrazioni si leggono così come sono.
  for (const f of ["supabase/migrations/20291217190000_agenzia_lavoro_quotidiano.sql", "supabase/migrations/20291217190100_agenzia_percorso.sql", ...proposte.map((p) => `supabase/migrations/${p}`)])
    await db.exec(`begin;\n${readFileSync(f, "utf8")}\ncommit;`);
  return db;
}

export async function come<T = Record<string, unknown>>(db: PGlite, utente: string, sql: string, valori: unknown[] = []) {
  await db.exec(`reset role; select set_config('test.uid','${utente}',false); set role authenticated`);
  try { return (await db.query<T>(sql, valori)).rows; } finally { await db.exec("reset role"); }
}
