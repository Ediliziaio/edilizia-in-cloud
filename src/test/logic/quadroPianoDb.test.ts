// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("impostazioni per azienda e modello, senza scritture trasversali", async () => {
  const db = new PGlite();
  try {
    const a = "00000000-0000-4000-8000-000000000001";
    const b = "00000000-0000-4000-8000-000000000002";
    await db.exec(`
      create role authenticated; create role anon; create schema auth; create schema private; grant usage on schema private to authenticated;
      create function auth.uid() returns uuid language sql as $$select '${a}'::uuid$$;
      create function public.has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$
        select $1 = $3 and $2 = 'can_edit_settings_orders'$$;
      create table public.company_commesse_generali_settings(company_id uuid primary key, updated_by uuid, updated_at timestamptz);
      insert into public.company_commesse_generali_settings(company_id) values ('${a}'), ('${b}');
    `);
    const sql = readFileSync("supabase/migrations/20291225111000_preferenze_quadro_piano.sql", "utf8");
    await db.exec(sql);
    await db.exec(sql);
    const permessi = readFileSync("supabase/migrations/20291225111100_quadro_piano_permessi.sql","utf8");
    await db.exec(permessi);
    await db.exec(permessi);
    expect((await db.query("select prosecdef from pg_proc where oid = 'public.salva_quadro_piano(uuid,text,text,text,boolean,boolean)'::regprocedure")).rows).toEqual([{prosecdef:false}]);
    const salva = (azienda: string, modello: string) =>
      db.query("select public.salva_quadro_piano($1,$2,'tutte','costi',true,false)", [azienda, modello]);
    await db.exec("set role anon");
    await expect(salva(a, "appalto")).rejects.toMatchObject({ code: "42501" });
    await db.exec("set role authenticated");
    await expect(salva(b, "appalto")).rejects.toMatchObject({ code: "42501" });
    await expect(salva(a, "errato")).rejects.toMatchObject({ code: "22023" });
    await salva(a, "sviluppo");
    await salva(a, "appalto");
    await db.exec("reset role");
    const rows = (
      await db.query("select quadro_piano from company_commesse_generali_settings order by company_id")
    ).rows;
    const scelte = { vista: "tutte", base: "costi", iva: true, picco: false };
    expect(rows).toEqual([{ quadro_piano: { sviluppo: scelte, appalto: scelte } }, { quadro_piano: {} }]);
  } finally {
    await db.close();
  }
}, 60000);
