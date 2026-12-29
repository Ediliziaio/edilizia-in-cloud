// @vitest-environment node
/**
 * Note di credito EMESSE importate da XML → fattura (migrazione note_emesse_xml_collegate).
 *
 * Gira la migrazione vera su un Postgres in memoria: collega solo il caso certo, non storna due volte,
 * e scollegando rimette ogni riga com'era. Le funzioni di permesso sono finte e comandate da `app.puo`:
 * quelle vere sono state provate sulla Demo in transazione annullata.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const radice = process.cwd();
/** Prima di essere applicata sta in migrations-pending; dopo, in migrations con la sua versione. */
function migrazione(): string {
  const inAttesa = join(radice, "supabase/migrations-pending/note_emesse_xml_collegate.sql");
  if (existsSync(inAttesa)) return readFileSync(inAttesa, "utf8");
  const dir = join(radice, "supabase/migrations");
  const file = readdirSync(dir).find((f) => f.endsWith("_note_emesse_xml_collegate.sql"));
  if (!file) throw new Error("migrazione note_emesse_xml_collegate non trovata");
  return readFileSync(join(dir, file), "utf8");
}

const AZ = "00000000-0000-4000-a000-000000000001";
const ALTRA = "00000000-0000-4000-a000-000000000002";
let db: PGlite;

const schema = `
create role anon; create role authenticated; create role service_role;
create schema private; create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select '00000000-0000-4000-a000-0000000000aa'::uuid $$;
create table public.companies(id uuid primary key);
create table public.invoices(id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
  document_type text, status text, invoice_number text, client_vat_number text, client_fiscal_code text, issue_date date,
  total numeric, paid_amount numeric default 0, external_provider text default 'xml_import', external_tax_summary jsonb,
  credited_invoice_id uuid references public.invoices(id), deleted_at timestamptz, updated_at timestamptz default now());
create table public.scadenze(id uuid primary key default gen_random_uuid(), invoice_id uuid references public.invoices(id), direction text,
  amount numeric, paid_amount numeric default 0, status text, notes text, updated_at timestamptz default now());
create table public.documenti_fiscali(id uuid primary key default gen_random_uuid(), company_id uuid, tipo text, stato text, numero text,
  data_emissione date, totale_da_pagare numeric, fattura_esterna_origine_id uuid, deleted_at timestamptz);
create function public.partner_tax_key(v text) returns text language sql immutable as $$
  select case when x ~ '^IT[0-9]{11}$' then substr(x,3) else x end from (select regexp_replace(upper(coalesce(v,'')),'[^A-Z0-9]','','g') x) s $$;
create function public.iva_split_payment_imposta(p jsonb) returns numeric language sql immutable as $$
  select coalesce(sum((r->>'imposta')::numeric),0) from jsonb_array_elements(coalesce(p,'[]')) r where r->>'esigibilita'='S' $$;
create function public.utente_bloccato() returns boolean language sql as $$ select false $$;
create function public.utente_e_cliente_esterno() returns boolean language sql as $$ select false $$;
create function public.utente_sola_lettura(uuid) returns boolean language sql as $$ select coalesce(current_setting('app.puo',true),'')='legge' $$;
create function public.user_can_access_company(c uuid) returns boolean language sql as $$ select c='${AZ}'::uuid $$;
create function public.commercial_document_access(c uuid,t text,i uuid,a text) returns boolean language sql as $$
  select exists(select 1 from public.invoices x where x.id=i and x.company_id=c) $$;
create function public.has_permission_for_company(u uuid,p text,c uuid) returns boolean language sql as $$ select coalesce(current_setting('app.puo',true),'')<>'no' $$;
create function public.puo_gestire_documento_fiscale(c uuid,t text) returns boolean language sql as $$ select false $$;
create function public.authorization_payments_write_check(c uuid,a text) returns boolean language sql as $$ select true $$;
-- Come in produzione: ogni documento ha la sua scadenza, e un cambio di stato la crea se manca.
create function public.crea_scadenza() returns trigger language plpgsql as $$ begin
  if not exists(select 1 from public.scadenze where invoice_id=new.id) and not (tg_op='INSERT' and new.invoice_number like 'SENZA%') then
    insert into public.scadenze(invoice_id,direction,amount,status) values(new.id,case when new.document_type='credit_note' then 'uscita' else 'entrata' end,new.total,'da_pagare');
  end if; return new; end $$;
create trigger t after insert or update of status on public.invoices for each row execute function public.crea_scadenza();
`;

