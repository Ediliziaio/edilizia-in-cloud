/** Scadenzario, crediti, rate, numeri e movimenti dopo la rilettura del 28/12/2026: corpi di produzione su PGlite. */
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const az = id(1), com = id(2);
const db = new PGlite();
const q = async <T = Record<string, unknown>>(sql: string) => (await db.query<T>(sql)).rows;
const val = (v: unknown) => (v === null || v === undefined ? "null" : typeof v === "number" || typeof v === "boolean" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const metti = (tabella: string, r: Record<string, unknown>) => db.exec(`insert into ${tabella}(${Object.keys(r).join(",")}) values(${Object.values(r).map(val).join(",")})`);

const TABELLE = `set check_function_bodies = off;
create role anon; create role authenticated; create role service_role; create schema private; create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.utente',true),'')::uuid $$;
create table companies(id uuid primary key);
create table orders(id uuid primary key, company_id uuid, order_code text, client_company text, client_name text, total_amount numeric, vat_rate numeric, payment_type text, financing_cost numeric, financing_cost_mode text,
  order_type text, valorizzazione text, deposit_amount numeric, deposit_paid boolean, deposit_paid_date date, deposit_expected_date date, deposit_2_amount numeric, deposit_2_paid boolean, deposit_2_paid_date date, deposit_2_expected_date date,
  financing_amount numeric, financing_paid boolean, financing_paid_date date, financing_expected_date date, balance_amount numeric, balance_paid boolean, balance_paid_date date, balance_expected_date date, deleted_at timestamptz, created_at timestamptz default now(), updated_at timestamptz default now());
create view orders_visibili as select * from orders;
create table order_installments(id uuid primary key, order_id uuid, type text default 'deposit', position int, label text, amount numeric, is_paid boolean default false, paid_date date, expected_date date, invoice_id uuid, documento_fiscale_id uuid, documento_quota_lorda numeric, documento_quota_offset numeric);
create table ordini_variazione(order_id uuid, status text, impatto_economico numeric, offline_signed_on date, firmato_il date, approval_recorded_at timestamptz, richiesto_il date, created_at timestamptz);
create table unita_immobiliari(id uuid, order_id uuid, company_id uuid, stato_vendita text); create table unita_movimenti(unita_id uuid, importo numeric, tipo text, stornato_at timestamptz);
create table documenti_fiscali(id uuid primary key, company_id uuid, tipo text default 'fattura', numero text, numero_progressivo int, anno int, data_emissione date, data_scadenza date, scadenze_pagamento jsonb, cliente_snapshot jsonb, stato text default 'emessa', totale_documento numeric, totale_da_pagare numeric,
  importo_pagato numeric default 0, pagato_at timestamptz, documento_correlato_id uuid, ordine_id uuid, sdi_stato text, sdi_id_trasmissione text, metodo_pagamento_codice text, deleted_at timestamptz, updated_at timestamptz);
create table movimenti_cassa_native(id uuid primary key default gen_random_uuid(), company_id uuid, documento_id uuid, tipo text default 'incasso', importo numeric, data_movimento date, created_at timestamptz default clock_timestamp());
create table prima_nota_entries(id uuid primary key default gen_random_uuid(), company_id uuid, order_id uuid, cost_id uuid, installment_id uuid, direction text, category text, description text, amount numeric, entry_date date, reversal_of uuid, account_label text, scadenza_id uuid, documento_fiscale_id uuid, is_auto boolean, auto_source text, created_by uuid);
create table scadenze(id uuid primary key default gen_random_uuid(), company_id uuid, tipo text, direction text default 'entrata', description text, amount numeric, due_date date, status text default 'da_pagare', paid_amount numeric default 0, paid_date date, payment_method text, cost_id uuid, order_id uuid, supplier_id uuid,
  invoice_id uuid, notes text, rata_numero int, fattura_ricevuta_id uuid, is_auto_generated boolean, auto_source text, created_at timestamptz, updated_at timestamptz);
create view scadenze_saldi_operativi as select s.*, false piano_nc_da_verificare, null::numeric fattura_netto_canonico, null::numeric fattura_incassato_canonico from scadenze s;
create table scadenze_date_concordate(scadenza_id uuid, company_id uuid, data_concordata date);
create table company_costs(id uuid primary key, company_id uuid, name text, amount numeric, vat_rate numeric, due_date date, is_paid boolean, paid_date date, payment_method text, order_id uuid, supplier_id uuid, annullato_il timestamptz, created_at timestamptz, updated_at timestamptz);
create table suppliers(id uuid, payment_method text); create table note_credito_storni(company_cost_id uuid, nota_id uuid, importo numeric);
create table fatture_ricevute(id uuid primary key, company_id uuid, company_cost_id uuid, tipo_documento text, numero_fattura text, cedente_ragione_sociale text, fornitore_id uuid, data_fattura date, totale_documento numeric, netto_a_pagare numeric, stato text, pagata_il date, piano_pagamento jsonb, xml_raw text, indice_corpo int, created_at timestamptz, updated_at timestamptz);
create table rate_fornitori(id uuid default gen_random_uuid(), company_id uuid, company_cost_id uuid, fattura_ricevuta_id uuid, numero int, scadenza date, importo numeric, metodo text, iban text, stato text, pagata_il date, origine text, nota text);
create table company_acquisti_impostazioni(company_id uuid, scadenzario_fatture_non_registrate boolean);
create table anagrafica_azienda(company_id uuid primary key, prefisso_fattura text, prefisso_nc text, nc_serie_condivisa boolean, formato_numero text, ultimo_numero_fattura int, anno_corrente_fattura int, ultimo_numero_nc int, anno_corrente_nc int,
  prefisso_ddt text, ultimo_numero_ddt int, anno_corrente_ddt int, prefisso_preventivo text, ultimo_numero_preventivo int, anno_corrente_preventivo int, prefisso_proforma text, ultimo_numero_proforma int, anno_corrente_proforma int);
create table invoices(id uuid, total numeric, paid_amount numeric, payment_date date); create table invoice_payments(invoice_id uuid, company_id uuid, amount numeric, payment_date date);
create table bank_accounts(id uuid primary key, company_id uuid); create table bank_transactions(id uuid primary key, company_id uuid, account_id uuid references bank_accounts on delete cascade);
create table bank_reconciliations(transaction_id uuid, unmatched_at timestamptz);
create view private.cg_fatture_emesse_fonti as select d.id, d.company_id, 'documenti_fiscali'::text origine, d.data_emissione data, case when d.tipo='nota_credito' then -1 else 1 end segno,
  case when d.stato='pagata' then 0 else greatest(coalesce(d.totale_da_pagare,0)-coalesce(d.importo_pagato,0),0) end residuo, case when d.tipo='nota_credito' then 'credit_note' else 'invoice' end document_type from documenti_fiscali d;
create function assert_company_access(uuid) returns void language sql as $$ select $$; create function ai_is_service_role() returns boolean language sql as $$ select false $$;
create function puo_vedere_scadenze(uuid) returns boolean language sql as $$ select true $$; create function user_can_read_accountant_company(uuid) returns boolean language sql as $$ select false $$;
create function has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$ select true $$; create function user_can_access_company(p uuid) returns boolean language sql as $$ select p='${az}' $$;
create function private.costi_azienda_tutti_visibili(uuid) returns boolean language sql stable as $$ select coalesce(current_setting('prova.tutti',true),'')='si' $$; create function private.commercial_rpc_restricted(uuid,uuid[]) returns boolean language sql as $$ select false $$;
create function private.scadenzario_costi_aperti(uuid,uuid[]) returns setof company_costs language sql as $$ select * from public.company_costs c where private.costi_azienda_tutti_visibili($1) and c.company_id=$1 and c.annullato_il is null and c.amount>0 and c.id<>all($2) $$;
create function private.scadenzario_rate_fornitori_aperte(uuid) returns setof rate_fornitori language sql as $$ select * from public.rate_fornitori r where private.costi_azienda_tutti_visibili($1) and r.company_id=$1 and r.stato<>'stornata' $$;
create function previsionale_compensazioni_anticipi(uuid,date) returns table(cost_id uuid, amount numeric) language sql as $$ select null::uuid,0::numeric where false $$;
create function fornitore_quote_per_scadenze(uuid) returns table(costo_id uuid, rata_id uuid, importo numeric, rettifica_totale numeric) language sql as $$ select null::uuid,null::uuid,0::numeric,0::numeric where false $$;
create function e_autofattura_ricevuta(text) returns boolean language sql as $$ select false $$; create function e_nota_credito_ricevuta(t text) returns boolean language sql as $$ select coalesce(t,'') in ('TD04','TD08') $$;
create function metodo_da_codice_mp(text) returns text language sql as $$ select null::text $$; create function scadenza_accordo_fornitore(uuid,date) returns date language sql as $$ select $2 $$;
create function rate_pagamento_da_xml(text,int) returns jsonb language sql as $$ select '[]'::jsonb $$; create function num_da_json(t text) returns numeric language sql as $$ select nullif(t,'')::numeric $$;
create function private.scadenzario_crediti_a_misura(uuid) returns table(order_id uuid, documento_id uuid, invoice_id uuid, numero text, da_pagare_originale numeric, credito_lordo numeric, pagato_lordo numeric, pagato_il date, scadenza date) language sql as $$ select null::uuid,null::uuid,null::uuid,null::text,0::numeric,0::numeric,0::numeric,null::date,null::date where false $$;
create function private.authorization_order_money_allowed(uuid,text) returns boolean language sql as $$ select coalesce(current_setting('test.importi',true),'si')<>'no' $$;
create function private.commercial_raw_rpc_9(text) returns numeric language sql as $$ select CASE WHEN (upper(coalesce(f.tipo_documento, '')) = 'TD04'
  OR upper(coalesce(f.tipo_documento, '')) LIKE '%CREDIT%') THEN -1 ELSE 1 END::numeric from (select $1 tipo_documento) f $$;
create function cruscotto_rate_da_incassare(p uuid) returns table(id text, order_id uuid, amount numeric, expected_date date) language sql as $$
  select coalesce(r.installment_id::text,'non-pianificato-'||r.order_id), r.order_id, case when current_setting('test.importi',true)='no' then null else r.residuo end, r.expected_date from public.rate_da_incassare(p) r where r.residuo>0 $$;`;

beforeAll(async () => {
  await db.exec(TABELLE);
  await db.exec(await readFile("src/test/fixtures/finanzaCoerente/funzioni.sql", "utf8"));
  // I saldi per elenco di scadenze (in produzione stanno sotto la vista) e il periodo con un'impronta vecchia.
  await db.exec(`create function private.scadenze_saldi_autorizzati(uuid,uuid[]) returns table(id uuid, amount numeric, paid_amount numeric, status text, paid_date date, piano_nc_da_verificare boolean) language sql as $$ select s.id,s.amount,s.paid_amount,s.status,s.paid_date,false from public.scadenze s where s.company_id=$1 and s.id=any($2) $$;
    create function scadenzario_periodo(p_company_id uuid,p_dal date,p_al date) returns setof scadenze language plpgsql stable as $$ begin
      if (select md5(prosrc) from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure)='00000000000000000000000000000000' then
        return query select * from private.scadenzario_intervallo(p_company_id,p_dal,p_al) s where s.due_date between p_dal and p_al;
      else raise exception 'lettura completa'; end if; end $$;`);
  for (const m of ["20300131202000_fatture_scadenze_numeri_e_movimenti", "20300131203000_commessa_incassi_e_scadenze_coerenti", "20300131214000_scadenzario_intervallo_conti_nuovi", "20300131215000_scadenzario_periodo_veloce"]) {
    const sql = await readFile(`supabase/migrations/${m}.sql`, "utf8");
    for (let i = 0; i < 2; i++) await db.exec(`begin; ${sql} commit;`); // si può rilanciare
  }
  await db.exec(`create trigger rata after update on documenti_fiscali for each row execute function allinea_rata_da_fattura();
    create trigger cassa after insert or update or delete on movimenti_cassa_native for each row execute function update_fattura_stato_on_movimento();`);
}, 120000);
afterAll(() => db.close());
beforeEach(async () => {
  await db.exec(`do $$ declare t text; begin for t in select tablename from pg_tables where schemaname='public' loop execute 'truncate public.'||t||' cascade'; end loop; end $$; set test.importi='si'; set test.utente='';`);
  await metti("companies", { id: az });
  await metti("orders", { id: com, company_id: az, order_code: "C1", client_name: "Cliente", total_amount: 30000, vat_rate: 0, payment_type: "standard", order_type: "cliente" });
});
/** Lettura per periodo contro lettura completa, riga per riga: ogni mese, un trimestre e tutto. Il periodo passa dalla veloce o si ferma. */
const differenze = async () => (await q<{ dal: string; righe: number; completa: number; diverse: number }>(`with k as (select d::date dal,(d+interval '1 month'-interval '1 day')::date al from generate_series(timestamp '2026-11-01',timestamp '2027-08-01',interval '1 month') d
    union all select '2026-12-15','2027-03-10' union all select '2020-01-01','2035-12-31'),
  f as materialized (select due_date,to_jsonb(s) j from scadenzario_fonti('${az}') s), v as materialized (select k.dal,to_jsonb(s) j from k cross join lateral scadenzario_periodo('${az}',k.dal,k.al) s)
  select k.dal::text,(select count(*)::int from v where v.dal=k.dal) righe,(select count(*)::int from f where f.due_date between k.dal and k.al) completa,
    (select count(*)::int from ((select j from f where f.due_date between k.dal and k.al except all select j from v where v.dal=k.dal) union all (select j from v where v.dal=k.dal except all select j from f where f.due_date between k.dal and k.al)) x) diverse from k`));
// Due strade per i costi: riga per riga con le regole di accesso, o in blocco per chi li vede tutti.
const tuttiICosti = (si: boolean) => db.exec(`set prova.tutti='${si ? "si" : "no"}'`);
afterEach(async () => {
  for (const si of [false, true]) { await tuttiICosti(si); expect((await differenze()).filter((r) => r.diverse || r.righe !== r.completa)).toEqual([]); }
  await tuttiICosti(false);
});
const rata = (n: number, importo: number, r: Record<string, unknown> = {}) => metti("order_installments", { id: id(n), order_id: com, position: n, label: `Rata ${n}`, amount: importo, expected_date: `2027-0${n - 9}-01`, ...r });
const doc = (n: number, totale: number, r: Record<string, unknown> = {}) => metti("documenti_fiscali", { id: id(n), company_id: az, numero: `F${n}`, data_emissione: "2026-12-01", totale_documento: totale, totale_da_pagare: totale, ordine_id: com, ...r });
const scadenza = (n: number, importo: number, r: Record<string, unknown> = {}) => metti("scadenze", { company_id: az, order_id: com, amount: importo, due_date: "2027-01-01", notes: `[DOC:${id(n)}]`, ...r });
const incasso = (n: number, importo: number, data = "2026-12-10") => metti("movimenti_cassa_native", { company_id: az, documento_id: id(n), importo, data_movimento: data });
const aperto = async () => Number((await q<{ s: string }>(`select coalesce(sum(amount-paid_amount),0) s from scadenzario_fonti('${az}') where direction='entrata' and status<>'annullata'`))[0].s);
const daCommessa = async () => (await q<{ d: string; a: string }>(`select split_part(description,' — ',1) d, amount a from scadenzario_fonti('${az}') where auto_source='fonte_commessa' order by due_date nulls last`)).map((r) => [r.d, r.a === null ? null : Number(r.a)]);

describe("scadenzario: le rate non spariscono quando una è fatturata", () => {
  it("tre rate, la prima fatturata e incassata: restano le altre due", async () => {
    await doc(50, 10000); await rata(10, 10000, { documento_fiscale_id: id(50) }); await rata(11, 10000); await rata(12, 10000);
    await scadenza(50, 10000);
    expect(await aperto()).toBe(30000);
    expect(await daCommessa()).toEqual([["Rata 11", 10000], ["Rata 12", 10000]]);
    await incasso(50, 10000); await db.exec("update scadenze set paid_amount=10000,status='pagata'");
    expect(await q(`select is_paid from order_installments where id='${id(10)}'`)).toEqual([{ is_paid: true }]);
    expect(await aperto()).toBe(20000);
  });
  it("fattura più piccola della rata: resta la differenza", async () => {
    await doc(50, 6000); await rata(10, 10000, { documento_fiscale_id: id(50) }); await rata(11, 20000); await scadenza(50, 6000);
    expect(await daCommessa()).toEqual([["Rata 10", 4000], ["Rata 11", 20000]]);
    expect(await aperto()).toBe(30000);
  });
  it("fattura della commessa senza rata: si scala dalla rata più vicina, una volta sola", async () => {
    await doc(50, 12000); await rata(10, 10000); await rata(11, 20000); await scadenza(50, 12000);
    expect(await daCommessa()).toEqual([["Rata 11", 18000]]);
    expect(await aperto()).toBe(30000);
  });
  it("fatture importate: quella pagata non fa riapparire la sua rata, né si toglie due volte", async () => {
    await rata(10, 10000, { invoice_id: id(50) }); await rata(11, 20000);
    await scadenza(50, 10000, { invoice_id: id(50), notes: null, paid_amount: 10000, status: "pagata" });
    expect(await daCommessa()).toEqual([["Rata 11", 20000]]);
    // Senza rata: l'incassato si toglie dalla prima; se la prima è già segnata incassata a mano, non dalle altre.
    await db.exec("update order_installments set invoice_id=null");
    expect(await daCommessa()).toEqual([["Rata 11", 20000]]);
    await db.exec(`update order_installments set is_paid=true where id='${id(10)}'`);
    expect(await daCommessa()).toEqual([["Rata 11", 20000]]);
  });
  it("con gli importi nascosti la rata già nello scadenzario non si ripete", async () => {
    await doc(50, 10000); await rata(10, 10000, { documento_fiscale_id: id(50) }); await rata(11, 20000); await scadenza(50, 10000);
    await db.exec("set test.importi='no'");
    expect(await daCommessa()).toEqual([["Rata 11", null]]);
  });
});

describe("scadenzario per periodo: la lettura veloce dice le stesse cose di quella completa", () => {
  it("60 archivi a caso: fatture divise tra rate e commesse, importate, note, costi e rate dei fornitori", async () => {
    let seme = 7;
    const caso = (n: number) => (seme = (seme * 48271) % 2147483647) % n;
    const giorno = () => `2027-0${1 + caso(7)}-${String(1 + caso(28)).padStart(2, "0")}`;
    const uno = <T,>(...v: T[]) => v[caso(v.length)];
    let righe = 0, ridotte = 0;
    for (let giro = 0; giro < 60; giro++) {
      await tuttiICosti(giro % 2 === 1);
      await db.exec("truncate orders,order_installments,scadenze,documenti_fiscali,movimenti_cassa_native,company_costs,rate_fornitori,prima_nota_entries,scadenze_date_concordate");
      await db.exec(`set test.importi='${giro % 6 === 5 ? "no" : "si"}'`);
      const commesse = [100, 101, 102, 103].slice(0, 2 + caso(3)), importi = new Set<string>();
      for (const c of commesse) {
        await metti("orders", { id: id(c), company_id: az, order_code: `C${c}`, client_name: "Cliente", total_amount: 1000 * (10 + caso(30)), vat_rate: 0, payment_type: "standard", order_type: "cliente", deleted_at: caso(12) === 0 ? "2026-12-01" : null });
        for (let r = 0; r < 1 + caso(4); r++) {
          const fattura = caso(3) ? null : id(50 + caso(5)), importata = !fattura && caso(4) === 0 ? id(200 + c * 10 + r) : null, importo = 500 * (1 + caso(20));
          importi.add(String(importo));
          await metti("order_installments", { id: id(c * 100 + r), order_id: id(c), position: r, label: `Rata ${r}`, amount: importo, expected_date: caso(9) ? giorno() : null, is_paid: caso(6) === 0, documento_fiscale_id: fattura, invoice_id: importata });
          if (importata && caso(3)) await metti("scadenze", { id: id(900000 + c * 100 + r), company_id: az, order_id: uno(id(c), null), invoice_id: importata, amount: importo, paid_amount: uno(0, importo / 2), status: uno("da_pagare", "pagata", "annullata"), due_date: giorno() });
        }
      }
      for (let d = 50; d < 55; d++) {
        const totale = 500 * (1 + caso(24));
        await metti("documenti_fiscali", { id: id(d), company_id: az, numero: `F${d}`, data_emissione: "2026-12-01", totale_documento: totale, totale_da_pagare: totale, ordine_id: id(uno(...commesse)) });
        for (let s = 0; s < caso(3); s++) await metti("scadenze", { id: id(d * 1000 + s), company_id: az, order_id: uno(id(uno(...commesse)), null), amount: totale / 2, paid_amount: uno(0, 0, 250), notes: `Rata [DOC:${id(d)}]`, status: uno("da_pagare", "da_pagare", "pagata", "annullata"), due_date: giorno() });
      }
      for (let c = 0; c < 6; c++) {
        await metti("company_costs", { id: id(700 + c), company_id: az, name: `Costo ${c}`, amount: 100 * (1 + caso(9)), vat_rate: 22, due_date: uno(giorno(), giorno(), null, "9999-12-31"), is_paid: caso(4) === 0, annullato_il: caso(8) ? null : "2026-12-01" });
        for (let r = 0; r < caso(4); r++) await metti("rate_fornitori", { id: id(7000 + c * 10 + r), company_id: az, company_cost_id: id(700 + c), numero: r, scadenza: uno(giorno(), giorno(), null), importo: 50 * (1 + caso(6)), stato: uno("da_pagare", "pagata", "stornata") });
        if (caso(3) === 0) await metti("prima_nota_entries", { company_id: az, cost_id: id(700 + c), direction: "uscita", amount: 60 });
        if (caso(5) === 0) await metti("scadenze", { id: id(800 + c), company_id: az, direction: "uscita", cost_id: id(700 + c), amount: 90, due_date: giorno() });
      }
      if (caso(2)) await db.exec(`insert into scadenze_date_concordate select id,company_id,'${giorno()}' from scadenze order by id limit 1`);
      const esito = await differenze();
      expect(esito.filter((r) => r.diverse || r.righe !== r.completa), `giro ${giro}`).toEqual([]);
      righe += esito[esito.length - 1].righe;
      ridotte += (await q<{ a: string }>(`select amount a from scadenzario_fonti('${az}') where auto_source='fonte_commessa' and due_date is not null`)).filter((r) => r.a !== null && !importi.has(String(Number(r.a)))).length;
    }
    // Il confronto vale solo se gli archivi mettono davvero alla prova i residui.
    expect(righe).toBeGreaterThan(400);
    expect(ridotte).toBeGreaterThan(20);
  }, 120_000);
  it("se le fonti cambiano, la lettura veloce si spegne da sola e non si riaccende per sbaglio", async () => {
    const accendi = await readFile("supabase/migrations/20300131215000_scadenzario_periodo_veloce.sql", "utf8");
    await db.exec("begin");
    await db.exec("do $$ begin execute replace(pg_get_functiondef('scadenzario_fonti(uuid)'::regprocedure),'0.011','0.012'); end $$");
    await db.exec("savepoint s");
    await expect(q(`select * from scadenzario_periodo('${az}','2027-01-01','2027-01-31')`)).rejects.toThrow(/lettura completa/);
    await db.exec("rollback to s");
    await expect(db.exec(accendi)).rejects.toThrow(/scadenzario_fonti è cambiata/);
    await db.exec("rollback");
  });
});

describe("split payment, crediti a una data, incassi senza rata", () => {
  it("la parte versata allo Stato dal cliente non resta da incassare", async () => {
    await doc(50, 12200, { totale_da_pagare: 10000 }); await rata(10, 12200, { documento_fiscale_id: id(50) }); await rata(11, 17800);
    const residui = async () => (await q<{ r: string }>(`select residuo r from rate_da_incassare('${az}') where residuo>0 order by expected_date`)).map((r) => Number(r.r));
    expect(await residui()).toEqual([10000, 17800]);
    await incasso(50, 4000);
    expect(await residui()).toEqual([6000, 17800]);
    await incasso(50, 6000);
    expect(await residui()).toEqual([17800]);
  });
  it("i crediti al 31/12 seguono le date degli incassi", async () => {
    await doc(50, 10000); await incasso(50, 4000, "2026-12-20"); await incasso(50, 6000, "2027-01-15");
    const al = async (g: string) => Number((await q<{ v: string }>(`select private.cg_crediti_clienti_al('${az}','${g}') v`))[0].v);
    expect([await al("2026-12-15"), await al("2026-12-31"), await al("2027-01-31")]).toEqual([10000, 6000, 0]);
  });
  it("commesse_incassi_senza_rata: solo le fatture senza rata, solo con «Venduto e importi»", async () => {
    await db.exec(`set test.utente='${id(9)}'`);
    await doc(50, 10000); await rata(10, 10000, { documento_fiscale_id: id(50) }); await doc(51, 5000);
    await incasso(50, 10000); await incasso(51, 3000);
    const leggi = () => q(`select incassato::float, non_esigibile::float from commesse_incassi_senza_rata('${az}',array['${com}'::uuid])`);
    expect(await leggi()).toEqual([{ incassato: 3000, non_esigibile: 0 }]);
    await db.exec("set test.importi='no'");
    expect(await leggi()).toEqual([]);
    await db.exec("set test.utente=''");
    await expect(leggi()).rejects.toThrow(/non autorizzato/);
  });
});

describe("fatture, numeri e movimenti", () => {
  it("nota di credito datata all'anno prima: numero di quell'anno, contatore nuovo intatto", async () => {
    await metti("anagrafica_azienda", { company_id: az, ultimo_numero_nc: 3, anno_corrente_nc: 2027, anno_corrente_fattura: 2027, ultimo_numero_fattura: 8 });
    await doc(60, 100, { tipo: "nota_credito", numero: "NC-2026-0014", numero_progressivo: 14, anno: 2026 });
    for (const n of [1, 2, 3]) await doc(60 + n, 100, { tipo: "nota_credito", numero: `NC-2027-000${n}`, numero_progressivo: n, anno: 2027 });
    expect(await q(`select numero from documento_numero_nella_serie('${az}','nota_credito',2026)`)).toEqual([{ numero: "NC-2026-0015" }]);
    expect(await q(`select genera_numero_documento_native('${az}','nota_credito',2026) numero`)).toEqual([{ numero: "NC-2026-0015" }]);
    expect(await q(`select numero from private.authorization_billing_number_native('${az}','nota_credito',2026,null,null)`)).toEqual([{ numero: "NC-2026-0015" }]);
    expect(await q("select ultimo_numero_nc n, anno_corrente_nc a from anagrafica_azienda")).toEqual([{ n: 3, a: 2027 }]);
    expect(await q(`select numero from documento_numero_nella_serie('${az}','nota_credito',2027)`)).toEqual([{ numero: "NC-2027-0004" }]);
    expect(await q(`select numero from documento_numero_nella_serie('${az}','nota_credito',2028)`)).toEqual([{ numero: "NC-2028-0001" }]);
  });
  it("tolto l'incasso da una fattura stornata per intero, torna «stornata»", async () => {
    await doc(50, 1000); await incasso(50, 1000);
    await doc(51, 1000, { tipo: "nota_credito", documento_correlato_id: id(50) });
    await db.exec("delete from movimenti_cassa_native");
    expect(await q(`select stato, pagato_at from documenti_fiscali where id='${id(50)}'`)).toEqual([{ stato: "stornata", pagato_at: null }]);
  });
  it("la fattura riepilogativa entra nello scadenzario", async () => {
    await db.exec("create trigger sync after insert on documenti_fiscali for each row execute function sync_scadenza_da_documento_fiscale()");
    await doc(50, 3000, { tipo: "fattura_riepilogativa", data_scadenza: "2027-02-01" }); await doc(51, 3000, { tipo: "nota_credito" });
    await db.exec("drop trigger sync on documenti_fiscali");
    expect(await q("select amount::float a, due_date::text d from scadenze")).toEqual([{ a: 3000, d: "2027-02-01" }]);
  });
  it("il movimento abbinato non si cancella; scollegato, o col suo conto, sì", async () => {
    await db.exec(`set test.utente='${id(9)}'`);
    await metti("bank_accounts", { id: id(70), company_id: az });
    for (const n of [71, 72]) { await metti("bank_transactions", { id: id(n), company_id: az, account_id: id(70) }); await metti("bank_reconciliations", { transaction_id: id(n) }); }
    await expect(db.exec(`delete from bank_transactions where id='${id(71)}'`)).rejects.toThrow(/prima scollegalo/);
    await db.exec(`update bank_reconciliations set unmatched_at=now() where transaction_id='${id(71)}'; delete from bank_transactions where id='${id(71)}'`);
    await db.exec("delete from bank_accounts");
    expect(await q("select id from bank_transactions")).toEqual([]);
  });
  it("registrare una fattura già pagata crea rate pagate; una da pagare resta da pagare", async () => {
    for (const [n, pagata] of [[80, "2026-11-05"], [81, null]] as const) {
      await metti("company_costs", { id: id(n), company_id: az, amount: 100, vat_rate: 22, is_paid: false });
      await metti("fatture_ricevute", { id: id(n + 10), company_id: az, company_cost_id: id(n), tipo_documento: "TD01", totale_documento: 122, data_fattura: "2026-10-01", pagata_il: pagata });
      await q(`select crea_rate_fornitore('${id(n)}','${id(n + 10)}')`);
    }
    expect(await q("select stato, pagata_il::text p from rate_fornitori order by stato")).toEqual([{ stato: "da_pagare", p: null }, { stato: "pagata", p: "2026-11-05" }]);
  });
  it("TD08 toglie IVA come TD04; la ritenuta riconosce il costo scritto per il netto", async () => {
    expect(await q("select private.commercial_raw_rpc_9('TD08')::int a, private.commercial_raw_rpc_9('TD04')::int b, private.commercial_raw_rpc_9('TD01')::int c")).toEqual([{ a: -1, b: -1, c: 1 }]);
    expect(await q("select prosrc like '%f.totale_documento, f.netto_a_pagare)%' ok from pg_proc where proname='fattura_xml_diventa_costo'")).toEqual([{ ok: true }]);
  });
});
