import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";

const migrazione = readFileSync("supabase/migrations/20290802100000_pos_modelli_documento.sql", "utf8");
const origine = readFileSync("supabase/migrations/20260818000001_fea_documenti_sistema.sql", "utf8");
const relazioni = readFileSync("supabase/migrations/20261015065138_documento_template_campi_pdf_e_superadmin.sql", "utf8");
const tipiPrecedenti = ["generico", "contratto", "verbale", "accettazione", "modulo", "preventivo", "sal", "ddt", "variante"];
const azienda = "00000000-0000-4000-8000-000000000001";
const altra = "00000000-0000-4000-8000-000000000002";
const modello = "00000000-0000-4000-8000-000000000010";
const modelloAltrui = "00000000-0000-4000-8000-000000000011";
let db: PGlite;
let vincoliPrima: { conname: string; definizione: string }[];
let policyPrima: unknown[];
let righePrima: unknown[];

function istruzione(fonte: string, regex: RegExp): string {
  const trovato = fonte.match(regex)?.[0];
  if (!trovato) throw new Error("Schema originale non riconosciuto: aggiornare esplicitamente la fixture");
  return trovato;
}
const tabelle = (nome: string) => istruzione(origine, new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${nome} \\([\\s\\S]*?\\n\\);`));
const policies = () => db.query("select tablename, policyname, permissive, roles, cmd, qual, with_check from pg_policies where schemaname='public' and tablename in ('documento_templates','documento_template_fields') order by tablename,policyname");

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create schema auth;
    create role authenticated;
    create role anon;
    create table auth.users(id uuid primary key);
    create table public.companies(id uuid primary key);
    create function public.get_my_company_id() returns uuid language sql stable
      as $$ select nullif(current_setting('test.company', true), '')::uuid $$;
    ${tabelle("documento_templates")}
    ${tabelle("documento_template_fields")}
    ${istruzione(relazioni, /ALTER TABLE public\.documento_templates\s+ADD CONSTRAINT documento_templates_id_company_unique[\s\S]*?;/)}
    ${istruzione(relazioni, /ALTER TABLE public\.documento_template_fields\s+ADD CONSTRAINT documento_fields_template_company_fk[\s\S]*?;/)}
    alter table public.documento_templates enable row level security;
    alter table public.documento_template_fields enable row level security;
    ${istruzione(origine, /CREATE POLICY doc_templates_company[\s\S]*?;/)}
    ${istruzione(origine, /CREATE POLICY doc_fields_company[\s\S]*?;/)}
    grant usage on schema public to authenticated, anon;
    grant select, insert, update, delete on public.documento_templates, public.documento_template_fields to authenticated;
    insert into public.companies(id) values ('${azienda}'),('${altra}');
    insert into public.documento_templates(id, company_id, nome, file_url, file_type)
      values ('${modello}', '${azienda}', 'Modello precedente', '${azienda}/modello.pdf', 'pdf'),
        ('${modelloAltrui}', '${altra}', 'Modello altra azienda', '${altra}/modello.docx', 'docx');
    insert into public.documento_template_fields(template_id, company_id, nome, etichetta, segnaposto)
      values ('${modello}', '${azienda}', 'manuale', 'Campo manuale', '{{manuale}}');
  `);
  righePrima = (await db.query("select * from public.documento_templates order by id")).rows;
  vincoliPrima = (await db.query<{ conname: string; definizione: string }>("select conname,pg_get_constraintdef(oid) definizione from pg_constraint where conrelid in ('public.documento_templates'::regclass,'public.documento_template_fields'::regclass) order by conname")).rows;
  policyPrima = (await policies()).rows;
  await db.exec(migrazione);
}, 30_000);
afterAll(async () => { await db?.close(); });

it("estende il CHECK reale senza duplicarlo e mantiene tutti i tipi precedenti", async () => {
  const check = await db.query<{ conname: string }>("select conname from pg_constraint where conrelid='public.documento_templates'::regclass and contype='c' and pg_get_constraintdef(oid) like '%tipo_doc%'");
  expect(check.rows).toEqual([{ conname: "documento_templates_tipo_doc_check" }]);
  for (const tipo of [...tipiPrecedenti, "pos"]) {
    await db.query("insert into public.documento_templates(company_id,nome,tipo_doc,file_url,file_type) values ($1,$2,$2,'test.docx','docx')", [azienda, tipo]);
  }
  await expect(db.query("insert into public.documento_templates(company_id,nome,tipo_doc,file_url,file_type) values ($1,'Invalido','altro_non_previsto','test.pdf','pdf')", [azienda])).rejects.toMatchObject({ code: "23514" });
});