async function doc(tipo: "invoice" | "credit_note", numero: string, data: string, totale: number, altro: Record<string, unknown> = {}): Promise<string> {
  const campi = { company_id: AZ, document_type: tipo, status: "issued", invoice_number: numero, client_vat_number: "11122233344", issue_date: data, total: totale, ...altro };
  const nomi = Object.keys(campi);
  const { rows } = await db.query<{ id: string }>(
    `insert into public.invoices(${nomi.join(",")}) values(${nomi.map((_, i) => `$${i + 1}`).join(",")}) returning id`, Object.values(campi));
  return rows[0].id;
}
async function rpc<T = Record<string, unknown>>(nome: string, ...args: unknown[]): Promise<T> {
  const { rows } = await db.query<{ r: T }>(`select public.${nome}(${args.map((_, i) => `$${i + 1}`).join(",")}) r`, args);
  return rows[0].r;
}
const rif = (numero: string, data: string | null) => JSON.stringify([{ numero, data }]);
async function foto(): Promise<unknown> {
  const i = await db.query("select id,status,credited_invoice_id,paid_amount,total from public.invoices order by id");
  const s = await db.query("select id,invoice_id,status,amount,paid_amount,notes from public.scadenze order by id");
  return { i: i.rows, s: s.rows };
}
const stato = async (id: string) => (await db.query<{ status: string }>("select status from public.invoices where id=$1", [id])).rows[0].status;
const aperte = async (id: string) => (await db.query("select 1 from public.scadenze where invoice_id=$1 and status='da_pagare'", [id])).rows.length;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(schema);
  await db.exec(`insert into public.companies values('${AZ}'),('${ALTRA}')`);
  const sql = migrazione();
  await db.exec(`begin; ${sql} commit;`);
  await db.exec(`begin; ${sql} commit;`); // si può rilanciare
}, 60_000);
beforeEach(async () => {
  await db.exec("truncate public.note_emesse_collegamenti, public.scadenze, public.invoices, public.documenti_fiscali; select set_config('app.puo','',false)");
});
afterAll(async () => { await db?.close(); });

describe("dall'XML si collega solo il caso certo", () => {
  it("stesso cliente, numero e data: storno totale, e scollegando tutto torna com'era", async () => {
    const f = await doc("invoice", "12/A", "2026-10-01", 1000);
    const n = await doc("credit_note", "NC1", "2026-11-01", 1000);
    const prima = await foto();
    expect(await rpc("nota_emessa_da_xml", n, rif(" 12/a ", "2026-10-01"))).toMatchObject({ esito: "collegata", fattura_stornata: true, credito_cliente: 0 });
    expect([await stato(f), await stato(n), await aperte(f), await aperte(n)]).toEqual(["credited", "credited", 0, 0]);
    const dopo = await foto();
    expect(await rpc("nota_emessa_da_xml", n, rif("12/A", "2026-10-01"))).toMatchObject({ esito: "gia_collegata" });
    expect(await foto()).toEqual(dopo);
    await rpc("nota_emessa_scollega", n);
    expect(await foto()).toEqual(prima);
    // Una persona l'ha scollegata: rileggere il file non la ricollega.
    expect(await rpc("nota_emessa_da_xml", n, rif("12/A", "2026-10-01"))).toMatchObject({ esito: "gia_letta" });
    expect(await foto()).toEqual(prima);
  });

  it.each([
    ["senza data", rif("12/A", null), "senza_data"],
    ["data di un altro anno", rif("12/A", "2025-10-01"), "data_diversa"],
    ["data impossibile", rif("12/A", "2026-02-31"), "senza_data"],
    ["numero sconosciuto", rif("99", "2026-10-01"), "non_trovata"],
    ["fattura di un altro cliente", rif("13", "2026-10-01"), "cliente_diverso"],
    ["due fatture citate", JSON.stringify([{ numero: "12/A", data: "2026-10-01" }, { numero: "14", data: "2026-10-01" }]), "piu_riferimenti"],
    ["numero anche tra quelle emesse qui", rif("14", "2026-10-01"), "piu_fatture"],
    ["nota più grande della fattura", rif("15", "2026-10-01"), "supera_fattura"],
    ["nessun riferimento", "[]", "senza_riferimento"],
    ["fattura di un'altra azienda", rif("16", "2026-10-01"), "non_trovata"],
  ])("%s: propone e non tocca niente", async (_nome, riferimenti, motivo) => {
    await doc("invoice", "12/A", "2026-10-01", 1000);
    await doc("invoice", "13", "2026-10-01", 1000, { client_vat_number: "99988877766" });
    await doc("invoice", "14", "2026-10-01", 1000);
    await doc("invoice", "15", "2026-10-01", 100);
    await doc("invoice", "16", "2026-10-01", 1000, { company_id: ALTRA });
    await db.query("insert into public.documenti_fiscali(company_id,tipo,stato,numero,data_emissione,totale_da_pagare) values($1,'fattura','emessa','14','2026-10-01',5)", [AZ]);
    const n = await doc("credit_note", "NC1", "2026-11-01", 300);
    const prima = await foto();
    expect(await rpc("nota_emessa_da_xml", n, riferimenti)).toEqual({ esito: "da_verificare", motivo });
    expect(await foto()).toEqual(prima);
  });

  it("due fatture identiche per numero e data: non sceglie", async () => {
    await doc("invoice", "12", "2026-10-01", 1000);
    await doc("invoice", "12", "2026-10-01", 500);
    const n = await doc("credit_note", "NC1", "2026-11-01", 300);
    expect(await rpc("nota_emessa_da_xml", n, rif("12", "2026-10-01"))).toMatchObject({ motivo: "piu_fatture" });
  });
});

