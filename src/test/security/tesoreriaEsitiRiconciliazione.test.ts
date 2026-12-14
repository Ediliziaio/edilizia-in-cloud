// Motore degli esiti di riconciliazione (area C, 15/11/2026): regole esplicite, cinque esiti,
// nessun doppio conteggio. PostgreSQL vero (PGlite) sullo schema ridotto della tesoreria.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";

const pg = new PGlite();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const company = id(1), other = id(2), user = id(3), accA = id(4), accB = id(5), accOther = id(6);
const IBAN_A = "IT60X0542811101000000123456", IBAN_B = "IT60X0542811101000000654321";
let seq = 1000;
const nid = () => id(++seq);

async function rpc<T = any>(fn: string, args: unknown[]) {
  return (await pg.query<{ v: T }>(`select public.${fn}(${args.map((_, i) => `$${i + 1}`).join(",")}) v`, args)).rows[0].v;
}
async function service(sql: string, params: unknown[] = []) {
  await pg.exec(`reset role;select set_config('test.role','service_role',false);`);
  try {
    return await pg.query<any>(sql, params);
  } finally {
    await pg.exec(`select set_config('test.role','authenticated',false);set role authenticated;`);
  }
}
async function tx(o: { amount: number; type: "credit" | "debit"; desc?: string; name?: string; iban?: string; account?: string; date?: string; company?: string }) {
  const t = nid();
  const cred = o.type === "credit";
  await service(
    `insert into bank_transactions(id,company_id,account_id,booking_date,amount,transaction_type,description,debtor_name,debtor_iban,creditor_name,creditor_iban)
     values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [t, o.company ?? company, o.account ?? accA, o.date ?? "2026-11-12", cred ? o.amount : -o.amount, o.type, o.desc ?? "",
      cred ? o.name ?? null : null, cred ? o.iban ?? null : null, cred ? null : o.name ?? null, cred ? null : o.iban ?? null],
  );
  return t;
}
async function doc(o: { numero: string; anno?: number; totale: number; cliente: string; pagato?: number; tipo?: string; company?: string; piva?: string }) {
  const d = nid();
  await service(
    `insert into documenti_fiscali(id,company_id,numero,anno,totale_da_pagare,importo_pagato,cliente_snapshot,tipo,data_scadenza) values($1,$2,$3,$4,$5,$6,$7,$8,'2026-11-10')`,
    [d, o.company ?? company, o.numero, o.anno ?? 2026, o.totale, o.pagato ?? 0, JSON.stringify({ ragione_sociale: o.cliente, ...(o.piva ? { partita_iva: o.piva } : {}) }), o.tipo ?? "fattura"],
  );
  return d;
}
async function supplier(name: string, iban?: string) {
  const s = nid();
  await service(`insert into suppliers(id,company_id,name,iban) values($1,$2,$3,$4)`, [s, company, name, iban ?? null]);
  return s;
}
async function scad(o: { amount: number; supplier?: string; desc: string; tipo?: string; previsionale?: boolean; order?: string; due?: string; paid?: number }) {
  const s = nid();
  await service(
    `insert into scadenze(id,company_id,supplier_id,description,direction,amount,paid_amount,tipo,is_previsionale,order_id,due_date) values($1,$2,$3,$4,'uscita',$5,$6,$7,$8,$9,$10)`,
    [s, company, o.supplier ?? null, o.desc, o.amount, o.paid ?? 0, o.tipo ?? "pagamento_fornitore", o.previsionale ?? false, o.order ?? null, o.due ?? "2026-11-10"],
  );
  return s;
}
const classifica = (t: string) => rpc("tesoreria_classifica_movimento", [company, t]);
let rilancioUguale = false;

beforeAll(async () => {
  await pg.exec(await readFile("src/test/fixtures/bankWorkspace.sql", "utf8"));
  await pg.exec(await readFile("src/test/fixtures/bankRecalc.sql", "utf8"));
  await pg.exec(await readFile("supabase/migrations/20290316140000_bank_movimenti_workspace_ripartizioni.sql", "utf8"));
  // Colonne e tabelle di produzione che lo schema ridotto non ha.
  await pg.exec(`
   alter table bank_accounts add column iban text;
   alter table suppliers add column iban text;
   alter table documenti_fiscali add column anno int;
   drop view documenti_fiscali_elenco_operativo;
   create view documenti_fiscali_elenco_operativo as select *, 'nativa'::text origine, 0::numeric stornato from documenti_fiscali;
   alter table fattura_ordine add column importo_associato numeric;
   alter table company_costs add column amount numeric, add column supplier_id uuid, add column senza_fattura boolean default false,
     add column notes text, add column allocations jsonb, add column documento_riferimento text, add column documento_data date;
   alter table scadenze add column tipo text;
   alter table orders add column client_name text, add column client_company text;
   create table order_installments(id uuid primary key,order_id uuid,label text,amount numeric,is_paid boolean default false,invoice_id uuid,documento_fiscale_id uuid,expected_date date);
   create table fornitori_iban_storico(id uuid primary key default gen_random_uuid(),company_id uuid,fornitore_id uuid,iban text,confermato boolean default false);
   grant select,insert,update,delete on order_installments,fornitori_iban_storico to authenticated;`);
  await pg.exec(await readFile("supabase/migrations/20290404310000_tesoreria_esiti_riconciliazione.sql", "utf8"));
  await pg.exec(await readFile("supabase/migrations/20290404311000_tesoreria_esiti_regole_dati_veri.sql", "utf8"));
  await pg.exec(await readFile("supabase/migrations/20290404312000_tesoreria_guardia_solo_se_verificato.sql", "utf8"));
  // Come in produzione: l'identità viene dai claim della richiesta; qui, se mancano, dai parametri di prova.
  await pg.exec(`
   create or replace function auth.uid() returns uuid language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),nullif(current_setting('test.user',true),''))::uuid$$;
   create or replace function auth.role() returns text language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claim.role',true),''),nullif(current_setting('test.role',true),''),'authenticated')$$;
   -- Conferme vere ridotte all'essenziale: chiedono un utente e ne scrivono il nome.
   create or replace function public.riconcilia_movimento_su_documenti(p_transazione uuid,p_righe jsonb,p_nota text) returns jsonb language plpgsql security definer as $$
   declare r record; t public.bank_transactions; m uuid; est jsonb:='[]'; begin
    if auth.uid() is null then raise exception 'Riconciliazione non autorizzata'; end if;
    select * into t from public.bank_transactions where id=p_transazione;
    for r in select * from jsonb_to_recordset(p_righe) x(tipo text,id uuid,importo numeric) loop
     if r.tipo='invoice' then
      insert into public.bank_reconciliations(company_id,transaction_id,invoice_id,matched_amount,match_type,matched_by,notes) values(t.company_id,t.id,r.id,r.importo,'manual',auth.uid(),p_nota);
      est:=est||jsonb_build_array(jsonb_build_object('invoice_id',r.id,'importo',r.importo,'provider',(select external_provider from public.invoices where id=r.id)));
      continue;
     end if;
     -- come la vera: l'incasso diventa un movimento di cassa e la quota punta a quello
     insert into public.movimenti_cassa_native(id,company_id,documento_id) values(gen_random_uuid(),t.company_id,r.id) returning id into m;
     insert into public.bank_reconciliations(company_id,transaction_id,movimento_id,matched_amount,match_type,matched_by,notes) values(t.company_id,t.id,m,r.importo,'manual',auth.uid(),p_nota);
     update public.documenti_fiscali set importo_pagato=importo_pagato+r.importo where id=r.id;
    end loop;
    update public.bank_transactions set reconciliation_status='reconciled' where id=t.id;
    return jsonb_build_object('resto',round(abs(t.amount)-(select sum(matched_amount) from public.bank_reconciliations where transaction_id=t.id and unmatched_at is null),2),'esterne',est);
   end $$;
   create or replace function public.chiudi_movimento_senza_fattura(p_transazione uuid,p_tipo text,p_categoria text,p_descrizione text default null,p_categoria_costo text default 'altro',p_riferimento text default null,p_commessa uuid default null,p_mezzo uuid default null,p_fornitore uuid default null) returns jsonb language plpgsql security definer as $$
   begin
    if auth.uid() is null then raise exception 'Operazione non autorizzata'; end if;
    if exists(select 1 from public.bank_transactions where id=p_transazione and chiuso_senza_documento is not null) then raise exception 'Questo movimento bancario è già abbinato.'; end if;
    update public.bank_transactions set chiuso_senza_documento=p_tipo,category=p_categoria,reconciliation_status='reconciled' where id=p_transazione;
    return jsonb_build_object('tipo',p_tipo);
   end $$;`);
  await pg.exec(await readFile("supabase/migrations/20290404313000_tesoreria_conferma_automatica.sql", "utf8"));
  await pg.exec(await readFile("supabase/migrations/20290404314000_tesoreria_prove_dal_movimento_di_cassa.sql", "utf8"));
  await pg.exec(await readFile("supabase/migrations/20290404315000_tesoreria_conferma_in_attesa_interruttore_comune.sql", "utf8"));
  // Interruttore comune del collegamento automatico (sessione Acquisti, 20290404240000), ridotto.
  await pg.exec(`
   alter table companies add column titolare_user_id uuid;
   create table company_governance_settings(company_id uuid primary key,collegamento_automatico boolean not null default false);
   create function public.azienda_collegamento_automatico(p_company uuid) returns boolean language sql stable security definer as $$
    select coalesce((select g.collegamento_automatico from public.company_governance_settings g where g.company_id=p_company),false)$$;`);
  await pg.exec(await readFile("supabase/migrations/20290404316000_tesoreria_conferma_con_interruttore_comune.sql", "utf8"));
  // Traccia comune (sessione Acquisti) ridotta: registra gli argomenti; «test.traccia_rifiuta» simula il permesso mancante.
  await pg.exec(`
   create table test_traccia(company_id uuid,da_tipo text,da_id uuid,a_tipo text,a_id uuid,regola text,esito text,prove jsonb,importo numeric);
   create function public.acquisti_collegamento_registra(p_company uuid,p_da_tipo text,p_da_id uuid,p_da_riga text,p_a_tipo text,p_a_id uuid,p_a_riga text,p_regola text,p_esito text,p_prove jsonb,p_percorso jsonb,p_quantita numeric,p_unita text,p_importo numeric,p_versione_regola integer,p_con_ai boolean,p_motivo text) returns uuid language plpgsql security definer as $$
   begin
    if coalesce(current_setting('test.traccia_rifiuta',true),'')='true' then raise exception 'Non hai il permesso di collegare i documenti d''acquisto.'; end if;
    insert into public.test_traccia values(p_company,p_da_tipo,p_da_id,p_a_tipo,p_a_id,p_regola,p_esito,p_prove,p_importo);
    return gen_random_uuid();
   end $$;`);
  await pg.exec(await readFile("supabase/migrations/20290404317000_tesoreria_traccia_comune_e_stato.sql", "utf8"));
  await pg.exec(`create function public.partner_tax_key(v text) returns text language sql immutable as $$
    select case when x ~ '^IT[0-9]{11}$' then substr(x,3) else x end from (select regexp_replace(upper(coalesce(v,'')),'[^A-Z0-9]','','g') x) s$$;`);
  await pg.exec(await readFile("supabase/migrations/20290404318000_tesoreria_iban_clienti_e_paganti.sql", "utf8"));
  await pg.exec(`create table fatture_ricevute(id uuid primary key,company_id uuid,fornitore_id uuid,tipo_documento text,numero_fattura text,data_fattura date,totale_documento numeric,stato text,cedente_ragione_sociale text);
   create table note_credito_storni(id uuid primary key default gen_random_uuid(),company_id uuid,nota_id uuid,fattura_id uuid);`);
  await pg.exec(await readFile("supabase/migrations/20290404319000_tesoreria_note_ricevute_e_f24_multiple.sql", "utf8"));
  // Fatture importate da un gestionale esterno: nella vista operativa come in produzione.
  await pg.exec(`
   alter table invoices add column paid_amount numeric default 0, add column total numeric, add column status text default 'issued', add column deleted_at timestamptz, add column client_name text, add column external_provider text;
   drop view documenti_fiscali_elenco_operativo;
   alter table documenti_fiscali add column totale_documento numeric;
   create view documenti_fiscali_elenco_operativo as
    select d.*, 'nativa'::text origine, 0::numeric stornato from documenti_fiscali d
    union all
    select i.id,i.company_id,i.order_id,i.invoice_number,jsonb_build_object('ragione_sociale',i.client_name),'fattura','emessa',i.deleted_at,i.total,i.paid_amount,null::date,2026,i.total,'importata',0 from invoices i;
   create or replace function private.bank_record_imported(p_company uuid,p_tx uuid,p_result jsonb) returns jsonb language plpgsql security definer as $$
   declare e jsonb; out jsonb:='[]'; begin
    for e in select value from jsonb_array_elements(coalesce(p_result->'esterne','[]')) loop
     update public.invoices set paid_amount=coalesce(paid_amount,0)+(e->>'importo')::numeric where id=(e->>'invoice_id')::uuid;
     out:=out||jsonb_build_array(e||jsonb_build_object('allinea',true));
    end loop;
    return p_result||jsonb_build_object('esterne',out);
   end $$;`);
  await pg.exec(await readFile("supabase/migrations/20290404320000_tesoreria_conferma_importate.sql", "utf8"));
  await pg.exec(`alter table fatture_ricevute add column purchase_order_id uuid, add column company_cost_id uuid;
   alter table company_costs add column purchase_order_id uuid;
   create table fattura_ricevuta_ordini(company_id uuid,fattura_id uuid,purchase_order_id uuid,importo numeric);
   create table rate_fornitori(id uuid primary key default gen_random_uuid(),company_id uuid,company_cost_id uuid,importo numeric,stato text default 'da_pagare');`);
  await pg.exec(await readFile("supabase/migrations/20290404321000_cdg_controllo_doppi_ordini_e_rate.sql", "utf8"));
  await pg.exec(await readFile("supabase/migrations/20290404322000_cdg_incassi_oltre_totale_affinato.sql", "utf8"));
  await pg.exec(await readFile("supabase/migrations/20290404323000_tesoreria_ricorda_iban_dalla_quota.sql", "utf8"));
  await pg.exec(`alter table bank_transactions add column if not exists counterparty_iban text; alter table companies add column if not exists deleted_at timestamptz;`);
  await pg.exec(await readFile("supabase/migrations/20290404324000_tesoreria_revisione_finale.sql", "utf8"));
  // Rilanciare le migrazioni con sostituzioni di testo non deve cambiare niente (guardie sul testo nuovo).
  const firme = async () => JSON.stringify((await pg.query<any>(`select proname, md5(prosrc) h from pg_proc where proname in ('tes_classifica','cdg_controllo_doppi','tes_spesa_da_banca_non_doppia') order by proname`)).rows);
  const prima = await firme();
  for (const f of ["20290404312000_tesoreria_guardia_solo_se_verificato","20290404318000_tesoreria_iban_clienti_e_paganti","20290404319000_tesoreria_note_ricevute_e_f24_multiple","20290404321000_cdg_controllo_doppi_ordini_e_rate","20290404322000_cdg_incassi_oltre_totale_affinato","20290404324000_tesoreria_revisione_finale"])
    await pg.exec(await readFile(`supabase/migrations/${f}.sql`, "utf8"));
  rilancioUguale = (await firme()) === prima;
  // Regola dei riferimenti commessa in produzione, poi codice principale già esistente.
  await pg.exec(`alter table orders add column riferimento_committente text, add column work_description text,
    add column codici_committente text[] not null default '{}';
    create or replace view orders_visibili as select * from orders;`);
  await pg.exec(await readFile("supabase/migrations/20290417100100_commessa_codici_committente.sql", "utf8"));
  const codiceCommessa = await readFile("supabase/migrations/20290418170001_bonifici_codice_commessa_esistente.sql", "utf8");
  await pg.exec(codiceCommessa);
  const dopoCodice = await firme();
  await pg.exec(codiceCommessa);
  rilancioUguale = rilancioUguale && (await firme()) === dopoCodice;
  await pg.exec(await readFile("supabase/migrations/20291214150000_tesoreria_esiti_pagina.sql", "utf8"));
  await pg.exec("alter table hr_cedolini add column netto numeric; create table expense_report_items(company_id uuid,amount numeric,currency text,expense_date date,bank_transaction_id uuid)");
  for (const file of ["20290701200000_tesoreria_natura_da_causale","20291214160000_tesoreria_causali_compatte","20291214161000_tesoreria_riscontri"])
    await pg.exec(await readFile("supabase/migrations/"+file+".sql", "utf8"));
}, 60000);

beforeEach(async () => {
  await pg.exec(`reset role;select set_config('test.user','${user}',false);select set_config('test.role','service_role',false);
   truncate fattura_ricevuta_ordini,rate_fornitori,invoices,fatture_ricevute,note_credito_storni,tesoreria_riallineo_esterno,tesoreria_iban_verificati,test_traccia,company_governance_settings,movimenti_cassa_native,tesoreria_esiti_storia,tesoreria_esiti,tesoreria_paganti_autorizzati,scadenze_sostituzioni,bank_reconciliations,bank_transactions,bank_accounts,
     documenti_fiscali,scadenze,suppliers,company_costs,fattura_ordine,orders,order_installments,fornitori_iban_storico,prima_nota_entries,test_permissions,companies cascade;
   insert into companies values('${company}'),('${other}');
   insert into test_permissions values('${company}',true,true,true);
   insert into bank_accounts(id,company_id,account_name,iban) values('${accA}','${company}','Conto A','${IBAN_A}'),('${accB}','${company}','Conto B','${IBAN_B}'),('${accOther}','${other}','Altro','IT00X0000000000000000000001');
   select set_config('test.role','authenticated',false);set role authenticated;`);
});
afterAll(() => pg.close());

describe("Bonifici: il riferimento è il codice commessa esistente", () => {
  async function commessa(codice: string, azienda = company) {
    const o = nid();
    await service(`insert into orders(id,company_id,order_code,client_company) values($1,$2,$3,'Cliente Codice Srl')`, [o, azienda, codice]);
    return o;
  }
  async function fattura(o: string, numero: string) {
    const d = await doc({ numero, totale: 1000, cliente: "Cliente Codice Srl" });
    await service(`update documenti_fiscali set ordine_id=$1 where id=$2`, [o, d]);
    return d;
  }
  it.each(["Saldo ORD-2025-001", "saldo ord 2025 001", "Saldo ORD2025001", "Saldo ORD/2025/001"])("riconosce %s senza compilare un altro campo", async causale => {
    const o = await commessa("ORD-2025-001");
    const r = await service(`select private.tes_codici_in_causale($1,$2) v`, [company, causale]);
    expect(r.rows[0].v).toEqual({ [o]: { codice: "ORD-2025-001", fonte: "codice_commessa", commessa: "ORD-2025-001" } });
  });
  it("riconosce anche codici con più di tre parti", async () => {
    const o = await commessa("DEMO-NORD-2025-047");
    const r = await service(`select private.tes_codici_in_causale($1,'Saldo demo nord 2025 047') v`, [company]);
    expect(r.rows[0].v[o]?.fonte).toBe("codice_commessa");
  });
  it.each(["ORD-2025-0010", "XORD-2025-001", "ORD-2025-001X"])("non confonde ORD-2025-001 con %s", async causale => {
    await commessa("ORD-2025-001");
    const r = await service(`select private.tes_codici_in_causale($1,$2) v`, [company, causale]);
    expect(r.rows[0].v).toEqual({});
  });
  it("segue il codice aggiornato senza copiarlo in codici aggiuntivi", async () => {
    const o = await commessa("O-0001");
    await service(`update orders set order_code='O-0002' where id=$1`, [o]);
    const r = await service(`select private.tes_codici_in_causale($1,'Saldo O-0001') vecchio, private.tes_codici_in_causale($1,'Saldo O-0002') nuovo, (select codici_committente from orders where id=$2) extra`, [company, o]);
    expect(r.rows[0].vecchio).toEqual({}); expect(r.rows[0].nuovo[o]?.codice).toBe("O-0002"); expect(r.rows[0].extra).toEqual([]);
  });
  it("esclude commesse di altre aziende e cancellate", async () => {
    await commessa("O-0001", other);
    const cancellata = await commessa("O-0001");
    await service(`update orders set deleted_at=now() where id=$1`, [cancellata]);
    expect((await service(`select private.tes_codici_in_causale($1,'Saldo O-0001') v`, [company])).rows[0].v).toEqual({});
    await expect(pg.query(`select private.tes_codici_in_causale($1,'Saldo O-0001')`, [other])).rejects.toThrow(/permission denied/);
  });
  it("con codice, cliente e importo coerenti propone il documento corretto come verificato", async () => {
    const o = await commessa("ORD-2025-001"), d = await fattura(o, "DOC-8101");
    const r = await classifica(await tx({ amount: 1000, type: "credit", desc: "Saldo ORD-2025-001", name: "Cliente Codice Srl" }));
    expect(r.esito).toBe("automatico");
    expect(r.candidati[0].righe[0].id).toBe(d);
    expect(JSON.stringify(r.candidati[0].motivi)).toContain("Codice commessa");
    expect((await service(`select count(*)::int n from bank_reconciliations`)).rows[0].n).toBe(0);
  });
  it("il solo codice non conferma automaticamente un incasso", async () => {
    const o = await commessa("O-0001"); await fattura(o, "DOC-8102");
    const r = await classifica(await tx({ amount: 1000, type: "credit", desc: "Saldo O-0001" }));
    expect(r.esito).toBe("proposta");
  });
  it("due commesse con lo stesso codice e importo richiedono una scelta", async () => {
    const a = await commessa("O-0001"), b = await commessa("O-0001");
    await fattura(a, "DOC-8103"); await fattura(b, "DOC-8104");
    const r = await classifica(await tx({ amount: 1000, type: "credit", desc: "Saldo O-0001", name: "Cliente Codice Srl" }));
    expect(r.esito).toBe("scelta"); expect(r.candidati).toHaveLength(2);
  });
  it("mantiene leggibili i riferimenti già salvati senza richiederli di nuovo", async () => {
    const o = await commessa("O-0001");
    await service(`update orders set codici_committente=ARRAY['MM311'] where id=$1`, [o]);
    const r = await service(`select private.tes_codici_in_causale($1,'Saldo O-0001 MM311') principale, private.tes_codici_in_causale($1,'Saldo MM311') precedente`, [company]);
    expect(r.rows[0].principale[o]?.fonte).toBe("codice_commessa"); expect(r.rows[0].precedente[o]?.codice).toBe("MM311");
  });
});

describe("Esiti della riconciliazione", () => {
  it("documento unico verificato: numero, anno e soggetto → automatico", async () => {
    const d = await doc({ numero: "FT-2026-0012", totale: 1000, cliente: "Alfa Costruzioni S.r.l." });
    const t = await tx({ amount: 1000, type: "credit", desc: "Saldo fattura 12/2026", name: "ALFA COSTRUZIONI SRL" });
    const r = await classifica(t);
    expect(r.esito).toBe("automatico");
    expect(r.natura).toBe("documento");
    expect(r.regola).toBe("R-DOC");
    expect(r.candidati).toHaveLength(1);
    expect(r.candidati[0].righe[0]).toMatchObject({ id: d, quota: 1000 });
    expect(r.motivi).toContain("Numero e anno del documento nella causale");
  });

  it("numero di un altro anno: conflitto, importo e nome non lo compensano", async () => {
    await doc({ numero: "FT-2026-0012", totale: 1000, cliente: "Alfa Costruzioni" });
    const t = await tx({ amount: 1000, type: "credit", desc: "fatt. 12/2025", name: "Alfa Costruzioni" });
    const r = await classifica(t);
    expect(r.esito).toBe("conflitto");
    expect(r.candidati).toEqual([]);
    expect(r.conflitti[0].motivi[0]).toMatch(/anno diverso/);
  });

  it("pagante diverso: conflitto finché il rapporto non è documentato", async () => {
    const d = await doc({ numero: "FT-2026-0077", totale: 500, cliente: "Mario Bianchi" });
    const t = await tx({ amount: 500, type: "credit", desc: "pagamento fattura 77/2026", name: "Immobiliare Verdi" });
    expect((await classifica(t)).esito).toBe("conflitto");
    await service(`insert into tesoreria_paganti_autorizzati(company_id,soggetto_nome,pagante_nome,prova) values($1,'Mario Bianchi','Immobiliare Verdi','Delega di pagamento del 01/11')`, [company]);
    const r = await classifica(t);
    expect(r.esito).toBe("automatico");
    expect(r.candidati[0].righe[0].id).toBe(d);
  });

  it("la data nella causale non è un numero di fattura; una banca non è un pagante", async () => {
    const d = await doc({ numero: "412", anno: 2026, totale: 3000, cliente: "Sigma Impianti Srl" });
    await doc({ numero: "26", anno: 2025, totale: 3000, cliente: "Altro Cliente" });
    await doc({ numero: "5", anno: 2024, totale: 3000, cliente: "Terzo Cliente" });
    const t = await tx({ amount: 3000, type: "credit", desc: "FATTURA N. 412/2026 DEL 26/05/2026", name: "DEUTSCHE BANK SPA" });
    const r = await classifica(t);
    expect(r.conflitti).toEqual([]);
    expect(r.esito).toBe("proposta");
    expect(r.candidati[0].righe[0].id).toBe(d);
  });

  it("acquisto con carta: da gestire, con il perché", async () => {
    const r = await classifica(await tx({ amount: 76.5, type: "debit", desc: "", name: "BRICOLAGE SRL" }));
    expect(r).toMatchObject({ esito: "da_gestire", natura: "spesa_carta" });
    expect(r.mancanti.join(" ")).toMatch(/ricevuta o la fattura/);
  });

  it("controparte con partite aperte ma nessun importo che torna: lo dice", async () => {
    await doc({ numero: "FT-2026-0201", totale: 900, cliente: "Ypsilon Srl" });
    const r = await classifica(await tx({ amount: 5000, type: "credit", desc: "bonifico", name: "YPSILON SRL" }));
    expect(r.esito).toBe("proposta"); // parziale non possibile (5.000 > 900): eccedenza da qualificare
    expect(r.natura).toBe("eccedenza");
    expect(r.differenza).toBe(4100);
  });

  it("due documenti uguali dello stesso soggetto: scelta motivata, non automatico", async () => {
    await doc({ numero: "FT-2026-0101", totale: 300, cliente: "Teta Srl" });
    await doc({ numero: "FT-2026-0102", totale: 300, cliente: "Teta Srl" });
    const r = await classifica(await tx({ amount: 300, type: "credit", desc: "bonifico", name: "TETA SRL" }));
    expect(r.esito).toBe("scelta");
    expect(r.candidati).toHaveLength(2);
  });

  it("pagamento cumulativo: due fatture dello stesso cliente che sommano esattamente", async () => {
    const a = await doc({ numero: "FT-2026-0021", totale: 400, cliente: "Gamma Spa" });
    const b = await doc({ numero: "FT-2026-0022", totale: 600, cliente: "Gamma Spa" });
    await doc({ numero: "FT-2026-0023", totale: 300, cliente: "Gamma Spa" });
    const r = await classifica(await tx({ amount: 1000, type: "credit", desc: "pagamento fatture", name: "GAMMA S.P.A." }));
    expect(r.esito).toBe("proposta");
    expect(r.natura).toBe("cumulativo");
    expect(r.candidati[0].righe.map((x: any) => x.id).sort()).toEqual([a, b].sort());
    expect(r.candidati[0].righe.reduce((s: number, x: any) => s + Number(x.quota), 0)).toBe(1000);
  });

  it("parziale, poi saldo: il secondo bonifico vede solo il residuo", async () => {
    const d = await doc({ numero: "FT-2026-0031", totale: 1000, cliente: "Delta Impianti" });
    const r1 = await classifica(await tx({ amount: 400, type: "credit", desc: "acconto fattura 31/2026", name: "Delta Impianti" }));
    expect(r1).toMatchObject({ esito: "proposta", natura: "parziale" });
    expect(r1.candidati[0].righe[0]).toMatchObject({ id: d, quota: 400 });
    await service(`update documenti_fiscali set importo_pagato=400 where id=$1`, [d]); // conferma del primo
    const r2 = await classifica(await tx({ amount: 600, type: "credit", desc: "saldo fattura 31/2026", name: "Delta Impianti" }));
    expect(r2.esito).toBe("automatico");
    expect(r2.candidati[0].righe[0]).toMatchObject({ id: d, residuo: 600, quota: 600 });
  });

  it("acconto prima della fattura: rata della commessa; fatturata la rata, si propone la fattura", async () => {
    const o = nid(), rata = nid();
    await service(`insert into orders(id,company_id,order_code,client_company) values($1,$2,'C-26-001','Epsilon Srl')`, [o, company]);
    await service(`insert into order_installments(id,order_id,label,amount) values($1,$2,'Acconto 30%',2000)`, [rata, o]);
    const t = await tx({ amount: 2000, type: "credit", desc: "acconto lavori", name: "EPSILON SRL" });
    const r = await classifica(t);
    expect(r).toMatchObject({ esito: "proposta", natura: "acconto", regola: "R-ACCONTO" });
    expect(r.candidati[0].righe[0]).toMatchObject({ tipo: "rata", id: rata });
    expect(r.commesse).toEqual([{ order_id: o, quota: 2000 }]);
    const d = await doc({ numero: "FT-2026-0050", totale: 2000, cliente: "Epsilon Srl" });
    await service(`update order_installments set documento_fiscale_id=$1 where id=$2`, [d, rata]);
    const r2 = await classifica(t);
    expect(r2.candidati.flatMap((c: any) => c.righe.map((x: any) => x.tipo))).not.toContain("rata");
    expect(r2.candidati[0].righe[0].id).toBe(d);
  });

  it("compensazione con nota di credito: 1.000 − 200 = 800", async () => {
    const f = await doc({ numero: "FT-2026-0060", totale: 1000, cliente: "Zeta Edile" });
    const nc = await doc({ numero: "NC-2026-0003", totale: 200, cliente: "Zeta Edile", tipo: "nota_credito" });
    const r = await classifica(await tx({ amount: 800, type: "credit", desc: "saldo al netto nota credito", name: "Zeta Edile" }));
    expect(r).toMatchObject({ esito: "proposta", natura: "compensazione_nc", regola: "R-NC" });
    const righe = r.candidati[0].righe;
    expect(righe.map((x: any) => x.id).sort()).toEqual([f, nc].sort());
    expect(righe.find((x: any) => x.id === nc).quota).toBe(-200);
  });

  it("commissione: 999,20 su 1.000 → differenza esposta; oltre 1 € è un parziale col resto aperto", async () => {
    await doc({ numero: "FT-2026-0041", totale: 1000, cliente: "Eta Serramenti" });
    const r = await classifica(await tx({ amount: 999.2, type: "credit", desc: "fattura 41/2026", name: "Eta Serramenti" }));
    expect(r).toMatchObject({ esito: "proposta", natura: "differenza", differenza: 0.8 });
    expect(r.candidati[0].righe[0].quota).toBe(999.2);
    const r2 = await classifica(await tx({ amount: 998.5, type: "credit", desc: "fattura 41/2026", name: "Eta Serramenti" }));
    expect(r2).toMatchObject({ esito: "proposta", natura: "parziale" });
    expect(r2.candidati[0].righe[0].quota).toBe(998.5);
  });

  it("giroconto: IBAN di un altro conto dell'azienda, gamba opposta → nessun costo né ricavo", async () => {
    const out = await tx({ amount: 5000, type: "debit", desc: "trasferimento", iban: IBAN_B, account: accA, date: "2026-11-10" });
    const inn = await tx({ amount: 5000, type: "credit", desc: "trasferimento", iban: IBAN_A, account: accB, date: "2026-11-11" });
    const r = await classifica(out);
    expect(r).toMatchObject({ esito: "automatico", natura: "giroconto", commesse: [] });
    expect(r.candidati[0].righe[0]).toMatchObject({ tipo: "movimento", id: inn });
  });

  it("l'IBAN di un conto di un'altra azienda non è un giroconto", async () => {
    const r = await classifica(await tx({ amount: 5000, type: "debit", desc: "bonifico", iban: "IT00X0000000000000000000001" }));
    expect(r.natura).not.toBe("giroconto");
  });

  it("F24: con la scadenza fiscale è automatico, senza resta da gestire; mai su commessa", async () => {
    const t = await tx({ amount: 1234.56, type: "debit", desc: "DELEGA F24 AGENZIA ENTRATE" });
    const vuoto = await classifica(t);
    expect(vuoto).toMatchObject({ esito: "da_gestire", natura: "f24" });
    expect(vuoto.mancanti[0]).toMatch(/scadenza fiscale/);
    const s = await scad({ amount: 1234.56, desc: "F24 IVA ottobre", tipo: "scadenza_fiscale", order: id(999) });
    const r = await classifica(t);
    expect(r).toMatchObject({ esito: "automatico", natura: "f24", commesse: [] });
    expect(r.candidati[0].righe[0].id).toBe(s);
  });

  it("storno: un accredito che restituisce un addebito non è un ricavo", async () => {
    const orig = await tx({ amount: 500, type: "debit", desc: "bonifico", name: "Kappa Srl", iban: "IT11K0000000000000000000099", date: "2026-11-01" });
    const r = await classifica(await tx({ amount: 500, type: "credit", desc: "storno bonifico", name: "Kappa Srl", iban: "IT11K0000000000000000000099", date: "2026-11-10" }));
    expect(r).toMatchObject({ esito: "proposta", natura: "storno" });
    expect(r.candidati[0].righe[0].id).toBe(orig);
  });

  it("spesa bancaria senza documento: da gestire con la natura suggerita", async () => {
    const r = await classifica(await tx({ amount: 12.5, type: "debit", desc: "Canone mensile conto" }));
    expect(r).toMatchObject({ esito: "da_gestire", natura: "spesa_bancaria" });
  });

  it("solo l'importo non basta: da gestire, con il candidato possibile", async () => {
    await doc({ numero: "FT-2026-0090", totale: 777, cliente: "Iota Snc" });
    const r = await classifica(await tx({ amount: 777, type: "credit", desc: "bonifico", name: "Qualcuno" }));
    expect(r.esito).toBe("da_gestire");
    expect(r.candidati[0].forza).toBe("debole");
  });

  it("IBAN verificato di un altro fornitore blocca la scadenza di questo", async () => {
    const s1 = await supplier("Lambda Srl");
    const s2 = await supplier("Mu Srl");
    await service(`insert into fornitori_iban_storico(company_id,fornitore_id,iban,confermato) values($1,$2,$3,true)`, [company, s2, "IT22M0000000000000000000022"]);
    await scad({ amount: 300, supplier: s1, desc: "Fattura 15 Lambda" });
    const r = await classifica(await tx({ amount: 300, type: "debit", desc: "pagamento Lambda fattura 15", name: "Lambda Srl", iban: "IT22M0000000000000000000022" }));
    expect(r.esito).toBe("conflitto");
    expect(r.conflitti[0].motivi).toContain("IBAN verificato di un altro fornitore");
  });

  it("ripartizione su più commesse dalle allocazioni della fattura", async () => {
    const o1 = nid(), o2 = nid();
    const d = await doc({ numero: "FT-2026-0070", totale: 1000, cliente: "Nu Costruzioni" });
    await service(`insert into fattura_ordine(company_id,fattura_id,ordine_id,importo_associato) values($1,$2,$3,400),($1,$2,$4,600)`, [company, d, o1, o2]);
    const t = await tx({ amount: 1000, type: "credit", desc: "fattura 70/2026", name: "Nu Costruzioni" });
    const r = await classifica(t);
    expect(r.commesse).toEqual([{ order_id: o1, quota: 400 }, { order_id: o2, quota: 600 }].sort((a, b) => a.order_id.localeCompare(b.order_id)));
    expect(r.ripartizione_da_completare).toBe(false);
    await service(`update fattura_ordine set importo_associato=null where fattura_id=$1`, [d]);
    const r2 = await classifica(t);
    expect(r2.ripartizione_da_completare).toBe(true);
    expect(r2.commesse).toEqual([]);
  });

  it("abbinamento annullato: la stessa coppia non si ripropone", async () => {
    const d = await doc({ numero: "FT-2026-0012", totale: 1000, cliente: "Alfa Costruzioni" });
    const t = await tx({ amount: 1000, type: "credit", desc: "Saldo fattura 12/2026", name: "Alfa Costruzioni" });
    await service(`insert into bank_reconciliations(company_id,transaction_id,documento_id,matched_amount,unmatched_at,unmatch_reason) values($1,$2,$3,1000,now(),'abbinamento errato')`, [company, t, d]);
    const r = await classifica(t);
    expect(r.candidati.flatMap((c: any) => c.righe.map((x: any) => x.id))).not.toContain(d);
  });

  it("isolamento: documenti di un'altra azienda non compaiono, e senza permesso non si legge", async () => {
    await doc({ numero: "FT-2026-0012", totale: 1000, cliente: "Alfa Costruzioni", company: other });
    const t = await tx({ amount: 1000, type: "credit", desc: "Saldo fattura 12/2026", name: "Alfa Costruzioni" });
    expect((await classifica(t)).candidati).toEqual([]);
    const altro = await tx({ amount: 1, type: "credit", company: other, account: accOther });
    await expect(rpc("tesoreria_classifica_movimento", [other, altro])).rejects.toThrow(/permesso/);
    await expect(rpc("tesoreria_classifica_movimento", [company, altro])).rejects.toThrow(/non disponibile/);
    await expect(pg.query(`select * from tesoreria_esiti`)).rejects.toThrow(/permission denied/);
  });

  it("classificare non scrive denaro: documenti, scadenze e movimenti restano uguali", async () => {
    await doc({ numero: "FT-2026-0012", totale: 1000, cliente: "Alfa Costruzioni" });
    await scad({ amount: 50, desc: "Fattura 9" });
    await tx({ amount: 1000, type: "credit", desc: "Saldo fattura 12/2026", name: "Alfa Costruzioni" });
    const foto = async () => JSON.stringify((await service(`select (select json_agg(d order by id) from documenti_fiscali d) a,(select json_agg(s order by id) from scadenze s) b,(select json_agg(t order by id) from bank_transactions t) c,(select count(*) from bank_reconciliations) n,(select count(*) from company_costs) k`)).rows);
    const prima = await foto();
    await rpc("tesoreria_classifica_movimenti", [company, 100, false]);
    expect(await foto()).toBe(prima);
  });
});

describe("Registro degli esiti: retry, simultaneità, prove", () => {
  it("anteprima non scrive; retry e chiamate simultanee non duplicano storia", async () => {
    await doc({ numero: "FT-2026-0012", totale: 1000, cliente: "Alfa Costruzioni" });
    const t = await tx({ amount: 1000, type: "credit", desc: "Saldo fattura 12/2026", name: "Alfa Costruzioni" });
    const prev = await rpc("tesoreria_classifica_movimenti", [company, 100, true]);
    expect(prev).toMatchObject({ analizzati: 1, cambiati: 1, anteprima: true, per_esito: { automatico: 1 } });
    expect((await service(`select count(*)::int n from tesoreria_esiti`)).rows[0].n).toBe(0);
    await Promise.all([rpc("tesoreria_classifica_movimenti", [company, 100, false]), rpc("tesoreria_classifica_movimenti", [company, 100, false])]);
    const again = await rpc("tesoreria_classifica_movimenti", [company, 100, false]);
    expect(again.cambiati).toBe(0);
    expect((await service(`select count(*)::int n from tesoreria_esiti_storia where transaction_id=$1`, [t])).rows[0].n).toBe(1);
    const letto = await rpc("tesoreria_esito_movimento", [company, t]);
    expect(letto).toMatchObject({ esito: "automatico", natura: "documento" });
    expect(letto.storia).toHaveLength(1);
  });

  it("la quota confermata eredita regola e prove dalla proposta", async () => {
    const d = await doc({ numero: "FT-2026-0012", totale: 1000, cliente: "Alfa Costruzioni" });
    const t = await tx({ amount: 1000, type: "credit", desc: "Saldo fattura 12/2026", name: "Alfa Costruzioni" });
    await rpc("tesoreria_classifica_movimenti", [company, 100, false]);
    const r = await service(`insert into bank_reconciliations(company_id,transaction_id,documento_id,matched_amount) values($1,$2,$3,1000) returning regola,prove`, [company, t, d]);
    expect(r.rows[0].regola).toBe("R-DOC/v1");
    expect(r.rows[0].prove).toMatchObject({ esito: "automatico", forza: "forte" });
    // a movimento chiuso, la classificazione dice «già riconciliato»
    expect((await classifica(t)).natura).toBe("gia_riconciliato");
  });
});

describe("Controllo di gestione: niente doppi conteggi", () => {
  it("un'uscita che salda un debito registrato non crea un costo nuovo, salvo proposta scartata", async () => {
    const s = await supplier("Omicron Srl", "IT33O0000000000000000000033");
    await service(`insert into fornitori_iban_storico(company_id,fornitore_id,iban,confermato) values($1,$2,'IT33O0000000000000000000033',true)`, [company, s]);
    await scad({ amount: 300, supplier: s, desc: "Fattura 88 Omicron" });
    const t = await tx({ amount: 300, type: "debit", desc: "bonifico", name: "Omicron Srl", iban: "IT33O0000000000000000000033" });
    const ins = () => service(`insert into company_costs(id,company_id,name,amount,senza_fattura,notes) values($1,$2,'Spesa',300,true,$3)`, [nid(), company, `[BANCA:${t}]`]);
    await expect(ins()).rejects.toThrow(/salda un debito già registrato/);
    await rpc("tesoreria_classifica_movimenti", [company, 100, false]);
    await rpc("tesoreria_scarta_esito", [company, t, "È un'altra spesa, non la fattura 88"]);
    await expect(ins()).resolves.toBeTruthy();
    const storia = await rpc("tesoreria_esito_movimento", [company, t]);
    expect(storia.storia.map((x: any) => x.evento)).toEqual(["scartato", "calcolo"]);
  });

  it("guardia: con il numero in causale blocca; solo fornitore e importo passa e il controllo lo segnala", async () => {
    const s = await supplier("Phi Ponteggi");
    await scad({ amount: 450, supplier: s, desc: "Fattura 123 Phi" });
    const t1 = await tx({ amount: 450, type: "debit", desc: "saldo fattura 123", name: "Phi Ponteggi" });
    const ins = (t: string) => service(`insert into company_costs(id,company_id,name,amount,supplier_id,senza_fattura,notes) values($1,$2,'Spesa',450,$3,true,$4)`, [nid(), company, s, `[BANCA:${t}]`]);
    await expect(ins(t1)).rejects.toThrow(/salda un debito già registrato/);
    const t2 = await tx({ amount: 450, type: "debit", desc: "noleggio extra", name: "Phi Ponteggi" });
    await expect(ins(t2)).resolves.toBeTruthy();
    const doppi = await rpc<any[]>("cdg_controllo_doppi", [company]);
    expect(doppi.map((x) => x.controllo)).toContain("spesa_da_banca_su_debito_aperto");
  });

  it("un fornitore che si chiama «Intesa» non è una banca", async () => {
    await doc({ numero: "FT-2026-0301", totale: 1200, cliente: "Intesa Costruzioni Srl" });
    const r = await classifica(await tx({ amount: 1200, type: "credit", desc: "saldo fattura 301/2026", name: "INTESA COSTRUZIONI SRL" }));
    expect(r.esito).toBe("automatico");
  });

  it("la fattura sostituisce la previsione: 1.000 previsti + 800 reali = 1.000 di cassa", async () => {
    await service(`insert into company_governance_settings values($1,true)`, [company]);
    const s = await supplier("Pi Forniture");
    const o = nid();
    const p = await scad({ amount: 1000, supplier: s, desc: "Previsione forniture", previsionale: true, order: o });
    const real = await scad({ amount: 800, supplier: s, desc: "Fattura 5 Pi", order: o });
    let row = (await service(`select amount,status from scadenze where id=$1`, [p])).rows[0];
    expect([Number(row.amount), row.status]).toEqual([200, "da_pagare"]);
    const cassa = (await service(`select sum(amount-paid_amount)::numeric v from scadenze where status in('da_pagare','parziale')`)).rows[0].v;
    expect(Number(cassa)).toBe(1000);
    // retry esplicito: nessun secondo taglio
    expect(await rpc("tesoreria_sostituisci_previsione", [company, p, real])).toMatchObject({ gia_fatto: true });
    const sid = (await service(`select id from scadenze_sostituzioni where previsione_id=$1`, [p])).rows[0].id;
    await rpc("tesoreria_annulla_sostituzione", [company, sid]);
    row = (await service(`select amount,status from scadenze where id=$1`, [p])).rows[0];
    expect([Number(row.amount), row.status]).toEqual([1000, "da_pagare"]);
    // una fattura più grande della previsione la chiude intera
    await scad({ amount: 1200, supplier: s, desc: "Fattura 6 Pi", order: o });
    row = (await service(`select amount,status from scadenze where id=$1`, [p])).rows[0];
    expect(row.status).toBe("annullata");
  });

  it("due previsioni candidate: nessuna scelta automatica, il controllo la segnala", async () => {
    const s = await supplier("Rho Noleggi");
    await scad({ amount: 500, supplier: s, desc: "Prev 1", previsionale: true });
    await scad({ amount: 500, supplier: s, desc: "Prev 2", previsionale: true });
    await scad({ amount: 500, supplier: s, desc: "Fattura 7 Rho" });
    const doppi = await rpc<any[]>("cdg_controllo_doppi", [company]);
    expect(doppi.filter((x) => x.controllo === "previsione_non_sostituita")).toHaveLength(2);
  });

  it("controlli: quote oltre il movimento, spesa da banca su debito aperto, ripartizioni non al 100%", async () => {
    const d = await doc({ numero: "FT-2026-0012", totale: 1000, cliente: "Alfa" });
    const t = await tx({ amount: 1000, type: "credit", desc: "x" });
    await service(`insert into bank_reconciliations(company_id,transaction_id,documento_id,matched_amount,regola) values($1,$2,$3,700,'manuale'),($1,$2,$3,400,'manuale')`, [company, t, d]);
    const s = await supplier("Sigma");
    await scad({ amount: 90, supplier: s, desc: "Fattura 3 Sigma" });
    await service(`insert into company_costs(id,company_id,name,amount,supplier_id,senza_fattura,notes) values($1,$2,'Spesa vecchia',90,$3,true,$4)`, [nid(), company, s, `[BANCA:${id(4242)}]`]);
    await service(`insert into company_costs(id,company_id,name,amount,allocations) values($1,$2,'Ripartito',100,'[{"order_id":"${id(77)}","pct":60}]')`, [nid(), company]);
    const tipi = (await rpc<any[]>("cdg_controllo_doppi", [company])).map((x) => x.controllo).sort();
    expect(tipi).toEqual(["allocazioni_non_100", "movimento_oltre_importo", "spesa_da_banca_su_debito_aperto"]);
  });
});

describe("Conferma automatica con l'interruttore comune", () => {
  const delegato = id(9);
  // La conferma di un singolo esito, come la farà il giro quando l'interruttore comune è acceso:
  // per conto della persona indicata, con i suoi permessi.
  const conferma = async (t: string) => {
    await pg.exec(`reset role;select set_config('test.role','service_role',false);begin;
      select set_config('request.jwt.claim.sub','${delegato}',true);select set_config('request.jwt.claim.role','authenticated',true);`);
    try {
      const v = (await pg.query<any>(`select private.tes_conferma_una($1,$2,array['documento','giroconto']) v`, [company, t])).rows[0].v;
      await pg.exec(`commit;`);
      return v;
    } catch (e) {
      await pg.exec(`rollback;`);
      throw e;
    } finally {
      await pg.exec(`select set_config('test.role','authenticated',false);set role authenticated;`);
    }
  };

  const titolare = id(8);
  const interruttore = async (acceso: boolean) => {
    await service(`update companies set titolare_user_id=$2 where id=$1`, [company, titolare]);
    await service(`insert into company_governance_settings values($1,$2) on conflict(company_id) do update set collegamento_automatico=excluded.collegamento_automatico`, [company, acceso]);
  };
  const giroDalCron = async () => (await service(`select public.tesoreria_conferma_automatica($1,50) v`, [company])).rows[0].v;

  it("interruttore comune spento: il giro non conferma, l'esito resta una proposta", async () => {
    await doc({ numero: "FT-2026-0012", totale: 1000, cliente: "Alfa Costruzioni" });
    await tx({ amount: 1000, type: "credit", desc: "Saldo fattura 12/2026", name: "Alfa Costruzioni" });
    await rpc("tesoreria_classifica_movimenti", [company, 100, false]);
    expect(await giroDalCron()).toMatchObject({ attiva: false, confermati: [] });
    await interruttore(false);
    expect(await rpc("tesoreria_conferma_automatica", [company, 50])).toMatchObject({ attiva: false });
    expect((await service(`select count(*)::int n from bank_reconciliations`)).rows[0].n).toBe(0);
  });

  it("acceso, dal cron: conferma a nome del titolare; lanciato da una persona: a nome suo", async () => {
    await doc({ numero: "FT-2026-0012", totale: 1000, cliente: "Alfa Costruzioni" });
    const t1 = await tx({ amount: 1000, type: "credit", desc: "Saldo fattura 12/2026", name: "Alfa Costruzioni" });
    await rpc("tesoreria_classifica_movimenti", [company, 100, false]);
    await interruttore(true);
    const r = await giroDalCron();
    expect(r).toMatchObject({ attiva: true, per_conto_di: titolare, errori: [] });
    expect(r.confermati).toEqual([{ transaction_id: t1, natura: "documento", importo: 1000 }]);
    expect((await service(`select matched_by,match_type from bank_reconciliations where transaction_id=$1`, [t1])).rows).toEqual([{ matched_by: titolare, match_type: "auto" }]);
    await doc({ numero: "FT-2026-0013", totale: 500, cliente: "Beta Impianti" });
    const t2 = await tx({ amount: 500, type: "credit", desc: "Saldo fattura 13/2026", name: "Beta Impianti" });
    await rpc("tesoreria_classifica_movimenti", [company, 100, false]);
    const r2 = await rpc("tesoreria_conferma_automatica", [company, 50]);
    expect(r2.per_conto_di).toBe(user);
    expect((await service(`select matched_by from bank_reconciliations where transaction_id=$1`, [t2])).rows[0].matched_by).toBe(user);
  });

  it("spento: conferma con un clic, a nome di chi clicca, non marcata automatica", async () => {
    await doc({ numero: "FT-2026-0012", totale: 1000, cliente: "Alfa Costruzioni" });
    const t = await tx({ amount: 1000, type: "credit", desc: "Saldo fattura 12/2026", name: "Alfa Costruzioni" });
    const parz = await tx({ amount: 300, type: "credit", desc: "acconto", name: "Alfa Costruzioni" });
    await rpc("tesoreria_classifica_movimenti", [company, 100, false]);
    expect(await rpc("tesoreria_conferma_esito", [company, t])).toMatchObject({ natura: "documento", importo: 1000 });
    expect((await service(`select matched_by,match_type from bank_reconciliations where transaction_id=$1`, [t])).rows).toEqual([{ matched_by: user, match_type: "manual" }]);
    expect((await rpc("tesoreria_esito_movimento", [company, t])).storia.map((x: any) => x.evento)).toContain("confermato_clic");
    await expect(rpc("tesoreria_conferma_esito", [company, parz])).rejects.toThrow(/unico e verificato/);
  });

  it("acceso ma il titolare non può riconciliare: il cron si ferma e lo dice", async () => {
    await doc({ numero: "FT-2026-0012", totale: 1000, cliente: "Alfa Costruzioni" });
    await tx({ amount: 1000, type: "credit", desc: "Saldo fattura 12/2026", name: "Alfa Costruzioni" });
    await rpc("tesoreria_classifica_movimenti", [company, 100, false]);
    await interruttore(true);
    await service(`update test_permissions set write=false where company_id=$1`, [company]);
    expect((await giroDalCron()).fermata).toMatch(/permesso/);
    expect((await service(`select count(*)::int n from bank_reconciliations`)).rows[0].n).toBe(0);
  });

  it("conferma l'unico verificato per conto del delegato, una volta sola; non un parziale", async () => {
    const d = await doc({ numero: "FT-2026-0012", totale: 1000, cliente: "Alfa Costruzioni" });
    const t = await tx({ amount: 1000, type: "credit", desc: "Saldo fattura 12/2026", name: "Alfa Costruzioni" });
    const parz = await tx({ amount: 300, type: "credit", desc: "acconto", name: "Alfa Costruzioni" });
    await rpc("tesoreria_classifica_movimenti", [company, 100, false]);
    expect(await conferma(t)).toEqual({ transaction_id: t, natura: "documento", importo: 1000 });
    expect(await conferma(parz)).toBeNull();
    const q = (await service(`select matched_by,match_type,regola,matched_amount::numeric a from bank_reconciliations where transaction_id=$1`, [t])).rows;
    expect(q).toEqual([{ matched_by: delegato, match_type: "auto", regola: "R-DOC/v1", a: "1000.00" }]);
    expect(Number((await service(`select importo_pagato from documenti_fiscali where id=$1`, [d])).rows[0].importo_pagato)).toBe(1000);
    const storia = await rpc("tesoreria_esito_movimento", [company, t]);
    expect(storia.storia.map((x: any) => x.evento)).toContain("confermato_auto");
    expect(await conferma(t)).toBeNull(); // retry: già riconciliato
    expect((await service(`select count(*)::int n from bank_reconciliations`)).rows[0].n).toBe(1);
  });

  it("un esito scartato non si conferma", async () => {
    await doc({ numero: "FT-2026-0012", totale: 1000, cliente: "Alfa Costruzioni" });
    const t = await tx({ amount: 1000, type: "credit", desc: "Saldo fattura 12/2026", name: "Alfa Costruzioni" });
    await rpc("tesoreria_classifica_movimenti", [company, 100, false]);
    await rpc("tesoreria_scarta_esito", [company, t, "Non è questa fattura"]);
    expect(await conferma(t)).toBeNull();
  });

  it("giroconto: chiude le due gambe senza costi né ricavi", async () => {
    const out = await tx({ amount: 5000, type: "debit", desc: "trasferimento", iban: IBAN_B, account: accA, date: "2026-11-10" });
    const inn = await tx({ amount: 5000, type: "credit", desc: "trasferimento", iban: IBAN_A, account: accB, date: "2026-11-11" });
    await rpc("tesoreria_classifica_movimenti", [company, 100, false]);
    expect(await conferma(out)).toMatchObject({ natura: "giroconto" });
    expect(await conferma(inn)).toBeNull();
    const righe = (await service(`select chiuso_senza_documento c,category from bank_transactions where id in($1,$2)`, [out, inn])).rows;
    expect(righe.every((x: any) => x.c === "nessun_costo" && x.category === "Giroconto")).toBe(true);
    expect((await service(`select count(*)::int n from company_costs`)).rows[0].n).toBe(0);
  });

  it("senza il permesso del delegato la conferma non passa", async () => {
    await doc({ numero: "FT-2026-0012", totale: 1000, cliente: "Alfa Costruzioni" });
    const t = await tx({ amount: 1000, type: "credit", desc: "Saldo fattura 12/2026", name: "Alfa Costruzioni" });
    await rpc("tesoreria_classifica_movimenti", [company, 100, false]);
    await service(`update test_permissions set write=false where company_id=$1`, [company]);
    await expect(conferma(t)).rejects.toThrow(/permesso/);
    expect((await service(`select count(*)::int n from bank_reconciliations`)).rows[0].n).toBe(0);
  });
});

describe("Traccia comune e riga delle Automazioni", () => {
  it("la conferma con un clic finisce nella traccia comune, con prove a ruoli; lo stato lo racconta", async () => {
    const d = await doc({ numero: "FT-2026-0012", totale: 1000, cliente: "Alfa Costruzioni" });
    const t = await tx({ amount: 1000, type: "credit", desc: "Saldo fattura 12/2026", name: "Alfa Costruzioni" });
    await rpc("tesoreria_classifica_movimenti", [company, 100, false]);
    expect(await rpc("tesoreria_stato_automatismo", [company])).toMatchObject({ in_attesa: 1, ultima_conferma_il: null });
    await rpc("tesoreria_conferma_esito", [company, t]);
    const tr = (await service(`select da_tipo,da_id,a_tipo,a_id,regola,esito,importo::numeric i,prove from test_traccia`)).rows;
    expect(tr).toHaveLength(1);
    expect(tr[0]).toMatchObject({ da_tipo: "movimento_banca", da_id: t, a_tipo: "documento_fiscale", a_id: d, regola: "tesoreria:R-DOC", esito: "manuale", i: "1000.00" });
    expect(tr[0].prove.find((p: any) => p.campo === "numero_documento")).toMatchObject({ ruolo: "identifica", esito: "uguale" });
    expect(tr[0].prove.find((p: any) => p.campo === "importo")).toMatchObject({ ruolo: "conferma" });
    expect(await rpc("tesoreria_stato_automatismo", [company])).toMatchObject({ in_attesa: 0, ultima_conferma: "confermato_clic" });
  });

  it("se la traccia rifiuta (permesso acquisti), l'incasso resta registrato e lo si annota", async () => {
    await doc({ numero: "FT-2026-0012", totale: 1000, cliente: "Alfa Costruzioni" });
    const t = await tx({ amount: 1000, type: "credit", desc: "Saldo fattura 12/2026", name: "Alfa Costruzioni" });
    await rpc("tesoreria_classifica_movimenti", [company, 100, false]);
    await pg.exec(`select set_config('test.traccia_rifiuta','true',false)`);
    try {
      await rpc("tesoreria_conferma_esito", [company, t]);
    } finally {
      await pg.exec(`select set_config('test.traccia_rifiuta','',false)`);
    }
    expect((await service(`select count(*)::int n from bank_reconciliations where transaction_id=$1`, [t])).rows[0].n).toBe(1);
    expect((await service(`select count(*)::int n from test_traccia`)).rows[0].n).toBe(0);
    const ev = (await service(`select risultato->'traccia' tr from tesoreria_esiti_storia where transaction_id=$1 and evento='confermato_clic'`, [t])).rows[0].tr;
    expect(ev[0].non_registrato).toMatch(/permesso/);
  });

  it("chi non vede la tesoreria riceve null, non un errore", async () => {
    await service(`delete from test_permissions where company_id=$1`, [company]);
    expect(await rpc("tesoreria_stato_automatismo", [company])).toBeNull();
  });
});

describe("IBAN verificati dei clienti e pagante terzo", () => {
  const IBAN_C = "IT44C0000000000000000000044";
  it("l'IBAN si conferma solo su un incasso già collegato; poi identifica il cliente anche senza nome", async () => {
    const d1 = await doc({ numero: "FT-2026-0401", totale: 700, cliente: "Omega Srl", piva: "IT01234567890" });
    const t1 = await tx({ amount: 700, type: "credit", desc: "bonifico", name: "OMEGA", iban: IBAN_C });
    await expect(rpc("tesoreria_ricorda_iban_cliente", [company, t1, d1])).rejects.toThrow(/Prima collega/);
    await service(`insert into bank_reconciliations(company_id,transaction_id,documento_id,matched_amount,regola) values($1,$2,$3,700,'manuale')`, [company, t1, d1]);
    expect(await rpc("tesoreria_ricorda_iban_cliente", [company, t1, d1])).toMatchObject({ cliente: "Omega Srl", iban: IBAN_C });
    // retry: nessun doppione
    await rpc("tesoreria_ricorda_iban_cliente", [company, t1, d1]);
    expect((await service(`select count(*)::int n from tesoreria_iban_verificati`)).rows[0].n).toBe(1);
    const d2 = await doc({ numero: "FT-2026-0402", totale: 450, cliente: "Omega Srl", piva: "01234567890" });
    const r = await classifica(await tx({ amount: 450, type: "credit", desc: "pagamento", iban: IBAN_C }));
    expect(r.esito).toBe("automatico");
    expect(r.candidati[0].righe[0].id).toBe(d2);
    expect(r.motivi).toContain("IBAN verificato della controparte");
  });

  it("IBAN verificato per un altro cliente: conflitto, anche con numero e nome giusti", async () => {
    const d1 = await doc({ numero: "FT-2026-0401", totale: 700, cliente: "Omega Srl", piva: "01234567890" });
    const t1 = await tx({ amount: 700, type: "credit", desc: "bonifico", name: "Omega", iban: IBAN_C });
    await service(`insert into bank_reconciliations(company_id,transaction_id,documento_id,matched_amount,regola) values($1,$2,$3,700,'manuale')`, [company, t1, d1]);
    await rpc("tesoreria_ricorda_iban_cliente", [company, t1, d1]);
    await service(`update documenti_fiscali set importo_pagato=700 where id=$1`, [d1]); // come la conferma vera
    await doc({ numero: "FT-2026-0500", totale: 300, cliente: "Psi Impianti", piva: "09876543210" });
    const r = await classifica(await tx({ amount: 300, type: "credit", desc: "fattura 500/2026", name: "Psi Impianti", iban: IBAN_C }));
    expect(r.esito).toBe("conflitto");
    expect(r.conflitti[0].motivi).toContain("IBAN verificato di un altro cliente");
    const elenco = await rpc("tesoreria_riferimenti_verificati", [company]);
    await rpc("tesoreria_revoca_iban_cliente", [company, elenco.iban_clienti[0].id]);
    expect((await classifica((await service(`select id from bank_transactions where amount=300`)).rows[0].id)).esito).toBe("automatico");
  });

  it("il rapporto col pagante terzo si registra con la prova e si revoca", async () => {
    await doc({ numero: "FT-2026-0077", totale: 500, cliente: "Mario Bianchi" });
    const t = await tx({ amount: 500, type: "credit", desc: "pagamento fattura 77/2026", name: "Immobiliare Verdi" });
    await expect(rpc("tesoreria_registra_pagante", [company, "Mario Bianchi", "Immobiliare Verdi", null, "", null])).rejects.toThrow(/prova/);
    const id1 = await rpc("tesoreria_registra_pagante", [company, "Mario Bianchi", "Immobiliare Verdi", null, "Delega firmata il 01/11", null]);
    expect((await classifica(t)).esito).toBe("automatico");
    await rpc("tesoreria_revoca_pagante", [company, id1]);
    expect((await classifica(t)).esito).toBe("conflitto");
  });
});

describe("Note di credito ricevute e F24 su più scadenze", () => {
  it("fattura del fornitore 1.000 − nota ricevuta 200 = bonifico 800: compensazione; collegata la nota, niente doppio sconto", async () => {
    const f = await supplier("Tau Laterizi");
    const sc = await scad({ amount: 1000, supplier: f, desc: "Fattura 10 Tau" });
    const nc = nid();
    await service(`insert into fatture_ricevute values($1,$2,$3,'TD04','NC-3','2026-11-05',200,'registrata','Tau Laterizi')`, [nc, company, f]);
    const t = await tx({ amount: 800, type: "debit", desc: "saldo al netto della nota", name: "Tau Laterizi" });
    const r = await classifica(t);
    expect(r).toMatchObject({ esito: "proposta", natura: "compensazione_nc", regola: "R-NC" });
    const righe = r.candidati[0].righe;
    expect(righe.find((x: any) => x.id === sc).quota).toBe(1000);
    expect(righe.find((x: any) => x.id === nc)).toMatchObject({ tipo: "nota_ricevuta", quota: -200 });
    // la nota collegata riduce la rata (nota_credito_collega): poi il bonifico è il residuo esatto, la nota non conta più
    await service(`insert into note_credito_storni(company_id,nota_id) values($1,$2)`, [company, nc]);
    await service(`update scadenze set amount=800 where id=$1`, [sc]);
    const r2 = await classifica(t);
    expect(r2.natura).toBe("documento");
    expect(r2.candidati[0].righe).toHaveLength(1);
    expect(r2.candidati[0].righe[0]).toMatchObject({ id: sc, quota: 800 });
  });

  it("F24 di 1.500 = IVA 1.000 + ritenute 500: proposta con due componenti, nessuna commessa", async () => {
    const a = await scad({ amount: 1000, desc: "F24 IVA ottobre", tipo: "scadenza_fiscale", order: id(998) });
    const b = await scad({ amount: 500, desc: "F24 ritenute ottobre", tipo: "scadenza_fiscale" });
    await scad({ amount: 700, desc: "F24 INPS ottobre", tipo: "scadenza_fiscale" });
    const r = await classifica(await tx({ amount: 1500, type: "debit", desc: "DELEGA F24" }));
    expect(r).toMatchObject({ esito: "proposta", natura: "f24", commesse: [] });
    expect(r.candidati[0].righe.map((x: any) => x.id).sort()).toEqual([a, b].sort());
  });
});

describe("Fatture importate: conferma e gestionale esterno", () => {
  it("l'incasso certo di una fattura importata si conferma e porta le «esterne» da allineare", async () => {
    const inv = nid();
    await service(`insert into invoices(id,company_id,invoice_number,total,client_name,external_provider) values($1,$2,'FT-2026-0901',1200,'Kappa Costruzioni','fattureincloud')`, [inv, company]);
    const t = await tx({ amount: 1200, type: "credit", desc: "saldo fattura 901/2026", name: "Kappa Costruzioni" });
    await rpc("tesoreria_classifica_movimenti", [company, 100, false]);
    const r = await rpc("tesoreria_conferma_esito", [company, t]);
    expect(r).toMatchObject({ natura: "documento", importo: 1200 });
    expect(r.esterne).toEqual([expect.objectContaining({ invoice_id: inv, provider: "fattureincloud", allinea: true })]);
    expect(Number((await service(`select paid_amount from invoices where id=$1`, [inv])).rows[0].paid_amount)).toBe(1200);
    expect((await service(`select a_tipo from test_traccia`)).rows).toEqual([{ a_tipo: "fattura_emessa" }]);
    // retry: già riconciliato, nessuna seconda quota
    await expect(rpc("tesoreria_conferma_esito", [company, t])).rejects.toThrow(/unico e verificato/);
    expect((await service(`select count(*)::int n from bank_reconciliations where transaction_id=$1`, [t])).rows[0].n).toBe(1);
  });
});

describe("Controllo di gestione: ordine, commessa e calendari", () => {
  it("fattura su un ordine col costo diretto sulla commessa; scadenza e rata sullo stesso costo", async () => {
    const cc = nid(), fr = nid(), cc2 = nid();
    await service(`insert into company_costs(id,company_id,name,amount,order_id) values($1,$2,'Materiale',500,$3)`, [cc, company, id(55)]);
    await service(`insert into fatture_ricevute(id,company_id,tipo_documento,numero_fattura,totale_documento,stato,company_cost_id) values($1,$2,'TD01','F-77',610,'contabilizzata',$3)`, [fr, company, cc]);
    await service(`insert into fattura_ricevuta_ordini values($1,$2,$3,500)`, [company, fr, id(56)]);
    await service(`insert into company_costs(id,company_id,name,amount) values($1,$2,'Noleggio',300)`, [cc2, company]);
    await service(`insert into scadenze(id,company_id,cost_id,description,direction,amount) values($1,$2,$3,'Noleggio','uscita',300)`, [nid(), company, cc2]);
    await service(`insert into rate_fornitori(company_id,company_cost_id,importo) values($1,$2,300)`, [company, cc2]);
    const doppi = await rpc<any[]>("cdg_controllo_doppi", [company]);
    expect(doppi.find((x) => x.controllo === "fattura_su_ordine_e_su_commessa")).toMatchObject({ ids: [fr, cc] });
    expect(doppi.find((x) => x.controllo === "scadenza_e_rata_sullo_stesso_costo")).toMatchObject({ ids: [cc2], importo: 300 });
    // collegato il costo all'ordine, il primo controllo tace
    await service(`update company_costs set purchase_order_id=$2 where id=$1`, [cc, id(56)]);
    expect((await rpc<any[]>("cdg_controllo_doppi", [company])).map((x) => x.controllo)).not.toContain("fattura_su_ordine_e_su_commessa");
  });
});

describe("Incassi oltre il totale", () => {
  it("sotto 1 € è arrotondamento; incassato il lordo lo dice", async () => {
    const a = await doc({ numero: "FT-2026-0601", totale: 1000, cliente: "A", pagato: 1000.5 });
    const b = await doc({ numero: "FT-2026-0602", totale: 1000, cliente: "B", pagato: 1220 });
    await service(`update documenti_fiscali set totale_documento=1220 where id=$1`, [b]);
    const c = await doc({ numero: "FT-2026-0603", totale: 1000, cliente: "C", pagato: 1500 });
    await service(`update documenti_fiscali set totale_documento=1000 where id=$1`, [c]);
    const oltre = (await rpc<any[]>("cdg_controllo_doppi", [company])).filter((x) => x.controllo === "documento_oltre_totale");
    expect(oltre.map((x) => x.ids[0]).sort()).toEqual([b, c].sort());
    expect(oltre.find((x) => x.ids[0] === b).cosa_fare).toMatch(/lordo/);
    expect(oltre.find((x) => x.ids[0] === c).cosa_fare).toMatch(/doppi/);
    expect(oltre.map((x) => x.ids[0])).not.toContain(a);
  });
});

describe("Ricorda l'IBAN dalla quota del movimento", () => {
  it("dalla quota risale alla fattura, nativa o importata", async () => {
    const IBAN = "IT55Q0000000000000000000055";
    const d = await doc({ numero: "FT-2026-0701", totale: 400, cliente: "Rho Srl", piva: "01111111111" });
    const t = await tx({ amount: 400, type: "credit", desc: "bonifico", name: "Rho", iban: IBAN });
    const q = (await service(`insert into bank_reconciliations(company_id,transaction_id,documento_id,matched_amount,regola) values($1,$2,$3,400,'manuale') returning id`, [company, t, d])).rows[0].id;
    expect(await rpc("tesoreria_ricorda_iban_da_quota", [company, q])).toMatchObject({ cliente: "Rho Srl", iban: IBAN });
    const inv = nid();
    await service(`insert into invoices(id,company_id,invoice_number,total,client_name) values($1,$2,'FT-2026-0702',300,'Sigma Spa')`, [inv, company]);
    const t2 = await tx({ amount: 300, type: "credit", desc: "bonifico", name: "Sigma", iban: "IT66S0000000000000000000066" });
    const q2 = (await service(`insert into bank_reconciliations(company_id,transaction_id,invoice_id,matched_amount,regola) values($1,$2,$3,300,'manuale') returning id`, [company, t2, inv])).rows[0].id;
    // l'importata del test non ha P.IVA nello snapshot: arriva alla fattura e lo dice
    await expect(rpc("tesoreria_ricorda_iban_da_quota", [company, q2])).rejects.toThrow(/partita IVA/);
  });
});

describe("Revisione finale", () => {
  it("8. rilanciare le migrazioni con sostituzioni di testo non cambia le funzioni", () => {
    expect(rilancioUguale).toBe(true);
  });

  it("1. lo scarto resta se cambia l'impronta ma non i candidati; un candidato scartato non si conferma mai", async () => {
    const d = await doc({ numero: "FT-2026-0012", totale: 1000, cliente: "Alfa Costruzioni" });
    const t = await tx({ amount: 1000, type: "credit", desc: "Saldo fattura 12/2026", name: "Alfa Costruzioni" });
    await rpc("tesoreria_classifica_movimenti", [company, 100, false]);
    await rpc("tesoreria_scarta_esito", [company, t, "Non è questa"]);
    await service(`update documenti_fiscali set data_scadenza='2026-01-01' where id=$1`, [d]); // cambia i motivi, non i candidati
    await rpc("tesoreria_classifica_movimenti", [company, 100, false]);
    const e1 = (await service(`select scartato_at, scartato_chiavi from tesoreria_esiti where transaction_id=$1`, [t])).rows[0];
    expect(e1.scartato_at).not.toBeNull();
    const d2 = await doc({ numero: "FT-2026-0012", totale: 1000, cliente: "Alfa Costruzioni" }); // candidato nuovo, altrettanto forte
    await rpc("tesoreria_classifica_movimenti", [company, 100, false]);
    const e2 = (await service(`select scartato_at, scartato_chiavi from tesoreria_esiti where transaction_id=$1`, [t])).rows[0];
    expect(e2.scartato_at).toBeNull(); // l'insieme è cambiato: lo scarto si toglie...
    expect(e2.scartato_chiavi).toContain(`documento:${d}`); // ...ma il candidato scartato resta scartato
    await service(`update documenti_fiscali set deleted_at=now() where id=$1`, [d2]);
    expect((await classifica(t)).esito).toBe("automatico"); // torna «unico e verificato» proprio su quello scartato
    await expect(rpc("tesoreria_conferma_esito", [company, t])).rejects.toThrow(/unico e verificato/);
    expect((await service(`select count(*)::int n from bank_reconciliations where transaction_id=$1`, [t])).rows[0].n).toBe(0);
  });

  it("2. un altro candidato in conflitto toglie l'«automatico»", async () => {
    await doc({ numero: "FT-2026-0012", totale: 1000, cliente: "Alfa Costruzioni" });
    await doc({ numero: "12", anno: 2025, totale: 1000, cliente: "Alfa Costruzioni" });
    const r = await classifica(await tx({ amount: 1000, type: "credit", desc: "Saldo fattura 12/2026", name: "Alfa Costruzioni" }));
    expect(r.conflitti.length).toBeGreaterThan(0);
    expect(r.esito).toBe("proposta");
  });

  it("3. le uscite «automatico» non bloccano il giro né contano in attesa; la gamba già chiusa non è un giroconto", async () => {
    const f = await supplier("Omicron Srl");
    await service(`insert into fornitori_iban_storico(company_id,fornitore_id,iban,confermato) values($1,$2,'IT33O0000000000000000000033',true)`, [company, f]);
    await scad({ amount: 300, supplier: f, desc: "Fattura 88 Omicron" });
    const u = await tx({ amount: 300, type: "debit", desc: "bonifico", name: "Omicron Srl", iban: "IT33O0000000000000000000033", date: "2026-11-01" });
    await doc({ numero: "FT-2026-0012", totale: 1000, cliente: "Alfa Costruzioni" });
    const i = await tx({ amount: 1000, type: "credit", desc: "Saldo fattura 12/2026", name: "Alfa Costruzioni" });
    await rpc("tesoreria_classifica_movimenti", [company, 100, false]);
    expect((await classifica(u)).esito).toBe("automatico");
    expect(await rpc("tesoreria_stato_automatismo", [company])).toMatchObject({ in_attesa: 1 });
    await service(`update companies set titolare_user_id=$2 where id=$1`, [company, id(8)]);
    await service(`insert into company_governance_settings values($1,true) on conflict(company_id) do update set collegamento_automatico=true`, [company]);
    const giro = (await service(`select public.tesoreria_conferma_automatica($1,1) v`, [company])).rows[0].v; // LIMIT 1: deve arrivare all'incasso
    expect(giro.confermati).toEqual([expect.objectContaining({ transaction_id: i })]);
    const out = await tx({ amount: 5000, type: "debit", desc: "trasferimento", iban: IBAN_B, account: accA, date: "2026-11-10" });
    const inn = await tx({ amount: 5000, type: "credit", desc: "trasferimento", iban: IBAN_A, account: accB, date: "2026-11-11" });
    await service(`update bank_transactions set chiuso_senza_documento='nessun_costo', reconciliation_status='reconciled' where id=$1`, [inn]);
    const g = await classifica(out);
    expect(g.natura).toBe("giroconto");
    expect(g.candidati).toEqual([]);
  });

  it("4. guardia: un parziale avvisa senza bloccare; il controllo 3 trova parziali e spese senza fornitore", async () => {
    const f = await supplier("Phi Ponteggi", "IT88P0000000000000000000088");
    await scad({ amount: 450, supplier: f, desc: "Fattura 123 Phi" });
    const t1 = await tx({ amount: 200, type: "debit", desc: "acconto fattura 123", name: "Phi Ponteggi" });
    await expect(service(`insert into company_costs(id,company_id,name,amount,supplier_id,senza_fattura,notes) values($1,$2,'Spesa',200,$3,true,$4)`, [nid(), company, f, `[BANCA:${t1}]`])).resolves.toBeTruthy();
    const t2 = await tx({ amount: 100, type: "debit", desc: "bonifico", name: "Phi", iban: "IT88P0000000000000000000088" });
    await service(`insert into company_costs(id,company_id,name,amount,senza_fattura,notes) values($1,$2,'Senza fornitore',100,true,$3)`, [nid(), company, `[BANCA:${t2}]`]);
    const tre = (await rpc<any[]>("cdg_controllo_doppi", [company])).filter((x) => x.controllo === "spesa_da_banca_su_debito_aperto");
    expect(tre.map((x) => Number(x.importo)).sort((a, b) => a - b)).toEqual([100, 200]);
  });

  it("5. interruttore spento: solo la proposta; la scadenza reale annullata o cancellata rimette la previsione", async () => {
    const s = await supplier("Pi Forniture");
    const o = nid();
    const p = await scad({ amount: 1000, supplier: s, desc: "Previsione", previsionale: true, order: o });
    const r1 = await scad({ amount: 800, supplier: s, desc: "Fattura 5 Pi", order: o });
    expect(Number((await service(`select amount from scadenze where id=$1`, [p])).rows[0].amount)).toBe(1000);
    expect((await service(`select stato from scadenze_sostituzioni where previsione_id=$1`, [p])).rows[0].stato).toBe("proposta");
    expect((await rpc<any[]>("cdg_controllo_doppi", [company])).find((x) => x.controllo === "previsione_non_sostituita").cosa_fare).toMatch(/proposta/);
    await rpc("tesoreria_sostituisci_previsione", [company, p, r1]); // conferma della proposta
    expect(Number((await service(`select amount from scadenze where id=$1`, [p])).rows[0].amount)).toBe(200);
    await service(`update scadenze set status='annullata' where id=$1`, [r1]);
    expect(Number((await service(`select amount from scadenze where id=$1`, [p])).rows[0].amount)).toBe(1000);
    await service(`insert into company_governance_settings values($1,true)`, [company]);
    const r2 = await scad({ amount: 300, supplier: s, desc: "Fattura 6 Pi", order: o });
    expect(Number((await service(`select amount from scadenze where id=$1`, [p])).rows[0].amount)).toBe(700);
    await service(`delete from scadenze where id=$1`, [r2]);
    expect(Number((await service(`select amount from scadenze where id=$1`, [p])).rows[0].amount)).toBe(1000);
    expect((await service(`select count(*)::int n from scadenze_sostituzioni where previsione_id=$1`, [p])).rows[0].n).toBe(2);
  });

  it("6. fattura importata: riga 'invoice', e la conferma dell'alternativa passa dal registro delle importate", async () => {
    const inv = nid();
    await service(`insert into invoices(id,company_id,invoice_number,total,client_name,external_provider) values($1,$2,'FT-2026-0901',1200,'Kappa Costruzioni','fattureincloud')`, [inv, company]);
    const t = await tx({ amount: 1200, type: "credit", desc: "bonifico", name: "Kappa Costruzioni" });
    const r = await classifica(t);
    expect(r.candidati[0].righe[0]).toMatchObject({ tipo: "invoice", id: inv });
    const out = await rpc("tesoreria_conferma_alternativa", [company, t, [{ tipo: "invoice", id: inv, importo: 1200 }], null]);
    expect(out.esterne).toEqual([expect.objectContaining({ invoice_id: inv, allinea: true })]);
  });

  it("7. gestionale esterno da riallineare: si segna, si ritenta, si chiude", async () => {
    const inv = nid();
    await service(`insert into invoices(id,company_id,invoice_number,total) values($1,$2,'FT-1',100)`, [inv, company]);
    await rpc("tesoreria_riallineo_segna", [company, inv, null, "2026-11-12", "timeout"]);
    await rpc("tesoreria_riallineo_segna", [company, inv, null, null, "timeout"]);
    const da = (await service(`select public.tesoreria_riallineo_da_fare($1,20) v`, [company])).rows[0].v;
    expect(da).toEqual([{ invoice_id: inv, paid_date: "2026-11-12", tentativi: 2 }]);
    await service(`select public.tesoreria_riallineo_risolto($1,$2)`, [company, inv]);
    expect((await service(`select public.tesoreria_riallineo_da_fare($1,20) v`, [company])).rows[0].v).toEqual([]);
    await expect(rpc("tesoreria_riallineo_segna", [company, id(4040), null, null, "x"])).rejects.toThrow(/non di questa azienda/);
  });

  it("9-10. IBAN dalla controparte e dal payment_source; sulle uscite è il beneficiario", async () => {
    const d = await doc({ numero: "FT-2026-0801", totale: 400, cliente: "Rho Srl", piva: "01111111111" });
    const t = await tx({ amount: 400, type: "credit", desc: "bonifico", name: "Rho" });
    await service(`update bank_transactions set counterparty_iban='IT55Q0000000000000000000055' where id=$1`, [t]);
    const pn = (await service(`insert into prima_nota_entries(company_id,amount,direction,description) values($1,400,'entrata','Incasso') returning id`, [company])).rows[0].id;
    const q = (await service(`insert into bank_reconciliations(company_id,transaction_id,matched_amount,regola,prima_nota_id,payment_source) values($1,$2,400,'manuale',$3,$4) returning id`, [company, t, pn, JSON.stringify({ documento_id: d })])).rows[0].id;
    expect(await rpc("tesoreria_ricorda_iban_da_quota", [company, q])).toMatchObject({ iban: "IT55Q0000000000000000000055" });
    const f = await supplier("Lambda Srl");
    await scad({ amount: 300, supplier: f, desc: "Fattura 515 Lambda" });
    const r = await classifica(await tx({ amount: 300, type: "debit", desc: "pagamento fattura 515", name: "Factor Spa" }));
    expect(JSON.stringify(r.conflitti)).toMatch(/Il beneficiario «Factor Spa» non è il fornitore «Lambda Srl»/);
  });

  it("11. pagante senza doppioni; l'anteprima serve a chi riconcilia", async () => {
    const a = await rpc("tesoreria_registra_pagante", [company, "Mario Bianchi", "Immobiliare Verdi", null, "Delega", null]);
    const b = await rpc("tesoreria_registra_pagante", [company, "mario bianchi", "IMMOBILIARE VERDI", null, "Delega bis", null]);
    expect(b).toBe(a);
    await service(`update test_permissions set write=false where company_id=$1`, [company]);
    await expect(rpc("tesoreria_classifica_movimenti", [company, 500, true])).rejects.toThrow(/permesso/);
  });
});

describe("precedenza delle fatture citate nel movimento", () => {
  beforeAll(async () => {
    await pg.exec("reset role");
    await pg.exec(`
      alter table companies add column if not exists name text;
      alter table fatture_ricevute add column if not exists netto_a_pagare numeric,
        add column if not exists piano_pagamento jsonb, add column if not exists pagata_il date;
      alter table rate_fornitori add column if not exists fattura_ricevuta_id uuid, add column if not exists numero integer,
        add column if not exists scadenza date, add column if not exists pagata_il date,
        add column if not exists iban text, add column if not exists modalita text;
      alter table bank_reconciliations add column if not exists fattura_ricevuta_id uuid,
        add column if not exists rata_fornitore_id uuid;
      create table email_ddt_carico (id uuid);
      create function public.conferma_carico_ddt(uuid, uuid) returns jsonb language plpgsql as $$
      declare v_c record; v_oda_numero text;
      begin
        select po.oda_number into v_oda_numero from public.purchase_orders po
     where po.id = v_c.purchase_order_id and po.company_id = v_c.company_id;
    if not found then
      return jsonb_build_object('ok', false, 'errore', 'Ordine collegato non trovato in questa azienda.');
        end if;
        return '{"ok":true}';
      end $$;
    `);
    const soglie = await readFile("supabase/migrations/20290417100200_soglie_automazioni_per_azienda.sql", "utf8");
    await pg.exec(soglie.slice(0, soglie.indexOf("-- Tutte le soglie")));
    const numeri = await readFile("supabase/migrations/20290404210000_acquisti_collegamenti_traccia.sql", "utf8");
    const inizioNumero = numeri.indexOf("create or replace function public.acquisti_numero_documento");
    await pg.exec(numeri.slice(inizioNumero, numeri.indexOf("end $$;", inizioNumero) + "end $$;".length));
    const firma = "CREATE OR REPLACE FUNCTION private.tes_classifica";
    for (const file of ["20290419110000_tesoreria_incassi_date_e_nomi", "20290419130000_tesoreria_nomi_controparte"]) {
      const migrazione = await readFile(`supabase/migrations/${file}.sql`, "utf8");
      await pg.exec(migrazione.slice(0, migrazione.indexOf(firma)));
    }
    const riba = await readFile("supabase/migrations/20290419140000_tesoreria_distinte_riba.sql", "utf8");
    const inizio = riba.indexOf(firma);
    await pg.exec(riba.slice(inizio, riba.indexOf("$function$;", inizio) + "$function$;".length));
    const lotti = await readFile("supabase/migrations/20290317090000_bank_riconciliazione_lotti.sql", "utf8");
    const inizioProposte = lotti.indexOf("CREATE OR REPLACE FUNCTION public.bank_proposte_movimento");
    await pg.exec(lotti.slice(inizioProposte, lotti.indexOf("END $$;", inizioProposte) + "END $$;".length));
    const migrazione = await readFile("supabase/migrations/20290430141000_riferimenti_certi_ddt_tesoreria.sql", "utf8");
    await pg.exec(migrazione);
    await pg.exec(migrazione);
    await pg.exec(`create function public.e_nota_credito_ricevuta(text) returns boolean language sql as $$select $1='TD04'$$;
      create function public.e_autofattura_ricevuta(text) returns boolean language sql as $$select $1='TD17'$$;`);
    const rivaluta = await readFile("supabase/migrations/20290430144000_rivaluta_movimenti_quando_arriva_fattura.sql", "utf8");
    await pg.exec(rivaluta);
    await pg.exec(rivaluta);
  }, 60000);

  const nome = "Costruzioni Demo Srl";
  const piva = "01234567890";
  const iban = "IT33O0000000000000000000033";
  const emessa = (numero: string, totale: number, pagato?: number) =>
    doc({ numero, totale, cliente: nome, piva, pagato });
  async function accredito(causale: string, amount: number, fattura: string) {
    const movimento = await tx({ amount, type: "credit", desc: causale, name: nome, iban });
    await service(`insert into tesoreria_iban_verificati(company_id, chiave_fiscale, soggetto_nome, iban,
      fonte_transaction_id, fonte_documento_id, confermato_da) values($1,$2,$3,$4,$5,$6,$7)`,
      [company, piva, nome, iban, movimento, fattura, user]);
    return { ...await classifica(movimento), movimento };
  }

  it("un acconto sulla fattura citata prevale sul saldo coincidente di un'altra", async () => {
    const a = await emessa("FT-2026-0231", 1000);
    await emessa("FT-2026-0232", 400);
    const r = await accredito("Acconto fattura FT-2026-0231", 400, a);
    expect(r).toMatchObject({ esito: "proposta", natura: "parziale" });
    expect(r.candidati[0].righe).toMatchObject([{ id: a, quota: 400, residuo: 1000 }]);
    expect(r.motivi).toContain("Pagamento parziale: resteranno 600.00 €");
    const proposte = await rpc("bank_proposte_movimento", [company, r.movimento, ""]);
    expect(proposte).toMatchObject([{ id: a, forte: false }]);
  });

  it("due fatture esplicite valgono insieme e il totale può coincidere con una terza", async () => {
    const a = await emessa("FT-2026-0231", 400);
    const b = await emessa("FT-2026-0232", 600);
    await emessa("FT-2026-0233", 1000);
    const r = await accredito("Saldo fatture FT-2026-0231 e FT-2026-0232", 1000, a);
    expect(r).toMatchObject({ esito: "proposta", natura: "cumulativo" });
    expect(r.candidati[0].righe.map((x: { id: string }) => x.id).sort()).toEqual([a, b].sort());
  });

  it("un riferimento mancante lascia il movimento aperto anche con un residuo identico", async () => {
    const b = await emessa("FT-2026-0232", 400);
    const r = await accredito("Fattura n. 0231", 400, b);
    expect(r).toMatchObject({ esito: "da_gestire", regola: "R-RIFERIMENTO-FATTURA", candidati: [] });
  });

  it("all'arrivo di una fattura riferita aggiorna soltanto i movimenti aperti di quella società", async () => {
    const oggi = new Date().toISOString().slice(0, 10);
    const fornitore = await supplier(nome, iban);
    const f = nid();
    const riferito = await tx({ amount: 400, type: "debit", desc: "Saldo fattura 5139", name: nome, iban, date: oggi });
    const altro = await tx({ amount: 400, type: "debit", desc: "Saldo fattura 9217", name: nome, iban, date: oggi });
    const altraAzienda = await tx({ amount: 400, type: "debit", desc: "Acconto fattura 5139", date: oggi, company: other, account: accOther });
    await rpc("tesoreria_classifica_movimenti", [company, 100, false]);
    const prima = (await service("select impronta from tesoreria_esiti where transaction_id=$1", [altro])).rows[0].impronta;
    await service(`insert into fatture_ricevute(id,company_id,fornitore_id,tipo_documento,numero_fattura,data_fattura,totale_documento,netto_a_pagare,stato,cedente_ragione_sociale)
      values($1,$2,$3,'TD01','5139',$4,400,400,'non_letta',$5)`, [f, company, fornitore, oggi, nome]);
    await expect(rpc("tesoreria_rivaluta_fattura_ricevuta", [f])).rejects.toThrow(/permission denied|riservata/);
    const result = await service("select public.tesoreria_rivaluta_fattura_ricevuta($1) n", [f]);
    expect(result.rows).toEqual([{ n: 1 }]);
    const esiti = (await service("select transaction_id,impronta,risultato from tesoreria_esiti")).rows;
    expect(esiti.find(e => e.transaction_id === riferito)?.risultato).toMatchObject({
      candidati: [{ righe: [{ id: f, quota: 400, residuo: 400 }] }],
    });
    expect(esiti.find(e => e.transaction_id === altro)?.impronta).toBe(prima);
    expect(esiti.some(e => e.transaction_id === altraAzienda)).toBe(false);
    expect((await service("select count(*)::integer n from bank_reconciliations")).rows).toEqual([{ n: 0 }]);
  });

  it("il saldo esatto della fattura citata conserva l'esito automatico", async () => {
    const a = await emessa("FT-2026-0231", 400);
    await emessa("FT-2026-0232", 400);
    const r = await accredito("Saldo FT-2026-0231", 400, a);
    expect(r).toMatchObject({ esito: "automatico", natura: "documento" });
    expect(r.candidati[0].righe[0].id).toBe(a);
  });

  it("un numero ripetuto senza anno resta da confermare anche se un importo coincide", async () => {
    const a = await emessa("FT-2026-0231", 400);
    await doc({ numero: "FT-2025-0231", anno: 2025, totale: 1000, cliente: nome, piva });
    const r = await accredito("Saldo fattura 0231", 400, a);
    expect(r.esito).toBe("proposta");
  });

  it("una causale senza riferimento può usare il candidato verificato esatto", async () => {
    const a = await emessa("FT-2026-0231", 400);
    const r = await accredito("Bonifico Costruzioni Demo Srl", 400, a);
    expect(r).toMatchObject({ esito: "automatico", natura: "documento" });
  });

  it("una fattura già pagata cita la prova senza scegliere una partita ancora aperta", async () => {
    const a = await emessa("FT-2026-0231", 400, 400);
    await emessa("FT-2026-0232", 400);
    const r = await accredito("Saldo fattura FT-2026-0231", 400, a);
    expect(r).toMatchObject({ natura: "gia_incassata", documento_gia_pagato: { id: a } });
  });
});

it("riepiloga solo gli aperti richiesti della propria azienda", async () => {
  const a = await tx({ amount: 125, type: "debit" });
  const b = await tx({ amount: 125, type: "debit", company: other, account: accOther });
  const args = [company, `{${a},${b}}`];
  expect(Object.keys(await rpc("tesoreria_esiti_pagina", args))).toEqual([a]);
  await rpc("tesoreria_classifica_movimenti", [company,100,false]);
  expect((await rpc("tesoreria_esiti_pagina", args))[a].esito).toBeTruthy();
  await expect(rpc("tesoreria_esiti_pagina",[other,args[1]])).rejects.toThrow();
  await service("update bank_transactions set reconciliation_status='reconciled' where id=$1",[a]);
  expect(await rpc("tesoreria_esiti_pagina",args)).toEqual({});
});

it("controlla netto, periodo, beneficiario e permessi", async () => {
  const a = await tx({amount:1500,type:"debit",desc:"BONIFICOSTIPENDIO",name:"Rossi Ada"});
  const emp=nid();
  await service("insert into employees(id,company_id,first_name,last_name) values($1,$2,'Ada','Rossi')",[emp,company]);
  await service("insert into hr_cedolini(id,company_id,employee_id,mese,anno,netto) values($1,$2,$3,10,2026,1500)",[nid(),company,emp]);
  expect((await rpc("tesoreria_riscontri",[company,a])).cedolini).toBe(1);
  await service("update test_permissions set hr=false where company_id=$1",[company]);
  expect((await rpc("tesoreria_riscontri",[company,a])).cedolini).toBeUndefined();
  await expect(rpc("tesoreria_riscontri",[other,a])).rejects.toThrow();
});

it("distingue commissioni, addebiti, rientri e ricevute senza confermarli", async () => {
  for (const desc of ["Commissioni bancarie", "SDD fornitore"]) {
    const a=await tx({amount:20,type:"debit",desc,iban:IBAN_A});
    const old=await tx({amount:20,type:"debit",desc,iban:IBAN_A,date:"2026-10-12"});
    await service("update bank_transactions set category='Bancario',reconciliation_status='reconciled' where id=$1",[old]);
    expect((await rpc("tesoreria_riscontri",[company,a])).precedenti).toBe(1);
  }
  const b=await tx({amount:120,type:"credit",desc:"Anticipo su fatture"});
  const c=await tx({amount:120,type:"debit",desc:"Rientro anticipo"});
  await service("update bank_transactions set reference='TEST-2026' where id in ($1,$2)",[b,c]);
  expect((await rpc("tesoreria_riscontri",[company,b])).opposti).toBe(1);
  const carta=await tx({amount:31,type:"debit",desc:"Pagamento POS",name:"Negozio"});
  await service("insert into expense_report_items values($1,31,'EUR','2026-11-11',null),($2,31,'EUR','2026-11-11',null)",[company,other]);
  expect((await rpc("tesoreria_riscontri",[company,carta])).spese).toBe(1);
  expect((await service("select count(*)::int n from bank_reconciliations")).rows[0].n).toBe(0);
});

it("quando mancano IBAN o riferimento restituisce solo indizi", async () => {
  const a=await tx({amount:100,type:"debit",desc:"SDD energia 12345"});
  await tx({amount:80,type:"debit",desc:"SDD energia 67890",date:"2026-10-12"});
  expect(await rpc("tesoreria_riscontri",[company,a])).toMatchObject({simili:1,precedenti:0});
  const b=await tx({amount:100,type:"credit",desc:"Anticipo su fatture"});
  expect(await rpc("tesoreria_riscontri",[company,b])).toMatchObject({simili:1,opposti:0});
});
