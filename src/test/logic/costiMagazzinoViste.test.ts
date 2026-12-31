/// <reference types="node" />
// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { COLONNE_MATRICOLA, selectSenzaCostiMagazzino, urlCostiMagazzino } from "@/lib/magazzino/letturaCostiMagazzino";

const base = "https://example.supabase.co/rest/v1/";
const TABELLE = ["warehouse_stock", "warehouse_movements", "stock_units"];

describe("il browser legge i costi di magazzino dalle viste", () => {
  it("letture sulle viste, scritture e funzioni sulle tabelle", () => {
    for (const t of TABELLE) {
      for (const m of ["GET", "HEAD"]) expect(new URL(urlCostiMagazzino(`${base}${t}?select=*&id=eq.1`, m)).pathname).toBe(`/rest/v1/${t}_visibili`);
      for (const m of ["POST", "PATCH", "DELETE"]) expect(new URL(urlCostiMagazzino(`${base}${t}?id=eq.1`, m)).pathname).toBe(`/rest/v1/${t}`);
    }
    expect(urlCostiMagazzino(`${base}rpc/warehouse_stock`)).toBe(`${base}rpc/warehouse_stock`);
    const una = urlCostiMagazzino(`${base}warehouse_stock?select=id`);
    expect(urlCostiMagazzino(una)).toBe(una);
  });
  it("riscrive gli embed tenendo nome e collegamento", () => {
    expect(selectSenzaCostiMagazzino("*,stock_item:warehouse_stock!stock_units_stock_item_id_fkey(id,name),stock_units(id)"))
      .toBe("*,stock_item:warehouse_stock_visibili!stock_units_stock_item_id_fkey(id,name),stock_units:stock_units_visibili(id)");
    const u = new URL(urlCostiMagazzino(`${base}tasks?select=id,stock_item:warehouse_stock(name)`, "PATCH"));
    expect(u.pathname).toBe("/rest/v1/tasks");
    expect(u.searchParams.get("select")).toBe("id,stock_item:warehouse_stock_visibili(name)");
  });
  it("nessuna scrittura chiede indietro il costo, e COLONNE_MATRICOLA non lo contiene", () => {
    expect(COLONNE_MATRICOLA.split(",")).not.toContain("purchase_price");
    const errati: string[] = [];
    const giro = (d: string) => { for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) { if (n !== "test") giro(p); continue; }
      if (!/\.tsx?$/.test(n)) continue;
      const s = readFileSync(p, "utf8");
      for (const m of s.matchAll(/from\(\s*["'](warehouse_stock|warehouse_movements|stock_units)["']\s*\)\s*\.(insert|update|upsert|delete)\(/g)) {
        const resto = s.slice(m.index! + m[0].length, m.index! + m[0].length + 1500), fine = resto.search(/;\s*\n/);
        for (const x of (fine >= 0 ? resto.slice(0, fine) : resto).matchAll(/\.select\(([^)]*)\)/g))
          if (!x[1].trim() || /\*|unit_cost|purchase_price|medio_prima/.test(x[1])) errati.push(`${p}: ${x[0]}`);
      }
    } };
    giro(join(process.cwd(), "src"));
    expect(errati).toEqual([]);
  });
});

describe("le viste danno il costo solo a chi può", () => {
  const db = new PGlite();
  const A = "10000000-0000-4000-8000-000000000001", B = "10000000-0000-4000-8000-000000000002";
  const migrazione = readFileSync("supabase/migrations/20300212090000_costi_magazzino_viste.sql", "utf8");
  beforeAll(async () => {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; create schema private; grant usage on schema auth, private to authenticated, service_role;
      create function auth.role() returns text stable language sql as $$ select coalesce(nullif(current_setting('test.ruolo',true),''),'authenticated') $$;
      create function auth.uid() returns uuid stable language sql as $$ select '${A}'::uuid $$;
      create function public.utente_super_admin() returns boolean stable language sql as $$ select current_setting('test.chi',true)='super' $$;
      create function public.utente_e_cliente_esterno() returns boolean stable language sql as $$ select current_setting('test.chi',true)='cliente' $$;
      create function public.get_my_company_id() returns uuid stable language sql as $$ select '${A}'::uuid $$;
      create function public.aziende_area(p text[]) returns uuid[] stable language sql as $$ select case when current_setting('test.chi',true)='acquisti' and 'can_manage_purchasing'=any(p) then array['${A}'::uuid] else '{}' end $$;
      create function private.vede_totali(c uuid, cosa text) returns boolean stable language sql as $$ select current_setting('test.chi',true)='costi' and c='${A}' and cosa='costi' $$;
      create table companies(id uuid primary key);
      create table warehouse_stock(id int8, company_id uuid, name text, unit_cost numeric);
      create table warehouse_movements(id int8, company_id uuid, quantity numeric, unit_cost numeric, medio_prima numeric);
      create table stock_units(id int8, company_id uuid, serial_number text, purchase_price numeric);
      alter table warehouse_stock alter id type uuid using gen_random_uuid(); alter table warehouse_movements alter id type uuid using gen_random_uuid(); alter table stock_units alter id type uuid using gen_random_uuid();
      create function public.warehouse_movement_snapshot_unit_cost() returns trigger language plpgsql as $$ begin return new; end $$;
      insert into companies values ('${A}'),('${B}');
      insert into warehouse_stock values (gen_random_uuid(),'${A}','Cavo',4),(gen_random_uuid(),'${B}','Tubo',9);
      insert into warehouse_movements values (gen_random_uuid(),'${A}',1,4,3);
      insert into stock_units values (gen_random_uuid(),'${A}','S1',70);
      alter table warehouse_stock enable row level security;
      create policy mie on warehouse_stock for select to authenticated using (company_id='${A}' or current_setting('test.chi',true)='super');
      grant select on all tables in schema public to authenticated;`);
    await db.exec(`begin;${migrazione};commit;`);
    await db.exec(`begin;${migrazione};commit;`); // si può rilanciare
  });
  afterAll(async () => { await db.close(); });
  const leggi = async (chi: string) => {
    await db.exec(`set test.chi='${chi}'; set role authenticated;`);
    try {
      const r = await db.query<Record<string, string | null>>(`select (select string_agg(coalesce(unit_cost::text,'-'),',' order by name) from warehouse_stock_visibili) articoli,
        (select coalesce(unit_cost::text,'-')||'/'||coalesce(medio_prima::text,'-') from warehouse_movements_visibili) movimento,
        (select coalesce(purchase_price::text,'-') from stock_units_visibili) matricola`);
      return r.rows[0];
    } finally { await db.exec("reset role"); }
  };
  it("costi e acquisti vedono il costo, solo sulle righe della propria azienda", async () => {
    for (const chi of ["costi", "acquisti"]) expect(await leggi(chi)).toEqual({ articoli: "4", movimento: "4/3", matricola: "70" });
    expect((await leggi("super")).articoli).toBe("4,9");
  });
  it("chi non ha il permesso e il cliente leggono le righe senza costo", async () => {
    for (const chi of ["magazzino", "cliente"]) expect(await leggi(chi)).toEqual({ articoli: "-", movimento: "-/-", matricola: "-" });
  });
  it("anon non legge le viste", async () => {
    const r = await db.query("select has_table_privilege('anon','warehouse_stock_visibili','select') a, has_function_privilege('anon','private.magazzino_costo_articolo(uuid)','execute') f");
    expect(r.rows[0]).toEqual({ a: false, f: false });
  });
});
