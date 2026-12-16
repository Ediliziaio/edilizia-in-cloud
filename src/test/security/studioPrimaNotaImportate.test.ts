/**
 * Prima nota e fatture importate leggibili dallo studio delegato, senza fermare lo scadenzario.
 * SQL vero (docs/sql-proposte, non ancora applicato) su un database isolato. Il controllo dello
 * scadenzario qui confronta, come in produzione, il testo della regola di invoices.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const STUDIO = id(1), CONTABILE = id(21), USCITO = id(22), ESTRANEO = id(23), ADMIN = id(24);
const OPERATIVA = id(11), LETTURA = id(12), INVITATA = id(13), SOSPESA = id(14), ALTRA = id(15);
const TABELLE = ["invoices", "invoice_lines", "invoice_payments", "prima_nota_entries"];
const primo = readFileSync("docs/sql-proposte/20291216190000_studio_contabilita_e_iva.sql", "utf8");
const FUNZIONI = primo.slice(primo.indexOf("CREATE OR REPLACE FUNCTION private.studio_aziende_delegate"), primo.indexOf("-- 2. Contabilità generale"));
const SQL = readFileSync("docs/sql-proposte/20291216200000_studio_prima_nota_e_importate.sql", "utf8");

async function prepara() {
  const db = new PGlite();
  await db.exec(`
  create schema auth; create schema private; create role authenticated; create role anon; create role service_role;
  grant usage on schema auth, public, private to authenticated;
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid', true), '')::uuid$$;
  create table ruoli(user_id uuid, company_id uuid);
  create table accountant_firm_members(firm_id uuid, user_id uuid, status text);
  create table accountant_company_access(firm_id uuid, company_id uuid, status text, access_mode text);
  insert into ruoli values('${ADMIN}','${OPERATIVA}');
  insert into accountant_firm_members values('${STUDIO}','${CONTABILE}','active'),('${STUDIO}','${USCITO}','suspended');
  insert into accountant_company_access values('${STUDIO}','${OPERATIVA}','active','operational'),('${STUDIO}','${LETTURA}','active','read_only'),
    ('${STUDIO}','${INVITATA}','invited','operational'),('${STUDIO}','${SOSPESA}','suspended','operational');
  create function utente_bloccato() returns boolean language sql stable as $$select false$$;
  create function user_can_read_accountant_company(c uuid) returns boolean language sql stable security definer as $$select exists(select 1 from public.accountant_company_access a join public.accountant_firm_members m using(firm_id) where m.user_id=auth.uid() and a.company_id=c)$$;
  create function user_can_write_accountant_company(c uuid) returns boolean language sql stable security definer as $$select exists(select 1 from public.accountant_company_access a join public.accountant_firm_members m using(firm_id) where m.user_id=auth.uid() and a.company_id=c and a.access_mode='operational')$$;
  create function mia(c uuid) returns boolean language sql stable security definer as $$select exists(select 1 from public.ruoli where user_id=auth.uid() and company_id=c)$$;
  create table invoices(id uuid, company_id uuid); create table invoice_lines(invoice_id uuid); create table invoice_payments(invoice_id uuid, company_id uuid);
  create table prima_nota_entries(id uuid default gen_random_uuid(), company_id uuid, amount numeric); create table tickets(company_id uuid);
  create function commercial_ancestor_access(c uuid, r jsonb, a text default 'view') returns boolean language sql stable security definer as $$
    select public.mia(coalesce(c, (select i.company_id from public.invoices i where i.id=(r->>'invoice_id')::uuid)))$$;
  insert into invoices select x,x from unnest(array['${OPERATIVA}','${LETTURA}','${INVITATA}','${SOSPESA}','${ALTRA}']::uuid[]) x;
  insert into invoice_lines select id from invoices; insert into invoice_payments select id,company_id from invoices;
  insert into prima_nota_entries(company_id,amount) select company_id,1 from invoices; insert into tickets select company_id from invoices;
  grant select, insert, update, delete on invoices, invoice_lines, invoice_payments, prima_nota_entries, tickets to authenticated;
  `);
  for (const t of ["invoices", "invoice_payments", "prima_nota_entries", "tickets"])
    await db.exec(`alter table ${t} enable row level security;
      create policy leggi on ${t} for select to authenticated using (user_can_read_accountant_company(company_id) or mia(company_id));
      create policy scrivi on ${t} for insert to authenticated with check (user_can_write_accountant_company(company_id) or mia(company_id));
      create policy commercial_ancestor_select on ${t} as restrictive for select to authenticated using (commercial_ancestor_access(company_id, to_jsonb(${t}.*)));
      create policy commercial_ancestor_insert on ${t} as restrictive for insert to authenticated with check (commercial_ancestor_access(company_id, to_jsonb(${t}.*), 'create'));`);
  await db.exec(`alter table invoice_lines enable row level security;
    create policy leggi on invoice_lines for select to authenticated using (exists(select 1 from invoices i where i.id=invoice_lines.invoice_id));
    create policy commercial_ancestor_select on invoice_lines as restrictive for select to authenticated using (commercial_ancestor_access(null::uuid, to_jsonb(invoice_lines.*)));
    CREATE FUNCTION private.scadenze_saldi_policy_contract() RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public' AS $function$
    declare e record;p record;
    begin
     for e in select *from(values
('invoices','commercial_ancestor_select','r',false,'{authenticated}'::text[],'commercial_ancestor_access(company_id, to_jsonb(invoices.*))'))v(relation,policy,command,perm_flag,role_names,qual)loop
      select *into p from pg_policy where polrelid=to_regclass('public.'||e.relation) and polname=e.policy;
      if pg_get_expr(p.polqual,p.polrelid)is distinct from e.qual then raise exception 'EIC_SCADENZE_FINITE_POLICY definition';end if;
     end loop;
    end $function$;`);
  return db;
}
const applica = (db: PGlite, sql = SQL) => db.exec("begin;" + sql + "commit;").catch(async (e) => { await db.exec("rollback"); throw e; });
let db: PGlite;
beforeAll(async () => {
  db = await prepara();
  await db.exec(FUNZIONI);
  await applica(db);
  await applica(db);
}, 60_000);
afterAll(() => db?.close());

async function come(utente: string, sql: string) {
  await db.exec(`reset role; select set_config('test.uid','${utente}',false); set role authenticated`);
  return (await db.query<{ r: string }>(sql)).rows.map((x) => x.r);
}
const aziende = (u: string, t: string) => come(u, t === "invoice_lines" ? "select invoice_id as r from invoice_lines order by 1" : `select company_id as r from ${t} order by 1`);

describe("studio delegato: Prima nota e fatture importate", () => {
  it("legge le aziende con delega attiva, non quelle invitate, sospese o altrui", async () => {
    for (const t of TABELLE) expect(await aziende(CONTABILE, t), t).toEqual([OPERATIVA, LETTURA]);
  });
  it("chi è uscito dallo studio e gli estranei non leggono niente; l'azienda vede le sue righe", async () => {
    for (const t of TABELLE) {
      expect(await aziende(USCITO, t), t).toEqual([]);
      expect(await aziende(ESTRANEO, t), t).toEqual([]);
      expect(await aziende(ADMIN, t), t).toEqual([OPERATIVA]);
    }
  });
  it("si apre solo la lettura, e solo su quelle tabelle", async () => {
    for (const t of ["prima_nota_entries", "invoice_payments"])
      await expect(come(CONTABILE, `insert into ${t}(company_id) values('${OPERATIVA}')`), t).rejects.toThrow(/row-level security/);
    expect(await aziende(CONTABILE, "tickets")).toEqual([]);
    await come(ADMIN, `insert into prima_nota_entries(company_id) values('${OPERATIVA}') returning company_id as r`);
  });
});

describe("lo scadenzario resta in piedi", () => {
  it("il controllo passa con la regola nuova, e si accorge ancora di una cambiata a mano", async () => {
    await db.exec("reset role; select private.scadenze_saldi_policy_contract()");
    await db.exec("begin; alter policy commercial_ancestor_select on invoices using (true)");
    await expect(db.query("select private.scadenze_saldi_policy_contract()")).rejects.toThrow(/FINITE_POLICY/);
    await db.exec("rollback");
  });
  it("senza la prima proposta, o con una regola già cambiata, si ferma e non lascia niente a metà", async () => {
    const nuovo = await prepara();
    const regole = async () => (await nuovo.query("select polrelid::regclass::text t, pg_get_expr(polqual,polrelid) q from pg_policy where polname='commercial_ancestor_select' order by 1")).rows;
    const prima = await regole();
    await expect(applica(nuovo)).rejects.toThrow(/studio_aziende_delegate/);
    expect(await regole()).toEqual(prima);
    await nuovo.exec(FUNZIONI + "; alter policy commercial_ancestor_select on prima_nota_entries using (mia(company_id));");
    const cambiata = await regole();
    await expect(applica(nuovo)).rejects.toThrow(/rivedere la proposta/);
    expect(await regole()).toEqual(cambiata);
    await nuovo.exec("select private.scadenze_saldi_policy_contract()");
    await nuovo.close();
  }, 30_000);
});
