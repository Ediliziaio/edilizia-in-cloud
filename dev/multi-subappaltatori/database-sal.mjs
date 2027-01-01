// PostgreSQL in memoria per il ciclo del SAL: misure → SAL → acconto → pagamento, con le funzioni delle migrazioni vere.
// Ridotte: le tabelle (solo le colonne usate) e la contabilizzazione della fattura, che qui è una riga già contabilizzata.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
export const id = n => `00000000-0000-4000-b000-${String(n).padStart(12, '0')}`;
export const [az, altra, ordine, ordine2, scheda, campo, utente, estraneo, lettore] = [1, 2, 10, 11, 30, 31, 90, 91, 92].map(id);
const radice = new URL('../../supabase/', import.meta.url);
const leggi = f => readFileSync(new URL(f, radice), 'utf8');
const funzione = (file, nome) => {
  const m = leggi('migrations/' + file).match(new RegExp(`create or replace function (public|private)\\.${nome}\\s*\\([\\s\\S]*?\\bas\\s+(\\$\\w*\\$)[\\s\\S]*?\\2;`, 'i'));
  if (!m) throw new Error(`${nome} non trovata in ${file}`);
  return m[0];
};
const SPESE = '20281028060000_pagamenti_spese_atomici.sql', MISURE = '20281028003000_subappalti_lavori_misure_sal.sql';
const COERENTI = '20281028010000_subappalto_sal_misure_coerenti.sql', CONTEST = '20281105240000_subappalto_sal_oneri_contestazione_firma.sql';
const ACCONTO = '20290415120000_subappalto_acconto.sql', AREA_D = '20290415210000_area_d_correzioni_revisione.sql';
export async function databaseSal() {
  const db = new PGlite();
  await db.exec(`
    create role authenticated; create role anon; create role service_role; create schema auth; create schema private;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
    create table companies(id uuid primary key); create table profiles(id uuid primary key);
    create function utente_bloccato() returns boolean language sql stable as $$select false$$;
    create function utente_sola_lettura(uuid) returns boolean language sql stable as $$select auth.uid()='${lettore}'$$;
    create function has_permission_for_company(u uuid,p text,c uuid) returns boolean language sql stable as $$select u in('${utente}','${lettore}') and c='${az}'$$;
    create function user_can_access_company(c uuid) returns boolean language sql stable as $$select c='${az}' and auth.uid()='${utente}'$$;
    create function user_can_write_accountant_company(uuid) returns boolean language sql stable as $$select false$$;
    create function fiscalita_verifica_scrittura(uuid) returns void language sql as $$select$$;
    create table orders(id uuid primary key,company_id uuid,deleted_at timestamptz);
    create table order_work_phases(id uuid primary key,company_id uuid,order_id uuid);
    create table subappaltatori_sicurezza(id uuid primary key,company_id uuid,campo_subappaltatore_id uuid,ragione_sociale text);
    create table contratti_subappalto(id uuid primary key,company_id uuid,order_id uuid references orders,subappaltatore_id uuid references subappaltatori_sicurezza,
      numero_contratto text,descrizione_lavori text,importo_contrattuale numeric(12,2) default 0,oneri_sicurezza numeric(12,2) default 0,ritenuta_garanzia_pct numeric(5,2) default 5,
      modalita_pagamento text,firmato_il timestamptz,stato text default 'attivo',acconto_importo numeric(14,2) not null default 0,acconto_recupero_pct numeric(5,2));
    create table sal_subappaltatori(id uuid primary key default gen_random_uuid(),company_id uuid,contratto_id uuid references contratti_subappalto,subappaltatore_id uuid,order_id uuid,
      numero_sal int not null,data_emissione date,importo_lordo numeric(12,2),ritenuta_pct numeric(5,2),acconto_recuperato numeric(14,2) not null default 0,oneri_quota numeric(12,2) not null default 0,
      ritenuta_importo numeric(12,2) generated always as (round(importo_lordo*ritenuta_pct/100,2)) stored,
      importo_netto numeric(12,2) generated always as (importo_lordo-round(importo_lordo*ritenuta_pct/100,2)-acconto_recuperato) stored,
      stato text default 'ricevuto',note text,attachment_url text,data_pagamento date,payment_method text,payment_reference text,pagato_registrato numeric(14,2),revisione int not null default 1,
      created_at timestamptz default now(),unique(contratto_id,numero_sal));
    create table ritenute_garanzia(id uuid primary key default gen_random_uuid(),company_id uuid,contratto_id uuid,sal_id uuid,importo numeric(12,2),stato text,percentuale_applicata numeric,direzione text,note text);
    create table company_costs(id uuid primary key,company_id uuid,name text,amount numeric,vat_rate numeric default 0,is_paid boolean default false,paid_date date,order_id uuid,supplier_id uuid);
    create table fatture_ricevute(id uuid primary key default gen_random_uuid(),company_id uuid,contratto_subappalto_id uuid,sal_subappaltatore_id uuid,company_cost_id uuid,numero_fattura text,
      tipo_documento text default 'TD01',stato text default 'ricevuta',imponibile_totale numeric,totale_documento numeric,subappalto_acconto boolean not null default false);
    create table bank_transactions(id uuid primary key,company_id uuid,transaction_type text,currency text,amount numeric,linked_invoice_id uuid,linked_installment_id uuid,linked_scadenza_id uuid,linked_cost_id uuid,reconciliation_status text,reconciled_at timestamptz);
    create table bank_reconciliations(transaction_id uuid,unmatched_at timestamptz);
    create table scadenze(id uuid primary key,company_id uuid,cost_id uuid,direction text,status text,amount numeric,due_date date,paid_amount numeric,paid_date date);
    create table prima_nota_entries(id uuid primary key default gen_random_uuid(),company_id uuid,direction text,category text,description text,amount numeric,entry_date date,payment_method text,reference_number text,
      cost_id uuid,order_id uuid,supplier_id uuid,is_auto boolean,auto_source text,created_by uuid,scadenza_id uuid,bank_transaction_id uuid,payment_request_id uuid,payment_payload jsonb,reversal_of uuid,sal_sub_id uuid);
    create table sal_sub_pagamenti(company_id uuid,sal_id uuid,prima_nota_id uuid,importo numeric(14,2) check(importo>0),request_id uuid,payload jsonb,created_at timestamptz default now(),unique(company_id,request_id),primary key(sal_id,prima_nota_id));
    create table subappalto_varianti_contratto(company_id uuid,contratto_id uuid,importo_prima numeric,importo_dopo numeric,oneri_prima numeric,oneri_dopo numeric,motivo text,created_by uuid);
    create table order_external_teams(order_id uuid,total_cost numeric,vat_rate numeric);
    insert into companies values('${az}'),('${altra}'); insert into profiles values('${utente}'),('${estraneo}'),('${lettore}');
    insert into orders values('${ordine}','${az}',null),('${ordine2}','${az}',null);
    insert into subappaltatori_sicurezza values('${scheda}','${az}','${campo}','Impresa Alfa (senza accesso all''app)');
  `);
  const misure = leggi('migrations/' + MISURE);
  await db.exec(misure.slice(misure.indexOf('create table if not exists public.subappalto_quadri_lavori'), misure.indexOf('alter table public.subappalto_quadri_lavori enable')));
  for (const [f, n] of [[MISURE, 'subappalto_lavori_autorizza'], [MISURE, 'subappalto_quadro_registra'], [MISURE, 'subappalto_misura_registra'], [COERENTI, 'subappalto_misura_verifica'],
    [MISURE, 'subappalto_misura_annulla'], [CONTEST, 'subappalto_sal_misure_coerenti'], [CONTEST, 'subappalto_sal_contestazione_misure'], [CONTEST, 'subappalto_sal_da_misure'],
    ['20281105320000_correzioni_revisione_subappalti.sql', 'subappalto_variante_registra'], [ACCONTO, 'sal_sub_registra_con_garanzia'], [ACCONTO, 'sal_sub_protetto'], ['20281028001000_sal_sub_garanzia_atomica.sql', 'sal_sub_ritenuta_segue_stato'],
    [AREA_D, 'sal_sub_acconto_contestato'], [AREA_D, 'subappalto_acconto_non_oltre'],
    [SPESE, 'spesa_pagamento_autorizza'], [SPESE, 'spesa_pagamento_totale'], [SPESE, 'spesa_pagamento_sincronizza'], [SPESE, 'registra_pagamento_costo'], [SPESE, 'registra_pagamento_sal_sub'],
    ['20281028060010_pagamenti_spese_collaudo_correzioni.sql', 'pagamenti_sal_candidati'], ['20290322132000_sal_subappalto_costo_maturato.sql', 'sal_sub_da_fatturare']]) await db.exec(funzione(f, n));
  // Le correzioni all'acconto fatte sul corpo vivo della funzione.
  const d = leggi('migrations/' + AREA_D);
  for (const blocco of d.match(/DO \$\$[\s\S]*?END \$\$;/g).filter(b => /sal_sub_registra_con_garanzia|sal_sub_protetto/.test(b))) await db.exec(blocco);
  await db.exec(`
    create trigger sal_sub_acconto_contestato before update of stato on sal_subappaltatori for each row execute function sal_sub_acconto_contestato();
    create trigger sal_sub_protetto before update or delete on sal_subappaltatori for each row execute function sal_sub_protetto();
    create trigger subappalto_sal_contestazione_misure before update of stato on sal_subappaltatori for each row execute function subappalto_sal_contestazione_misure();
    create trigger sal_sub_ritenuta after update of stato on sal_subappaltatori for each row execute function sal_sub_ritenuta_segue_stato();
    create constraint trigger subappalto_sal_misure_coerenti after insert or update on sal_subappaltatori deferrable initially deferred for each row execute function subappalto_sal_misure_coerenti();
    create constraint trigger subappalto_acconto_non_oltre after insert or update of acconto_recuperato,stato on sal_subappaltatori deferrable initially deferred for each row execute function subappalto_acconto_non_oltre();
    grant usage on schema auth,private to authenticated; grant execute on all functions in schema auth,private,public to authenticated;
    grant select,insert,update,delete on sal_subappaltatori,contratti_subappalto,ritenute_garanzia to authenticated; grant select on all tables in schema public to authenticated;
    set test.uid='${utente}';`);
  return db;
}
export const conOrigine = db => {
  const s = leggi('migrations-pending/20300214090000_affida_righe_e_origine_sal.sql');
  return db.exec('begin;' + s.slice(s.indexOf('-- ── SAL: da dove viene')));
};
export const conAcconto = db => db.exec(leggi('migrations-pending/20300214091000_acconto_non_paga_il_sal.sql'));