describe("niente doppio storno", () => {
  it("nota parziale: la fattura resta aperta e si chiude solo la scadenza della nota", async () => {
    const f = await doc("invoice", "12", "2026-10-01", 1000);
    const n = await doc("credit_note", "NC1", "2026-11-01", 200);
    const prima = await foto();
    expect(await rpc("nota_emessa_collega", n, f)).toMatchObject({ fattura_stornata: false, credito_cliente: 0 });
    expect([await stato(f), await stato(n), await aperte(f), await aperte(n)]).toEqual(["issued", "issued", 1, 0]);
    await rpc("nota_emessa_scollega", n);
    expect(await foto()).toEqual(prima);
  });

  it("due note che insieme fanno il totale: chiude la seconda, si torna indietro in qualunque ordine", async () => {
    const f = await doc("invoice", "12", "2026-10-01", 1000);
    const a = await doc("credit_note", "NC1", "2026-11-01", 400);
    const b = await doc("credit_note", "NC2", "2026-11-02", 600);
    const prima = await foto();
    await rpc("nota_emessa_collega", a, f);
    const conUna = await foto();
    expect(await rpc("nota_emessa_collega", b, f)).toMatchObject({ fattura_stornata: true });
    await rpc("nota_emessa_scollega", b);
    expect(await foto()).toEqual(conUna);
    await rpc("nota_emessa_collega", b, f);
    await rpc("nota_emessa_scollega", a);
    expect([await stato(f), await stato(b), await aperte(f), await aperte(a), await aperte(b)]).toEqual(["issued", "issued", 1, 1, 0]);
    await rpc("nota_emessa_scollega", b);
    expect(await foto()).toEqual(prima);
  });

  it("oltre quanto resta da stornare rifiuta, contando anche le note emesse da qui", async () => {
    const f = await doc("invoice", "12", "2026-10-01", 1000);
    await db.query("insert into public.documenti_fiscali(company_id,tipo,stato,numero,totale_da_pagare,fattura_esterna_origine_id) values($1,'nota_credito','inviata','1',900,$2)", [AZ, f]);
    const n = await doc("credit_note", "NC1", "2026-11-01", 200);
    await expect(rpc("nota_emessa_collega", n, f)).rejects.toThrow(/supera quanto resta/);
  });

  it("fattura già incassata: incasso intatto e il rimborso resta aperto", async () => {
    const f = await doc("invoice", "12", "2026-10-01", 500, { status: "paid", paid_amount: 500 });
    const n = await doc("credit_note", "NC1", "2026-11-01", 100);
    const prima = await foto();
    expect(await rpc("nota_emessa_collega", n, f)).toMatchObject({ fattura_stornata: false, credito_cliente: 100 });
    expect([await stato(f), await aperte(n)]).toEqual(["paid", 1]);
    await rpc("nota_emessa_scollega", n);
    expect(await foto()).toEqual(prima);
  });

  it("incassata in parte: dice quanto resta da restituire al cliente", async () => {
    const f = await doc("invoice", "12", "2026-10-01", 1000, { paid_amount: 700 });
    const n = await doc("credit_note", "NC1", "2026-11-01", 500);
    expect(await rpc("nota_emessa_collega", n, f)).toMatchObject({ credito_cliente: 200 });
  });

  it("cambiare fattura libera la prima", async () => {
    const f = await doc("invoice", "12", "2026-10-01", 1000);
    const g = await doc("invoice", "13", "2026-10-02", 1000);
    const n = await doc("credit_note", "NC1", "2026-11-01", 1000);
    const prima = await foto();
    await rpc("nota_emessa_collega", n, f);
    await rpc("nota_emessa_collega", n, g);
    expect([await stato(f), await stato(g), await aperte(f), await aperte(g)]).toEqual(["issued", "credited", 1, 0]);
    await rpc("nota_emessa_scollega", n);
    expect(await foto()).toEqual(prima);
  });

  it("chiusa dalla sincronizzazione, che non annota niente: si riapre tutto lo stesso", async () => {
    const f = await doc("invoice", "12", "2026-10-01", 1000);
    const a = await doc("credit_note", "NC1", "2026-11-01", 400);
    const b = await doc("credit_note", "NC2", "2026-11-02", 600);
    const prima = await foto();
    await db.query("update public.invoices set status='credited', credited_invoice_id=case when id<>$1 then $1::uuid end", [f]);
    await db.exec("update public.scadenze set status='annullata', notes=coalesce(notes,'')||E'\\n'||'Chiusa: fattura stornata con nota di credito.'");
    await rpc("nota_emessa_scollega", a);
    expect([await stato(f), await stato(b), await aperte(f), await aperte(a), await aperte(b)]).toEqual(["issued", "issued", 1, 1, 0]);
    await rpc("nota_emessa_scollega", b);
    expect(await foto()).toEqual(prima);
  });

  it("un documento senza scadenza non ne guadagna una aperta", async () => {
    const f = await doc("invoice", "SENZA1", "2026-10-01", 1000);
    const n = await doc("credit_note", "SENZA2", "2026-11-01", 1000);
    await rpc("nota_emessa_collega", n, f);
    await rpc("nota_emessa_scollega", n);
    expect([await stato(f), await stato(n), await aperte(f), await aperte(n)]).toEqual(["issued", "issued", 0, 0]);
  });
});

