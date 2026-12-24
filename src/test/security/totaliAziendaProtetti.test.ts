/**
 * I totali dell'azienda arrivano solo a chi ha il permesso di vederli (24/12/2026).
 *
 * La migrazione vera, applicata alle funzioni com'erano in produzione, su un database in memoria. Si chiama ogni funzione
 * dalla sua porta pubblica, con e senza le regole commerciali (che cambiano la copia usata), persona per persona.
 *
 * La prova principale: si cambia il venduto dell'azienda e si richiama tutto. A chi non ha «Venduto e importi» la risposta
 * deve restare identica, carattere per carattere: se un numero, un totale o una frase cambiano, da lì il venduto si legge.
 * A chi il permesso ce l'ha deve cambiare: così si sa che la domanda toccava davvero quei numeri.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { senzaImporti } from "../../../supabase/functions/ai-customer-ltv/importi";

// Postgres dentro il test: su una macchina carica i 5 secondi predefiniti non bastano.
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const NOME = "totali_azienda_protetti";
const elenca = (...cartelle: string[]) => cartelle.flatMap(cartella => readdirSync(cartella).map(file => `${cartella}/${file}`));
/** Si cerca per nome: col sì del titolare cambia cartella, e forse numero, e la prova deve valere lo stesso. */
const trova = (...cartelle: string[]) => {
  const trovati = elenca(...cartelle).filter(file => file.endsWith(`_${NOME}.sql`));
  if (trovati.length !== 1) throw new Error(`${NOME}: ${trovati.length} file invece di uno`);
  return trovati[0];
};
const FILE = trova("supabase/migrations-pending", "supabase/migrations");
const MIGRAZIONE = readFileSync(FILE, "utf8"), RITORNO = readFileSync(trova("supabase/rollback"), "utf8");

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [AZIENDA, CASA, BAGNO, TETTO, CLIENTE, VENDITORE, ESTRANEO] = [1, 11, 12, 13, 31, 41, 99].map(id);

const PAGINE = ["can_view_orders", "can_view_dashboard", "can_view_customers", "can_view_cruscotto", "can_view_controllo_gestione", "can_view_scadenzario"];
const [IMPORTI, COSTI, MARGINI] = ["can_view_order_amounts", "can_view_costs", "can_view_margins"];
interface Persona { id: string; permessi: string[]; importi?: boolean; costi?: boolean; margini?: boolean; esterna?: boolean; titolare?: boolean }
const persone = {
  Operativo: { id: id(21), permessi: PAGINE },
  "solo Costi": { id: id(22), permessi: [...PAGINE, COSTI], costi: true },
  Commerciale: { id: id(23), permessi: [...PAGINE, IMPORTI], importi: true },
  Pieno: { id: id(24), permessi: [...PAGINE, IMPORTI, COSTI, MARGINI], importi: true, costi: true, margini: true },
  titolare: { id: id(25), permessi: [] as string[], importi: true, costi: true, margini: true, titolare: true },
  "cliente del portale": { id: CLIENTE, permessi: [] as string[], esterna: true },
} satisfies Record<string, Persona>;
type Nome = keyof typeof persone;
const nomi = Object.keys(persone) as Nome[];
const persona = (nome: Nome): Persona => persone[nome];
const vedeTutto = nomi.filter(nome => persona(nome).margini), interni = nomi.filter(nome => !persona(nome).esterna);
const senzaVenduto = nomi.filter(nome => !persona(nome).importi);