it("aggiunge solo metadati nullable senza default e non modifica i modelli già registrati", async () => {
  const colonna = await db.query("select data_type,is_nullable,column_default from information_schema.columns where table_schema='public' and table_name='documento_template_fields' and column_name='fonte_pos'");
  expect(colonna.rows).toEqual([{ data_type: "text", is_nullable: "YES", column_default: null }]);
  expect((await db.query("select fonte_pos from public.documento_template_fields where nome='manuale'")).rows).toEqual([{ fonte_pos: null }]);
  expect((await db.query("select * from public.documento_templates where id in ($1,$2) order by id", [modello, modelloAltrui])).rows).toEqual(righePrima);
});

it("accetta le chiavi catalogo underscore e NULL, rifiuta codice, percorsi, spazi e chiavi troppo lunghe", async () => {
  for (const valore of [null, "azienda_ragione_sociale", "cantiere_indirizzo", "documento_revisione", "a", `a${"_".repeat(99)}`]) {
    await db.query("update public.documento_template_fields set fonte_pos=$1 where nome='manuale'", [valore]);
  }
  for (const valore of ["", "Azienda", "1azienda", "azienda.ragione_sociale", "__proto__.x", "../segreto", "azienda nome", "azienda\n", "<script>", "x';drop table t;--", `a${"_".repeat(100)}`]) {
    await expect(db.query("update public.documento_template_fields set fonte_pos=$1 where nome='manuale'", [valore]), valore).rejects.toMatchObject({ code: "23514" });
  }
  await db.exec("update public.documento_template_fields set fonte_pos=null where nome='manuale'");
});

it("conserva policy, RLS e ogni FK esistente, incluso il legame template/azienda", async () => {
  expect((await policies()).rows).toEqual(policyPrima);
  const rls = await db.query("select relname,relrowsecurity from pg_class where oid in ('public.documento_templates'::regclass,'public.documento_template_fields'::regclass) order by relname");
  expect(rls.rows).toEqual([{ relname: "documento_template_fields", relrowsecurity: true }, { relname: "documento_templates", relrowsecurity: true }]);
  const dopo = (await db.query<{ conname: string; definizione: string }>("select conname,pg_get_constraintdef(oid) definizione from pg_constraint where conrelid in ('public.documento_templates'::regclass,'public.documento_template_fields'::regclass) order by conname")).rows;
  for (const prima of vincoliPrima.filter(v => v.conname !== "documento_templates_tipo_doc_check")) expect(dopo).toContainEqual(prima);
  await expect(db.query("insert into public.documento_template_fields(template_id,company_id,nome,etichetta,segnaposto,fonte_pos) values ($1,$2,'azienda','Azienda','{{azienda}}','azienda_ragione_sociale')", [modelloAltrui, azienda])).rejects.toMatchObject({ code: "23503", constraint: "documento_fields_template_company_fk" });
});

it("un utente aziendale continua a vedere solo i propri modelli e non sposta campi verso un'altra azienda", async () => {
  await db.exec(`set test.company='${azienda}'; set role authenticated;`);
  try {
    const visibili = await db.query<{ company_id: string }>("select company_id from public.documento_templates");
    expect(visibili.rows.length).toBeGreaterThan(0);
    expect(visibili.rows.every(r => r.company_id === azienda)).toBe(true);
    expect((await db.query("select id from public.documento_templates where id=$1", [modelloAltrui])).rows).toEqual([]);
    await expect(db.query("update public.documento_template_fields set company_id=$1 where template_id=$2", [altra, modello])).rejects.toMatchObject({ code: "42501" });
  } finally { await db.exec("reset role"); }
});

it("la migrazione è solo schema: nessun DML aziendale o allargamento di privilegi, rollback conservativo documentato", () => {
  const sql = migrazione.replace(/--[^\n]*/g, "");
  expect(sql).not.toMatch(/\b(?:insert|update|delete|truncate|drop\s+(?:table|column)|create\s+policy|alter\s+policy|grant|disable\s+row\s+level)\b/i);
  expect(migrazione).toContain("ROLLBACK NON DISTRUTTIVO");
  expect(migrazione).toContain("NON eseguire DROP COLUMN, DELETE");
});
