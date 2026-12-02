import { readFileSync } from "node:fs";

export const HR_INTEGRATED_MIGRATION = "supabase/migrations/20290730100000_hr_registro_mensile_economia.sql";

const read = (file: string) => readFileSync(file, "utf8");
const migration = (file: string) => read(`supabase/migrations/${file}.sql`);
function between(text: string, start: string, end?: string) {
  const beginning = text.indexOf(start);
  const stop = end ? text.indexOf(end, beginning + start.length) : text.length;
  if (beginning < 0 || stop < 0) throw new Error(`Fixture HR: definizione assente ${start}`);
  return text.slice(beginning, stop);
}

/** Estende la fixture contabile e carica le dipendenze operative dalle migrazioni originarie. */
export function hrIntegratoDatabaseFixture() {
  const authRules = migration("20290314000002_protezione_economia_collaboratori_ufficio");
  const histories = migration("20290115170000_rapportino_correggi_e_storico");
  const hours = migration("20281004140000_ore_persona_si_contano_una_volta");
  const costHistory = migration("20290415100000_costo_orario_alla_data_del_lavoro");
  const vat = migration("20290630400000_rendiconto_iva_compresa_o_aggiunta");
  return [
    read("src/test/fixtures/hrEconomiaDatabase.sql"),
    `
      -- La fixture economica in isolamento contiene uno stub. Il collaudo
      -- integrato carica tabella, policy e RPC di chiusura del prodotto.
      drop table public.hr_chiusure_mensili;
      create type public.app_role as enum('super_admin');
      create function public.has_role(uuid, public.app_role) returns boolean language sql stable as $$ select false $$;
      create table public.companies(id uuid primary key);
      alter table public.orders add column assigned_to uuid, add column order_code text, add column appalto_contratto_id uuid;
      alter table public.hr_profili add column data_cessazione date, add column giorni_lavorativi text[], add column ore_giornaliere numeric;
      alter table public.campo_rapportini
        add column stato text, add column source text, add column role_type text, add column descrizione_lavori text,
        add column note text, add column approvato_da uuid, add column approvato_at timestamptz,
        add column motivo_rifiuto text, add column annullato_da uuid, add column updated_at timestamptz not null default now(),
        add column firma_cliente_url text, add column firma_operaio_url text, add column pdf_url text,
        add column foto_urls text[], add column campi_extra jsonb default '[]';
      alter table public.hr_timbrature
        add column id uuid primary key default gen_random_uuid(), add column company_id uuid, add column ora_evento time, add column tipo text;
      create table public.hr_festivita(company_id uuid,data date,ricorrente boolean);
      create table public.hr_giornate(
        id uuid primary key default gen_random_uuid(), company_id uuid, profilo_id uuid, data date,
        stato text, anomalia boolean, anomalia_motivo text, prima_entrata time, ultima_uscita time,
        ore_lavorate numeric, ore_straordinario numeric, ore_previste numeric, source text, bloccata boolean,
        updated_at timestamptz not null default now(), unique(profilo_id,data)
      );
      create table public.hr_richieste(
        id uuid primary key default gen_random_uuid(), company_id uuid, profilo_id uuid, data_inizio date,
        data_fine date, stato text, tipo text, ore_richieste numeric, user_id uuid, consumo_calendario date[]
      );
      create table public.campo_timbrature_correzioni(company_id uuid,user_id uuid,ora_richiesta timestamptz,tipo text,stato text);
      create table private.test_rettifiche(before_record jsonb,after_record jsonb,metadata jsonb);
      create function public.log_activity(uuid,text,text,uuid,text,text,text,text,jsonb,jsonb,jsonb,text,jsonb,text,text)
        returns void language sql as $$ insert into private.test_rettifiche values($10,$11,$13) $$;

      create function public.get_effective_company_id() returns uuid language sql stable as $$
        select coalesce(nullif(current_setting('test.company',true),'')::uuid, public.get_my_company_id())
      $$;
      create function public.assert_company_access(c uuid) returns void language plpgsql as $$
      begin
        if not public.user_can_access_company(c) then raise exception 'Azienda non accessibile' using errcode = '42501'; end if;
      end $$;
      create function public.check_staff_visibility(uuid, uuid) returns boolean language sql stable as $$ select true $$;
      create function public.campo_e_ufficio(c uuid) returns boolean language sql stable as $$ select public.user_can_access_company(c) $$;
      create function private.office_visible_order(p_id uuid) returns boolean language sql stable security definer as $$
        select exists (select 1 from public.orders o where o.id=p_id and public.user_can_access_company(o.company_id))
      $$;
      create function public.puo_vedere_commessa(p_id uuid) returns boolean language sql stable as $$
        select private.office_visible_order(p_id)
      $$;
      create function public.campo_ore_timbrate_cantiere(uuid,uuid,date) returns jsonb language sql stable as $$ select '{}'::jsonb $$;
      create function public.costo_orario_dipendente(e uuid) returns numeric language sql stable as $$ select public.costo_orario_calcolato(e) $$;
      create table public.external_teams(id uuid primary key, company_id uuid, name text, kind text, is_active boolean);
      create table public.squadre_componenti(company_id uuid,hr_profilo_id uuid,squadra_id uuid);
      create table public.rendiconti_giornalieri(id uuid primary key,company_id uuid,order_id uuid,data date,stato text,rapportino_id uuid);
      create table public.rendiconto_giornaliero_rapportini(rendiconto_giornaliero_id uuid,rapportino_id uuid);
      create table public.appalto_sal(id uuid primary key,company_id uuid,order_id uuid,stato text);
      create table public.appalto_contratti(id uuid primary key,regime_iva text);
      create table public.appalto_rendiconto_righe(
        id uuid primary key default gen_random_uuid(), company_id uuid, order_id uuid, data date, unita_misura text,
        stato text,rendiconto_giornaliero_id uuid,sal_id uuid,subappaltatore_id uuid,categoria text,employee_id uuid,
        prezzo_unitario numeric,prezzo_a_mano boolean,quantita numeric,importo numeric,
        rapportino_id uuid,da_rapportino_id uuid,voce_libera_id uuid
      );
      create table public.giornale_lavori(company_id uuid,order_id uuid,stato text,source_rapportini_ids uuid[]);
      create table public.rapportino_voci_libere(id uuid,rapportino_id uuid);
      create table public.rapportino_modifiche(company_id uuid,order_id uuid,rapportino_id uuid,
        fatta_da uuid,fatta_da_nome text,motivo text,prima jsonb,dopo jsonb);
      alter table public.costi_orari_storico add column origine text default 'fixture',
        add column registrato_da uuid, add column registrato_il timestamptz default now(),
        add unique(tipo,risorsa_id,valido_dal);
      create function private.costo_orario_da_scheda(e public.employees) returns numeric language sql stable as $$ select e.costo_orario $$;
      drop function private.costo_orario_dipendente_al(uuid,date);
      grant usage on schema auth,public to anon,authenticated;
    `,
    between(authRules, "create or replace function private.office_company_rights", "-- Generic write checks"),
    between(vat, "create table if not exists public.commessa_rendiconto_iva", "-- La scelta la fa chi può scrivere"),
    between(migration("20290708100000_permesso_modifica_persone"), "create or replace function public.puo_vedere_persone"),
    between(migration("20280929210000_rimborso_km"), "create or replace function public.campo_km_suggeriti"),
    migration("20280929220000_campo_km_mio_giorno"),
    migration("20290504100700_revisione_note_spese"),
    migration("20290529110300_campo_spese_costi_e_note_spese"),
    between(migration("20290415110000_costo_orario_decorrenza"), "CREATE OR REPLACE FUNCTION private.costo_orario_registra",
      "CREATE OR REPLACE FUNCTION public.personale_salva_costo"),
    between(costHistory, "CREATE OR REPLACE FUNCTION private.employees_costo_storico_trg", "-- I parametri dell'azienda"),
    between(costHistory, "CREATE OR REPLACE FUNCTION private.costo_orario_dipendente_al", "CREATE OR REPLACE FUNCTION private.mezzo_costo_orario_al"),
    between(migration("20290116250000_rapportini_costi_recuperati_e_giornale_firmato"),
      "create or replace function public.rapportino_costo_recupera", "\ndo $$"),
    between(hours, "create or replace function public.campo_fmt_ore", "-- Il trigger di costo:"),
    // Stesso trigger manodopera delle prove sul registro, con lookup alla data.
    migration("20281004150000_rapportino_conflitto_ore_anticipato")
      .replace("public.costo_orario_dipendente(v_emp.id)", "private.costo_orario_dipendente_al(v_emp.id,new.data_lavoro)"),
    "create trigger registra before update on public.campo_rapportini for each row execute function public.fn_rapportino_costo_manodopera();",
    migration("20261016110545_registro_giornaliero_ore_ufficio"),
    migration("20261016124221_registro_ore_identita_azienda"),
    between(histories, "create or replace function public.rapportino_storico_trg", "create or replace function public.rapportino_correggi"),
    between(migration("20290112102000_annullare_rapportini"),
      "create or replace function public.campo_rapportino_annulla", "create or replace function public.ordine_conteggi_viste"),
    migration("20261026202733_hr_chiusura_mese_autorizzata"),
  ].join("\n");
}