/** Quello che nel database vero decidono altre tabelle: qui bastano i permessi scritti sopra. */
const BASE = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema private;
  grant usage on schema auth, private to authenticated, service_role;
  create type public.app_role as enum ('super_admin', 'company_admin', 'company_staff', 'customer');
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.chi', true), '')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select nullif(current_setting('t.ruolo', true), '') $$;
  create table private.persone (id uuid primary key, permessi text[], esterna boolean, titolare boolean);
  create table private.commercial_rpc_versions (signature text, original_definition text, implementation text);
  create table private.commessa_importi_lettori_verificati (funzione text primary key, motivo text, verificato_il date, body_md5 text);
  set check_function_bodies = off;`;

const definer = (firma: string, risultato: string, corpo: string) =>
  `create function ${firma} returns ${risultato} language sql stable security definer set search_path to 'public' as $corpo$ ${corpo} $corpo$;`;
const niente = (firma: string) => `create function ${firma} returns void language sql as $corpo$ select null::void $corpo$;`;
const mia = (chi = "auth.uid()") => `exists (select 1 from private.persone where id = ${chi} and not esterna)`;
/** Le rate, con le stesse colonne delle funzioni vere: incassate quelle pagate, da incassare le altre. */
const RATE: [string, string, string][] = [
  ["rate_incassi", "table(order_id uuid, installment_id uuid, data date, importo numeric)",
    "select i.order_id, i.id, i.paid_date, i.amount from public.order_installments i where i.is_paid"],
  ["rate_da_incassare", "table(order_id uuid, installment_id uuid, expected_date date, residuo numeric, finanziamento boolean)",
    "select i.order_id, i.id, i.expected_date, i.amount, false from public.order_installments i where not i.is_paid"],
  ["rate_da_incassare_dettaglio", `table(order_id uuid, installment_id uuid, order_code text, cliente text, client_email text, tipo text, label text,
      importo numeric, residuo numeric, expected_date date, finanziamento boolean)`,
    `select i.order_id, i.id, o.order_code, o.client_name, null::text, i.type, i.label, i.amount, i.amount, i.expected_date, false
       from public.order_installments i join public.orders o on o.id = i.order_id where not i.is_paid`],
  ["rate_importi", `table(installment_id uuid, order_id uuid, type text, importo numeric, is_paid boolean, paid_date date, expected_date date,
      documento_fiscale_id uuid, invoice_id uuid)`,
    "select i.id, i.order_id, i.type, i.amount, i.is_paid, i.paid_date, i.expected_date, i.documento_fiscale_id, i.invoice_id from public.order_installments i"],
];
const SERVIZIO = [
  ...RATE.flatMap(([nome, colonne, corpo]) => ["public", "private"].map(schema => definer(`${schema}.${nome}(p uuid)`, colonne, corpo))),
  definer("public.has_role(_user_id uuid, _role public.app_role)", "boolean", "select exists (select 1 from private.persone where id = _user_id and titolare and _role = 'company_admin')"),
  definer("public.has_permission_for_company(_user_id uuid, _permission text, _company_id uuid)", "boolean",
    `select exists (select 1 from private.persone where id = _user_id and _company_id = '${AZIENDA}' and (titolare or _permission = any (permessi)))`),
  definer("public.aziende_con_uno_dei_permessi(_permessi text[])", "uuid[]",
    `select array_agg('${AZIENDA}'::uuid) from private.persone where id = auth.uid() and (titolare or permessi && _permessi)`),
  definer("public.utente_e_cliente_esterno()", "boolean", "select coalesce((select esterna from private.persone where id = auth.uid()), false)"),
  definer("public.utente_bloccato()", "boolean", "select false"),
  definer("public.ai_is_service_role()", "boolean", "select coalesce(auth.role(), '') = 'service_role'"),
  definer("public.get_my_company_id()", "uuid", `select '${AZIENDA}'::uuid`),
  definer("public.user_can_access_company(p uuid)", "boolean", `select p = '${AZIENDA}' and (public.ai_is_service_role() or exists (select 1 from private.persone where id = auth.uid()))`),
  definer("public.user_can_read_accountant_company(p uuid)", "boolean", "select false"),
  definer("public.puo_vedere_costi(p_user uuid, p uuid)", "boolean", `select public.has_permission_for_company(p_user, '${COSTI}', p)`),
  definer("public.puo_vedere_costi(p uuid)", "boolean", "select public.puo_vedere_costi(auth.uid(), p)"),
  definer("public.puo_vedere_metrica(p uuid, p_categoria text)", "boolean", `select ${mia()}`),
  definer("public.puo_vedere_scadenze(p uuid)", "boolean", `select ${mia()}`),
  definer("public.commessa_aperta(p uuid, p_stato_id uuid, p_stato text, p_evasione text)", "boolean", "select true"),
  definer("public.solo_assegnati_attivo()", "boolean", "select false"),
  definer("public.pipeline_nascoste()", "uuid[]", "select '{}'::uuid[]"),
  definer("public.documento_stornato(p uuid)", "numeric", "select 0::numeric"),
  definer("public.incassi_fatture_senza_rata(p uuid, p_da date)", "numeric", "select 0::numeric"),
  definer("public.fornitore_quote_per_scadenze(p uuid)", "table(costo_id uuid, rata_id uuid, importo numeric, rettifica_totale numeric)", "select null::uuid, null::uuid, null::numeric, null::numeric where false"),
  definer("public.previsionale_compensazioni_anticipi(p uuid, p_al date)", "table(id uuid, cost_id uuid, entry_date date, amount numeric, direction text)", "select null::uuid, null::uuid, null::date, null::numeric, null::text where false"),
  definer(`public.marketing_vendite_periodo(p uuid, p_da timestamptz, p_a timestamptz, p_utenti uuid[] default null, p_fonti text[] default null, p_pipeline uuid default null,
    p_nascoste uuid[] default '{}')`, "table(tipo text, venditore uuid, contact_id uuid, fonte text, quando timestamptz, valore numeric)",
    "select null::text, null::uuid, null::uuid, null::text, null::timestamptz, null::numeric where false"),
  definer("private.scadenze_saldi_autorizzati(p uuid, p_ids uuid[])", `table(id uuid, amount numeric, paid_amount numeric, status text, paid_date date, piano_nc_da_verificare boolean,
    credit_note_applied boolean, fattura_netto_canonico numeric, fattura_incassato_canonico numeric)`,
    "select s.id, s.amount, s.paid_amount, s.status, s.paid_date, false, false, null::numeric, null::numeric from public.scadenze s where s.id = any (p_ids)"),
  definer("private.cg_variazione_lavori_in_corso(p uuid, p_anno integer)", "numeric", "select 0::numeric"),
  definer("public.cg_variazione_lavori_in_corso(p uuid, p_anno integer)", "numeric", "select 0::numeric"),
  definer("private.commercial_reporting_value(p uuid, p_opportunita uuid, p_valore numeric)", "numeric", "select p_valore"),
  definer("private.office_visible_order(p uuid)", "boolean", "select true"),
  definer("private.office_company_rights(p uuid)", "jsonb", `select case when auth.role() = 'service_role' then '{"amounts":true,"payments":true,"costs":true,"margins":true,"personal":true}'::jsonb
    else (select jsonb_build_object('amounts', titolare or '${IMPORTI}' = any (permessi), 'payments', titolare or '${IMPORTI}' = any (permessi),
      'costs', titolare or '${COSTI}' = any (permessi), 'margins', titolare or '${MARGINI}' = any (permessi)) from private.persone where id = auth.uid() and p = '${AZIENDA}') end`),
  definer("private.office_diritti_commessa_visibile(p uuid)", "jsonb", "select private.office_company_rights(p)"),
  definer("private.office_order_rights(p uuid)", "jsonb", "select private.office_company_rights(o.company_id) from public.orders o where o.id = p"),
  // Con le regole commerciali la porta pubblica usa la copia coi permessi di chi chiama, senza regole quella ufficiale.
  definer("private.commercial_rpc_restricted(p uuid default null, p_id uuid[] default '{}')", "boolean", "select current_setting('t.regole', true) = 'si'"),
  "create function public.assert_company_access(p uuid) returns void language plpgsql as $$ begin if not public.user_can_access_company(p) then raise exception 'Accesso non autorizzato' using errcode = '42501'; end if; end $$;",
  "create function public._solo_ufficio() returns void language plpgsql as $$ begin if public.utente_e_cliente_esterno() then raise exception 'Solo ufficio' using errcode = '42501'; end if; end $$;",
  ...["public._cg_assert_enabled(p uuid)", "public._cg_assert_lettura(p uuid)", "private._cg_assert_lettura(p uuid)", "private.commercial_assert_legacy_report(p uuid)",
    "private.commercial_rpc_assert_legacy(p uuid default null, p_id uuid[] default '{}')", "private.fattura_collisioni_verifica_finanza(p uuid)", "public.richiedi_saldi_bancari(p uuid)",
    "private.fattura_collisioni_verifica_lettura(p uuid, p_lettura text, p_dal date default null, p_al date default null)"].map(niente),
  // La vista delle commesse: il prezzo solo a chi può vederlo, come in produzione.
  `do $$ declare viste text; pattuito text; begin
     select string_agg(case when attname in ('total_amount', 'deposit_amount', 'deposit_2_amount', 'balance_amount', 'financing_amount', 'financing_cost')
         then format('case when coalesce((private.office_company_rights(o.company_id) ->> ''amounts'')::boolean, false) then o.%1$I end as %1$I', attname) else format('o.%I', attname) end, ', ' order by attnum),
         string_agg(case when attname = 'total_amount' then 'coalesce(o.total_amount, 0) + public.commessa_varianti_approvate(o.id) as total_amount' else format('o.%I', attname) end, ', ' order by attnum)
       into viste, pattuito from pg_attribute where attrelid = 'public.orders'::regclass and attnum > 0;
     execute 'create view public.orders_visibili with (security_invoker = true) as select ' || viste || ' from public.orders o';
     execute 'create view public.commesse_valore_pattuito with (security_invoker = true) as select ' || pattuito || ' from public.orders_visibili o where o.deleted_at is null and o.order_type <> ''interna''';
   end $$;
   create view public.ordini_variazione_visibili with (security_invoker = true) as select v.id, v.company_id, v.order_id, v.titolo, v.status, v.created_at,
     case when coalesce((private.office_company_rights(v.company_id) ->> 'amounts')::boolean, false) then v.impatto_economico end as impatto_economico from public.ordini_variazione v;
   create view public.v_rate_commesse_unificate with (security_invoker = true) as
     select o.company_id, o.id as order_id, o.client_name, i.label, i.amount, i.is_paid, i.paid_date, i.expected_date, 'rate_db'::text as fonte
       from public.order_installments i join public.orders_visibili o on o.id = i.order_id;
   alter table public.customer_ltv_snapshots alter id set default gen_random_uuid(), add unique (company_id, client_key);
   grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
   grant select on private.cg_rimanenze_lavori_mensili to authenticated, service_role;
   set check_function_bodies = on;`,
];

const METRICHE = ["revenue_total", "revenue_real", "order_avg_value", "customers_top", "overdue_receivables", "installments_overdue", "cashflow_forecast_30d", "payments_real", "margin_total", "orders_count"];
const oggi = (giorni: number) => `current_date + ${giorni}`;
const DATI = `
  insert into private.persone values ${nomi.map(nome => `('${persona(nome).id}', array[${persona(nome).permessi.map(p => `'${p}'`)}]::text[], ${!!persona(nome).esterna}, ${!!persona(nome).titolare})`).join(", ")};
  insert into public.metric_catalog(id, name, category, value_type, default_aggregation, allowed_aggregations, allowed_dimensions, is_active)
    select m, m, case when m like 'order%' then 'ordini' else 'finanza' end, 'currency', 'sum', '{sum}', '{none,month,customer,order_status,category}', true from unnest(array[${METRICHE.map(m => `'${m}'`)}]) m;
  insert into public.order_statuses(id, company_id, name, position, is_support_phase) values ('${id(51)}', '${AZIENDA}', 'In corso', 1, false), ('${id(52)}', '${AZIENDA}', 'Finita', 2, false);
  insert into public.profiles(id, company_id, first_name, last_name) values ('${CLIENTE}', '${AZIENDA}', 'Carla', 'Rossi');
  insert into public.salespeople(id, company_id, compensation_mode) values ('${VENDITORE}', '${AZIENDA}', 'only_commission');
  insert into public.orders(id, company_id, customer_id, current_status_id, order_code, description, client_name, client_company, total_amount, vat_rate, created_at, status, workflow_kind, order_type,
      percentuale_avanzamento, work_address) values
    ('${CASA}', '${AZIENDA}', '${CLIENTE}', '${id(51)}', 'C-1', 'Casa', 'Carla Rossi', 'Rossi srl', 21013, 10, now() - interval '20 days', 'aperto', 'singola', 'cliente', 25, 'Via Roma'),
    ('${BAGNO}', '${AZIENDA}', '${CLIENTE}', '${id(51)}', 'C-2', 'Bagno di casa', 'Carla Rossi', 'Rossi srl', 8017, 10, now() - interval '3 days', 'aperto', 'singola', 'cliente', 0, 'Via Roma'),
    ('${TETTO}', '${AZIENDA}', null, '${id(51)}', 'C-3', 'Tetto casa', 'Luca Neri', null, 700019, 10, now() - interval '100 days', 'aperto', 'singola', 'cliente', 50, 'Via Po');
  insert into public.ordini_variazione(id, company_id, order_id, titolo, impatto_economico, status, created_at) values ('${id(61)}', '${AZIENDA}', '${CASA}', 'Extra', 1511, 'approvato', now());
  insert into public.order_installments(id, order_id, position, label, type, amount, is_paid, paid_date, expected_date) values
    ('${id(71)}', '${CASA}', 1, 'Acconto', 'deposit', 5003, true, ${oggi(-10)}, ${oggi(-12)}), ('${id(72)}', '${CASA}', 2, 'Saldo', 'balance', 9007, false, null, ${oggi(-15)}),
    ('${id(73)}', '${BAGNO}', 1, 'Acconto', 'deposit', 2011, false, null, ${oggi(6)}), ('${id(74)}', '${TETTO}', 1, 'Saldo', 'balance', 3019, true, ${oggi(-40)}, ${oggi(-40)});
  insert into public.documenti_fiscali(id, company_id, tipo, numero, data_emissione, data_scadenza, cliente_snapshot, stato, imponibile_totale, iva_totale, totale_documento, totale_da_pagare, importo_pagato, created_at)
    values ('${id(81)}', '${AZIENDA}', 'fattura', '1', ${oggi(-30)}, ${oggi(-5)}, '{"ragione_sociale":"Rossi srl","partita_iva":"1"}', 'emessa', 4001, 880, 4881, 4881, 0, now());
  insert into public.company_costs(id, company_id, name, amount, vat_rate, is_paid, paid_date, due_date, category, order_id, created_at) values
    ('${id(91)}', '${AZIENDA}', 'Cemento', 1201, 0, true, ${oggi(-4)}, ${oggi(-4)}, 'materiali', '${CASA}', now()), ('${id(92)}', '${AZIENDA}', 'Noleggio', 603, 0, false, null, ${oggi(8)}, 'noleggi', null, now());
  insert into public.fatture_ricevute(id, company_id, cedente_piva, cedente_ragione_sociale, tipo_documento, numero_fattura, data_fattura, totale_documento, stato, created_at, company_cost_id)
    select ('00000000-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid, '${AZIENDA}', '9', 'Calce spa', 'TD01', case when n < 3 then 'F1' else 'F' || n end, ${oggi(-20)}, case when n = 6 then 90001 else 1000 + n end, 'ricevuta', now(), '${id(91)}'
      from generate_series(1, 6) n;
  insert into public.contratti_documents(id, company_id, numero_contratto, committente_nome, oggetto_lavori, importo_totale_eur, status, created_at) values ('${id(95)}', '${AZIENDA}', 'K1', 'Casa Rossi', 'Lavori di casa', 33013, 'bozza', now());
  insert into public.quotes(id, company_id, status, client_name, title, total, created_at, sent_at, updated_at) values ('${id(96)}', '${AZIENDA}', 'inviato', 'Carla Rossi', 'Preventivo', 4513, now() - interval '30 days', now() - interval '30 days', now() - interval '30 days');
  insert into public.v_ordine_marginalita(id, company_id, order_code, description, preventivo_totale, consuntivo, margine, margine_perc, created_at, cliente_nome) values ('${CASA}', '${AZIENDA}', 'C-1', 'Casa', 22524, 1201, 21323, 94, now(), 'Carla Rossi');
  insert into public.v_cg_lavori_in_corso(company_id, order_id, client_name, status, maturato, fatturato, lavori_in_corso, anticipi) values ('${AZIENDA}', '${TETTO}', 'Luca Neri', 'aperto', 350009, 4001, 346008, 0);
  insert into public.customer_ltv_snapshots(id, company_id, client_key, client_display_name, ordini_totali, fatturato_storico_eur, ticket_medio_eur, ltv_predetto_12m_eur, churn_risk, azione_consigliata, computed_at) values
    ('${id(97)}', '${AZIENDA}', 'rossi srl', 'Rossi srl', 2, 30541, 15270, 7001, 'alto', 'Proponi manutenzione da € 12.500', now()), ('${id(98)}', '${AZIENDA}', 'luca neri', 'Luca Neri', 1, 650003, 650003, 90001, 'alto', 'Chiama entro venerdì', now());`;
/** Il venduto e gli incassi cambiano tutti: chi non li vede non deve accorgersene. */
const VENDUTO_DIVERSO = `
  update public.orders set total_amount = total_amount * 1.37; update public.ordini_variazione set impatto_economico = impatto_economico * 1.41; update public.order_installments set amount = amount * 1.43;
  update public.documenti_fiscali set imponibile_totale = imponibile_totale * 1.47, totale_documento = totale_documento * 1.47, totale_da_pagare = totale_da_pagare * 1.47;
  update public.contratti_documents set importo_totale_eur = importo_totale_eur * 1.53; update public.v_cg_lavori_in_corso set maturato = maturato * 1.59, fatturato = fatturato * 1.59, lavori_in_corso = lavori_in_corso * 1.59;
  update public.customer_ltv_snapshots set fatturato_storico_eur = fatturato_storico_eur * 1.61, ticket_medio_eur = ticket_medio_eur * 1.61, ltv_predetto_12m_eur = ltv_predetto_12m_eur * 1.61,
    azione_consigliata = replace(azione_consigliata, '12.500', '20.125');`;
const COSTI_DIVERSI = "update public.company_costs set amount = amount * 1.37;";
const MARGINI_DIVERSI = "update public.v_ordine_marginalita set margine = margine * 1.37;";

const PERIODO = `'{"period":"custom","date_from":"2020-01-01","date_to":"2099-12-31","from":"2020-01-01T00:00:00Z","to":"2099-12-31T00:00:00Z"}'::jsonb`;
const una = (funzione: string) => `select to_jsonb(public.${funzione}) as v`;
/** In ordine di riga, senza guardare le cifre: vuote o piene, le righe devono stare allo stesso posto. */
const righe = (funzione: string) => `select jsonb_agg(to_jsonb(x) order by (to_jsonb(x) - '{venduto,incassato,cassa,amount,importo}'::text[])::text) as v from public.${funzione} x`;
/** Ogni funzione dalla porta pubblica. `costi` e `margini`: ci si leggono anche quelli, e seguono il loro permesso. */
const DOMANDE: { nome: string; sql: string; venduto?: false; costi?: true; margini?: true }[] = [
  { nome: "andamento a 12 mesi", sql: righe(`cruscotto_trend_12m('${AZIENDA}')`), costi: true },
  { nome: "indicatori", sql: una(`cruscotto_indicatori('${AZIENDA}')`) },
  { nome: "numeri della dashboard", sql: una(`get_dashboard_kpis('${AZIENDA}', now() - interval '1 year', now(), null)`), costi: true, margini: true },
  { nome: "rate da incassare", sql: righe(`cruscotto_rate_da_incassare('${AZIENDA}')`) },
  { nome: "rate incassate", sql: righe(`cruscotto_rate_incassi('${AZIENDA}')`) },
  { nome: "rate del previsionale", sql: righe(`previsionale_rate_commesse('${AZIENDA}')`) },
  { nome: "incassato dell'azienda", sql: una(`incassato_rate_periodo('${AZIENDA}', date '2020-01-01', date '2099-12-31')`) },
  { nome: "incassato della propria azienda", sql: una("incassato_rate_periodo(date '2020-01-01', date '2099-12-31')") },
  { nome: "incassi di una commessa", sql: una(`commessa_incassi('${CASA}')`) },
  { nome: "lavori in corso", sql: una(`cg_lavori_in_corso('${AZIENDA}', 2026)`) },
  { nome: "crediti per età", sql: una(`cg_get_aging('${AZIENDA}', 'in')`) },
  ...["fatturato_mensile", "venduto_mensile", "incassi_mensili", "scadenze_incassi"].map(serie => ({ nome: `grafico ${serie}`, sql: una(`silvio_tool_serie_grafico('${AZIENDA}', '${serie}', 12)`) })),
  { nome: "valore dei clienti", sql: una(`silvio_compute_customer_ltv('${AZIENDA}')`) },
  { nome: "clienti migliori", sql: una(`silvio_top_value_customers('${AZIENDA}', 10)`) },
  { nome: "clienti a rischio", sql: una(`silvio_top_at_risk_customers('${AZIENDA}', 10)`) },
  { nome: "ricerca", sql: una(`silvio_universal_search('${AZIENDA}', 'casa', 10)`) },
  { nome: "anomalie", sql: una(`silvio_detect_frodi_anomalie('${AZIENDA}')`) },
  { nome: "riepilogo del mattino", sql: una(`riepilogo_mattino('${AZIENDA}', 10)`) },
  { nome: "scadenze, totali", sql: una(`scadenzario_totali('${AZIENDA}')`) },
  { nome: "scadenze, riepilogo", sql: una(`scadenzario_riepilogo_fonti('${AZIENDA}')`) },
  { nome: "scadenze, elenco", sql: righe(`scadenzario_fonti('${AZIENDA}')`) },
  { nome: "scadenze, un periodo", sql: righe(`scadenzario_periodo('${AZIENDA}', current_date - 60, current_date + 60)`) },
  ...["percentage_sold", "percentage_collected"].map(tipo => ({ nome: `provvigione ${tipo}`, sql: una(`calculate_order_salesperson_commission('${CASA}', '${VENDITORE}', '${tipo}', 100)`) })),
  ...METRICHE.map(m => ({
    nome: `metrica ${m}`, sql: `select public.get_metric('${m}', ${PERIODO}, null, 'none') as v`, ...(["payments_real", "margin_total", "orders_count"].includes(m) ? { venduto: false as const } : {}),
    ...(["payments_real", "cashflow_forecast_30d"].includes(m) ? { costi: true as const } : {}), ...(m === "margin_total" ? { margini: true as const } : {}),
  })),
];

let db: PGlite;
const applica = async (testo: string) => {
  await db.exec("begin");
  try { await db.exec(testo); await db.exec("commit"); } catch (errore) { await db.exec("rollback"); throw errore; }
};
/** L'ora in cui la risposta è stata preparata cambia sempre e non dice niente. */
const senzaOra = (v: unknown) => JSON.parse(JSON.stringify(v ?? null, (chiave, valore) => ["computed_at", "generated_at", "generato_il"].includes(chiave) ? "adesso" : valore)) as unknown;
/** Una transazione annullata: chi è collegato, quale copia si usa, che cosa si è cambiato prima di chiedere. */
async function chiede(ruolo: string, chi: string, domande: { nome: string; sql: string }[], regole = "no", cambio = "") {
  const esiti: Record<string, unknown> = {};
  await db.exec("begin");
  try {
    if (cambio) await db.exec(cambio);
    await db.query("select set_config('t.chi', $1, true), set_config('t.ruolo', $2, true), set_config('t.regole', $3, true)", [chi, ruolo, regole]);
    await db.exec(`set local role ${ruolo}`);
    for (const { nome, sql } of domande) {
      await db.exec("savepoint s");
      try { esiti[nome] = senzaOra((await db.query<{ v: unknown }>(sql)).rows[0]?.v); await db.exec("rollback to s"); }
      catch (errore) { await db.exec("rollback to s"); esiti[nome] = `${(errore as { code?: string }).code} ${(errore as Error).message}`; }
    }
  } finally { await db.exec("rollback"); }
  return esiti;
}
type Risposte = Record<string, unknown>;
const come = (nome: Nome, regole = "no", cambio = "", domande: { nome: string; sql: string }[] = DOMANDE) => chiede("authenticated", persona(nome).id, domande, regole, cambio) as Promise<Risposte>;
const servizio = (domande: { nome: string; sql: string }[] = DOMANDE) => chiede("service_role", "", domande) as Promise<Risposte>;
const tutti = async (cambio = "") => {
  const esiti = {} as Record<string, Risposte>;
  for (const nome of nomi) for (const regole of ["no", "si"]) esiti[`${nome} · ${regole}`] = await come(nome, regole, cambio);
  return esiti;
};
/** Le differenze fra due risposte: solo «numero → vuoto» è ammesso; tutto il resto lo dice. */
function altro(prima: unknown, dopo: unknown, dove = ""): string[] {
  if (JSON.stringify(prima) === JSON.stringify(dopo)) return [];
  if (dopo === null && (typeof prima === "number" || (typeof prima === "string" && /^-?[\d.]+$|€/.test(prima)))) return [];
  if (typeof prima === "string" && typeof dopo === "string" && prima.replace(/-?\d[\d.,]* €/g, "—") === dopo) return [];
  if (prima && dopo && typeof prima === "object" && typeof dopo === "object") {
    const chiavi = [...new Set([...Object.keys(prima), ...Object.keys(dopo)])];
    return chiavi.flatMap(k => altro((prima as Risposte)[k], (dopo as Risposte)[k], `${dove}.${k}`));
  }
  return [`${dove}: ${JSON.stringify(prima)} → ${JSON.stringify(dopo)}`];
}
/** Funzioni, permessi e registri: due fotografie uguali vogliono dire che non è cambiato niente. */
const fotografia = async (corpi = true) => (await db.query<{ riga: string }>(`
  select p.oid::regprocedure || ' ' || ${corpi ? "md5(p.prosrc)" : "''"} || ' ' || p.proowner::text || ' ' || p.prosecdef::text || ' ' || p.provolatile::text || ' ' || coalesce(p.proconfig::text, '') || ' ' || coalesce(p.proacl::text, '') as riga
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private') and p.proname not in ('vede_totali', 'senza_numeri')
  union all select 'tabella ' || coalesce(relacl::text, '') from pg_class where oid = 'public.customer_ltv_snapshots'::regclass
  union all select 'colonna ' || attname || ' ' || attacl::text from pg_attribute where attrelid = 'public.customer_ltv_snapshots'::regclass and attacl is not null
  ${corpi ? "union all select signature || md5(original_definition) from private.commercial_rpc_versions union all select funzione || body_md5 from private.commessa_importi_lettori_verificati" : ""} order by 1`)).rows.map(r => r.riga);

/** Gli avvisi del bot sono l'unica funzione a cui la migrazione cambia i permessi, e il ritorno non la riapre. */
const AVVISI = [{ nome: "v", sql: una(`bot_avvisi_valuta('${AZIENDA}')`) }];
const senzaBot = (righe: string[]) => righe.filter(riga => !/bot_avvisi_valuta|_rpc_64275\(/.test(riga));

let prima: Record<string, Risposte>, dopo: Record<string, Risposte>, servizioPrima: Risposte, servizioBot: unknown, estraneoBot: unknown, fotoPrima: string[], fotoDopo: string[], attributiPrima: string[];
beforeAll(async () => {
  db = new PGlite();
  await db.exec(BASE);
  await db.exec(readFileSync("src/test/fixtures/totaliAzienda/prima.sql", "utf8"));
  await db.exec(SERVIZIO.join("\n"));
  await db.exec(DATI);
  await db.exec(`
    insert into private.commercial_rpc_versions select p.oid::regprocedure::text, pg_get_functiondef(r.oid), 'conditional_invoker'
      from pg_proc p join pg_proc r on r.proname = 'commercial_raw_rpc_' || substring(p.prosrc from 'commercial_guard_rpc_([0-9]+)') and p.pronamespace = 'public'::regnamespace;
    insert into private.commessa_importi_lettori_verificati select 'private.' || proname, 'verificata', date '2026-01-01', md5(prosrc) from pg_proc where proname like 'commercial_rls_rpc_%' and prosrc ~ '\\morders\\M';`);
  fotoPrima = await fotografia(); attributiPrima = await fotografia(false);
  prima = await tutti(); servizioPrima = await servizio();
  servizioBot = (await servizio(AVVISI)).v; estraneoBot = (await chiede("authenticated", ESTRANEO, AVVISI)).v;
  await applica(MIGRAZIONE);
  dopo = await tutti(); fotoDopo = await fotografia();
});
afterAll(() => db?.close());

describe("chi non può vedere il venduto", () => {
  it("prima della migrazione lo riceveva: la prova parte dal difetto vero", () => {
    const operativo = prima["Operativo · no"];
    expect(JSON.stringify(operativo["metrica revenue_total"])).toMatch(/"value":\s*7\d{5}/);
    expect(operativo["incassato dell'azienda"]).toBe(8022);
    expect(JSON.stringify(operativo["grafico incassi_mensili"])).toContain("5003");
  });

  it.each(senzaVenduto)("%s: qualunque sia il venduto, riceve la stessa risposta", async nome => {
    for (const regole of ["no", "si"]) {
      const cambiate = await come(nome, regole, VENDUTO_DIVERSO);
      for (const { nome: domanda } of DOMANDE) expect(cambiate[domanda], `${domanda}, regole ${regole}`).toEqual(dopo[`${nome} · ${regole}`][domanda]);
    }
  });

  it.each(["Operativo", "solo Costi"] as const)("%s: stesse righe, nomi, date e conteggi di prima; al posto del numero il vuoto, mai zero", nome => {
    for (const regole of ["no", "si"]) for (const { nome: domanda } of DOMANDE) {
      const [era, e] = [prima, dopo].map(r => r[`${nome} · ${regole}`][domanda]);
      expect(altro(era, e), `${domanda}, regole ${regole}`).toEqual([]);
    }
    const andamento = dopo[`${nome} · si`]["andamento a 12 mesi"] as Risposte[];
    expect(andamento).toHaveLength(12);
    expect(andamento.every(m => m.venduto === null && m.incassato === null && m.cassa === null)).toBe(true);
  });
});

describe("chi può vederlo", () => {
  it.each(vedeTutto)("%s: gli stessi numeri di prima, in tutte e due le copie", nome => {
    for (const regole of ["no", "si"]) expect(dopo[`${nome} · ${regole}`], regole).toEqual(prima[`${nome} · ${regole}`]);
  });

  it("Commerciale: gli stessi numeri, tranne quelli che contengono i costi o il margine", () => {
    for (const regole of ["no", "si"]) for (const d of DOMANDE) {
      const [era, e] = [prima, dopo].map(r => r[`Commerciale · ${regole}`][d.nome]);
      if (d.costi || d.margini) expect(altro(era, e), d.nome).toEqual([]);
      else expect(e, `${d.nome}, regole ${regole}`).toEqual(era);
    }
    const mese = (dopo["Commerciale · no"]["andamento a 12 mesi"] as Risposte[]).find(m => Number(m.incassato) > 0)!;
    expect([typeof mese.venduto, mese.cassa]).toEqual(["number", null]);
  });

  it("ogni domanda tocca davvero il venduto: a loro la risposta cambia", async () => {
    const cambiate = await come("titolare", "no", VENDUTO_DIVERSO);
    for (const regole of ["no", "si"]) for (const [domanda, v] of Object.entries(dopo[`titolare · ${regole}`])) expect(v, `${domanda} non deve essere un errore`).not.toEqual(expect.stringMatching(/^\w{5} /));
    for (const d of DOMANDE) expect(JSON.stringify(cambiate[d.nome]) !== JSON.stringify(dopo["titolare · no"][d.nome]), d.nome).toBe(d.venduto ?? true);
  });

  it("il servizio, che lavora senza una persona davanti, legge tutto come prima", async () => {
    expect(await servizio()).toEqual(servizioPrima);
  });
});

describe("costi e margini seguono ognuno il proprio permesso", () => {
  it.each([["costi", COSTI_DIVERSI, "solo Costi"], ["margini", MARGINI_DIVERSI, "Pieno"]] as const)("%s", async (che, cambio, chiVede) => {
    const domande = DOMANDE.filter(d => d[che]);
    expect(domande.length).toBeGreaterThan(1);
    for (const nome of interni.filter(n => !persona(n)[che])) for (const regole of ["no", "si"]) {
      const cambiate = await come(nome, regole, cambio, domande);
      for (const d of domande) expect(cambiate[d.nome], `${nome}, ${d.nome}`).toEqual(dopo[`${nome} · ${regole}`][d.nome]);
    }
    const cambiate = await come(chiVede, "no", cambio, domande);
    expect(domande.some(d => JSON.stringify(cambiate[d.nome]) !== JSON.stringify(dopo[`${chiVede} · no`][d.nome]))).toBe(true);
  });
});

describe("il valore dei clienti salvato", () => {
  const legge = (colonna: string) => [{ nome: "v", sql: `select jsonb_agg(${colonna}) as v from public.customer_ltv_snapshots` }];
  it("dal browser si leggono nomi e conteggi, non le cifre", async () => {
    for (const nome of nomi) {
      expect((await come(nome, "no", "", legge("client_display_name"))).v, nome).toHaveLength(2);
      for (const chiusa of ["fatturato_storico_eur", "ticket_medio_eur", "ltv_predetto_12m_eur", "ltv_predetto_24m_eur", "azione_consigliata"]) expect((await come(nome, "no", "", legge(chiusa))).v, chiusa).toMatch(/^42501 /);
    }
    expect((await servizio(legge("fatturato_storico_eur"))).v).toHaveLength(2);
  });

  it("chi non vede gli importi non ricalcola: salverebbe degli zeri", async () => {
    const calcola = `select public.silvio_compute_customer_ltv('${AZIENDA}') as v`;
    for (const [nome, vero] of [["Operativo", 650003], ["titolare", 700019]] as const) {
      await db.exec("begin");
      try {
        await db.query("select set_config('t.chi', $1, true), set_config('t.ruolo', 'authenticated', true)", [persona(nome).id]);
        await db.exec("set local role authenticated"); await db.query(calcola); await db.exec("reset role");
        expect((await db.query<{ n: number }>("select max(fatturato_storico_eur)::float8 as n from public.customer_ltv_snapshots")).rows[0].n, nome).toBe(vero);
      } finally { await db.exec("rollback"); }
    }
  });

  it("la funzione dell'AI toglie le stesse cifre del database", () => {
    const riga = { cliente: "Rossi srl", ordini: 2, fatturato_storico: 1, ticket_medio: 2, ltv_12m: 3 };
    expect(senzaImporti([{ ...riga, azione_consigliata: "Proponi manutenzione da € 12.500" }, { ...riga, azione_consigliata: "Chiama entro venerdì" }])).toEqual([
      { ...riga, fatturato_storico: null, ticket_medio: null, ltv_12m: null, azione_consigliata: null }, { ...riga, fatturato_storico: null, ticket_medio: null, ltv_12m: null, azione_consigliata: "Chiama entro venerdì" }]);
    const nelDatabase = MIGRAZIONE.match(/azione_consigliata !~\* '([^']+)'/)?.[1];
    expect(readFileSync("supabase/functions/ai-customer-ltv/importi.ts", "utf8")).toContain(`/${nelDatabase}/i`);
  });
});

describe("gli avvisi del bot", () => {
  it("davano a chiunque avesse un accesso le rate scadute con nome e importo: ora li legge solo il servizio", async () => {
    const scadute = (servizioBot as { fatture_scadute: Risposte[] }).fatture_scadute;
    expect(scadute.map(r => [r.client_name, r.amount])).toEqual([["Carla Rossi", 9007]]);
    expect(estraneoBot).toEqual(servizioBot);
    expect((await servizio(AVVISI)).v).toEqual(servizioBot);
    for (const regole of ["no", "si"]) {
      for (const nome of nomi) expect((await come(nome, regole, "", AVVISI)).v, nome).toMatch(/^42501 /);
      expect((await chiede("authenticated", ESTRANEO, AVVISI, regole)).v).toMatch(/^42501 /);
    }
  });
});

describe("la migrazione", () => {
  it("cambia solo i testi: proprietario, permessi e firma di ogni funzione restano", async () => {
    const funzioni = (righe: string[]) => senzaBot(righe).filter(riga => !/^(tabella|colonna) /.test(riga));
    expect(funzioni(await fotografia(false))).toEqual(funzioni(attributiPrima));
    expect(fotoDopo).not.toEqual(fotoPrima);
  });

  it("i due registri raccontano le funzioni nuove", async () => {
    const vecchi = await db.query(`select v.funzione from private.commessa_importi_lettori_verificati v join pg_proc p on 'private.' || p.proname = v.funzione where v.body_md5 <> md5(p.prosrc)
      union all select v.signature from private.commercial_rpc_versions v join pg_proc p on p.oid::regprocedure::text = v.signature
        join pg_proc r on r.proname = 'commercial_raw_rpc_' || substring(p.prosrc from 'commercial_guard_rpc_([0-9]+)') where strpos(v.original_definition, r.prosrc) = 0`);
    expect(vecchi.rows).toEqual([]);
  });

  it("si può rilanciare, e il ritorno riporta tutto com'era", async () => {
    await applica(MIGRAZIONE);
    expect(await fotografia()).toEqual(fotoDopo);
    await applica(RITORNO);
    expect(senzaBot(await fotografia())).toEqual(senzaBot(fotoPrima));
    await applica(RITORNO);
    expect(senzaBot(await fotografia())).toEqual(senzaBot(fotoPrima));
    await applica(MIGRAZIONE);
    expect(await fotografia()).toEqual(fotoDopo);
  });

  it("davanti a una funzione diversa da quella attesa si ferma e non cambia niente", async () => {
    await applica(RITORNO);
    const altra = "create or replace function public.silvio_top_value_customers(p_company_id uuid, p_limit integer default 10) returns jsonb language sql security definer as $$ select '[]'::jsonb $$;";
    await db.exec("begin");
    try {
      await db.exec(altra);
      await expect(db.exec(MIGRAZIONE)).rejects.toThrow(/Versione inattesa di/);
    } finally { await db.exec("rollback"); }
    expect(senzaBot(await fotografia())).toEqual(senzaBot(fotoPrima));
    await applica(MIGRAZIONE);
  });

  it("nessuna migrazione successiva riscrive una di queste funzioni senza il controllo", () => {
    // Le fonti dello Scadenzario non chiamano il controllo: tengono in elenco le rate con l'importo vuoto, e i totali non le saltano.
    const altre: Record<string, RegExp> = { scadenzario_fonti: /amount is null or/, scadenzario_totali: /fonte_commessa/, scadenzario_riepilogo_fonti: /fonte_commessa/ };
    const protette = [...new Set([...MIGRAZIONE.matchAll(/^\s*\('public\.(\w+)\(/gm)].map(m => m[1])), ...Object.keys(altre)];
    expect(protette).toEqual(expect.arrayContaining(["cruscotto_trend_12m", "cruscotto_indicatori", "get_metric", "previsionale_rate_commesse"]));
    expect(protette.length).toBeGreaterThan(20);
    for (const [nome, segno] of Object.entries(altre)) expect(MIGRAZIONE.match(segno), nome).not.toBeNull();
    const versione = (file: string) => file.match(/\/(\d{14})_/)?.[1] ?? "";
    for (const file of elenca("supabase/migrations", "supabase/migrations-pending").filter(f => f.endsWith(".sql") && versione(f) > versione(FILE))) {
      const testo = readFileSync(file, "utf8");
      for (const m of testo.matchAll(/create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?(\w+)\s*\([\s\S]*?\bas\s+(\$\w*\$)([\s\S]*?)\2/gi))
        if (protette.includes(m[1])) expect((altre[m[1]] ?? /private\.vede_totali\(|commercial_(?:guard|rls)_rpc_/).test(m[3]), `${file}: ${m[1]} senza il controllo sui totali`).toBe(true);
      expect(testo, `${file} riapre bot_avvisi_valuta al browser`).not.toMatch(/grant\s[^;]*bot_avvisi_valuta[^;]*\bto\b[^;]*\b(?:public|anon|authenticated)\b/i);
    }
  });
});
