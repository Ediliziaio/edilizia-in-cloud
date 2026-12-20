// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { specialita } from "@/lib/moduli-vendita/settori";
import {
  createFullRstTemplate,
  buildRstModulePreview,
} from "@/lib/moduli-vendita/fullRstModules";
import {
  creaModelloPreventivo,
  leggiModelloPreventivo,
} from "@/lib/moduli/modelloPreventivo";
import type { RstTemplatePdf } from "@/types/ristrutturazione";
vi.mock("@/lib/moduli-vendita/archivioModelli", () => ({
  archivioModelliAzienda: {},
}));
it("riapre le 473 proposte, conserva unità e modello e rifiuta lo scambio di azienda", async () => {
  const db = new PGlite();
  const company = crypto.randomUUID();
  try {
    const migration = readFileSync("supabase/migrations/20280925231500_modelli_preventivo_moduli_edili.sql", "utf8");
    const trigger = migration.match(/create or replace function public\.preventivo_modello_immutabile\(\)[\s\S]*?\$\$;/i);
    if (!trigger) throw new Error("Funzione di protezione dei modelli assente");
    await db.exec(`
      create table rst_progetti(company_id uuid, modello_snapshot jsonb);
      ${trigger[0]}
      create trigger preventivo_modello_immutabile before update of modello_snapshot on rst_progetti
      for each row execute function public.preventivo_modello_immutabile();
    `);
    await db.exec(readFileSync("supabase/migrations/20291214180101_sport_modelli_rst.sql", "utf8"));
    await db.exec(
      readFileSync(
        "supabase/migrations/20291214180102_settori_modelli_rst.sql",
        "utf8",
      ),
    );
    await db.exec(readFileSync("supabase/migrations/20291214210101_servizi_modelli_rst.sql", "utf8"));
    expect(new Set(specialita.map((s) => s.id)).size).toBe(473);
    for (const s of specialita) {
      const t = createFullRstTemplate(
        { company_id: company } as RstTemplatePdf,
        s.id,
      );
      const preview = buildRstModulePreview(company, t, s.id);
      expect(preview.computo[1].unita_misura).toBe(s.unit);
      const model = creaModelloPreventivo("ristrutturazione", company, s.id, t);
      expect(
        leggiModelloPreventivo(
          "ristrutturazione",
          JSON.parse(JSON.stringify(model)),
          company,
        )?.modelId,
      ).toBe(s.id);
      await db.query("insert into rst_progetti values ($1,$2)", [
        company,
        JSON.stringify(model),
      ]);
    }
    await expect(db.query("update rst_progetti set modello_snapshot=null")).rejects.toThrow(/non può essere sostituito/);
    await expect(
      db.query(
        "insert into rst_progetti select $1, modello_snapshot from rst_progetti limit 1",
        [crypto.randomUUID()],
      ),
    ).rejects.toThrow(/rst_progetti_modello_valido/);
  } finally {
    await db.close();
  }
}, 60000);

it("imposta il solo computo alla creazione, lasciando intatte le aziende precedenti", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create table companies(id uuid primary key);
      create table company_modulo_preferenze(company_id uuid references companies(id), modulo_slug text, visibile boolean, primary key(company_id,modulo_slug));
      insert into companies values ('00000000-0000-0000-0000-000000000001');
      insert into company_modulo_preferenze select id,'area:sport',true from companies;
    `);
    await db.exec(readFileSync("supabase/migrations/20291214210102_nuove_aziende_computo.sql","utf8"));
    await db.exec("insert into companies values ('00000000-0000-0000-0000-000000000002')");
    expect((await db.query("select right(company_id::text,1) as id, modulo_slug, visibile from company_modulo_preferenze order by company_id")).rows).toEqual([
      {id:"1",modulo_slug:"area:sport",visibile:true},
      {id:"2",modulo_slug:"default:aree",visibile:false}
    ]);
  } finally { await db.close(); }
}, 30000);

it("usa immagini distinte e coerenti con il settore nelle sei sezioni interne e nella libreria", () => {
  for (const s of specialita) {
    const modello = createFullRstTemplate({company_id:"demo"} as RstTemplatePdf, s.id);
    const blocchi = modello.pdf_blocchi as Record<string, {foto?:string[]}>;
    const immagini = ["comeFunziona","compreso","protezione","controlli","documenti","diario","pagina_chiusura"]
      .map(key => blocchi[key].foto?.[0]);
    const urls = [modello.pdf_cover_image_url, ...immagini];
    expect(new Set(urls).size).toBe(8);
    expect(immagini.filter(url=>url?.startsWith("/pdf-stock/fasi/"+s.area.id+"-"))).toHaveLength(4);
    expect((modello.pdf_blocchi?.modulo_foto as {url:string}[]).map(f=>f.url).sort()).toEqual(urls.sort());
  }
});