describe("chi può", () => {
  it("senza «Pagamenti» non legge e non collega; in sola lettura legge soltanto", async () => {
    const f = await doc("invoice", "12", "2026-10-01", 1000);
    const n = await doc("credit_note", "NC1", "2026-11-01", 1000);
    await db.exec("select set_config('app.puo','no',false)");
    await expect(rpc("nota_emessa_collega", n, f)).rejects.toThrow(/permessi/);
    await expect(rpc("nota_emessa_proposta", n)).rejects.toThrow(/permessi/);
    await db.exec("select set_config('app.puo','legge',false)");
    await expect(rpc("nota_emessa_scollega", n)).rejects.toThrow(/sola lettura/);
    expect(await rpc("nota_emessa_proposta", n)).toMatchObject({ certezza: "dubbia", motivo: "senza_riferimento", fattura_id: f });
  });

  it("nota o fattura di un'altra azienda, altro cliente, altro gestionale: rifiutati", async () => {
    const n = await doc("credit_note", "NC1", "2026-11-01", 100);
    const altra = await doc("invoice", "12", "2026-10-01", 1000, { company_id: ALTRA });
    const altroCliente = await doc("invoice", "13", "2026-10-01", 1000, { client_vat_number: "99988877766" });
    await expect(rpc("nota_emessa_collega", n, altra)).rejects.toThrow(/non è disponibile/);
    await expect(rpc("nota_emessa_collega", n, altroCliente)).rejects.toThrow(/altro cliente/);
    await expect(rpc("nota_emessa_scollega", await doc("credit_note", "X", "2026-11-01", 10, { company_id: ALTRA }))).rejects.toThrow(/permessi/);
    await expect(rpc("nota_emessa_scollega", await doc("credit_note", "Y", "2026-11-01", 10, { external_provider: "fattureincloud" }))).rejects.toThrow(/importate da XML/);
  });

  it("anon non esegue niente, l'app esegue solo le quattro pubbliche, la tabella è chiusa", async () => {
    const { rows } = await db.query<{ s: string; f: string; anon: boolean; app: boolean }>(`select n.nspname s, p.proname f,
      has_function_privilege('anon',p.oid,'execute') anon, has_function_privilege('authenticated',p.oid,'execute') app
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.proname like 'nota\\_emessa\\_%'`);
    expect(rows.filter((r) => r.anon)).toEqual([]);
    expect(rows.filter((r) => r.app).map((r) => `${r.s}.${r.f}`).sort()).toEqual([
      "public.nota_emessa_collega", "public.nota_emessa_da_xml", "public.nota_emessa_proposta", "public.nota_emessa_scollega"]);
    expect((await db.query<{ v: boolean }>("select has_table_privilege('authenticated','public.note_emesse_collegamenti','select') v")).rows[0].v).toBe(false);
  });
});
