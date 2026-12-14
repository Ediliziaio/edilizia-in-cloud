// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { sports } from "@/lib/moduli-vendita/sportCatalog";
import { sportPhotos } from "@/lib/moduli-vendita/sportEditorial";
import { buildRstModulePreview, createFullRstTemplate } from "@/lib/moduli-vendita/fullRstModules";
import { prepareModulePhotoRefresh } from "@/lib/moduli-vendita/modulePhotography";
import { loadLocalRstTemplate, saveLocalRstTemplate } from "@/lib/moduli-vendita/localRstTemplates";
import { creaModelloPreventivo, leggiModelloPreventivo } from "@/lib/moduli/modelloPreventivo";
import type { RstTemplatePdf } from "@/types/ristrutturazione";

vi.mock("@/lib/moduli-vendita/archivioModelli", () => ({ archivioModelliAzienda: {} }));
const company = "e1000000-0000-4000-8000-000000000001";
const other = "e2000000-0000-4000-8000-000000000002";
const base = {company_id: company, color_primary: "#123456"} as RstTemplatePdf;
describe.each(sports)("Sport $id", sport => {
  it("preserva modifiche, rimozioni, ordine e isolamento dopo aggiornamento e riapertura", () => {
    const {id} = sport;
    const t = createFullRstTemplate(base, id);
    const photos = Object.values(sportPhotos(sport));
    expect(new Set(photos).size).toBe(photos.length);
    expect(t.faq).toHaveLength(6);
    expect(t.cover_title).toBe(sport.hero);
    expect(t.color_primary).toBe(base.color_primary);
    expect(JSON.stringify(t)).not.toMatch(/appartamento|bagno|cucina|abitazione|Green Sport/i);
    const data = new Map<string,string>();
    const storage = { getItem: (k:string) => data.get(k) ?? null, setItem: (k:string,v:string) => {data.set(k,v);} };
    t.cover_title = "Titolo personalizzato";
    t.percorso.reverse();
    t.pdf_ordine_capitoli!.reverse();
    t.pdf_ordine_capitoli![1].visibile = false;
    const blocks = t.pdf_blocchi!;
    blocks.protezione = {foto: [], senzaFoto:true};
    blocks.controlli = {foto:["/mia.jpg"], titolo:"Controlli aziendali"};
    const old = {foto:["/pdf-stock/sport/vecchia.jpg"], senzaFoto:false};
    Object.assign(blocks.modulo_defaults as object,{documenti:old,controlli:old,protezione:old});
    blocks.documenti = {...old,titolo:"Schede concordate"};
    const refreshed = prepareModulePhotoRefresh(blocks, "ristrutturazione", id);
    expect(refreshed.added).toBe(1);
    expect(refreshed.blocks.documenti).toMatchObject({titolo:"Schede concordate",foto:[sportPhotos(sport).documenti]});
    expect(refreshed.blocks.protezione).toEqual(blocks.protezione);
    expect(refreshed.blocks.controlli).toEqual(blocks.controlli);
    const saved = saveLocalRstTemplate(company,id,{...t,pdf_blocchi:refreshed.blocks},null,storage);
    expect(loadLocalRstTemplate(other,id,storage)).toBeNull();
    const copy = loadLocalRstTemplate(company,id,storage)!;
    expect(copy).toEqual(saved);
    const snapshot = creaModelloPreventivo("ristrutturazione",company,id,copy.template);
    const reopened = leggiModelloPreventivo("ristrutturazione",structuredClone(snapshot),company);
    expect(reopened?.template).toMatchObject({cover_title:t.cover_title, percorso:t.percorso, pdf_ordine_capitoli:t.pdf_ordine_capitoli});
    expect(() => leggiModelloPreventivo("ristrutturazione",snapshot,other)).toThrow();
  });
});
it("applica il vincolo RST, duplica i modelli e rifiuta copie fra aziende", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create table rst_progetti(company_id uuid, modello_snapshot jsonb);
      create function fixture() returns trigger language plpgsql as $$begin return new; end$$;
      create trigger preventivo_modello_immutabile before update on rst_progetti for each row execute function fixture();`);
    await db.exec(readFileSync("supabase/migrations/20291214180101_sport_modelli_rst.sql","utf8"));
    for (const {id} of sports) {
      const snapshot = creaModelloPreventivo("ristrutturazione",company,id,createFullRstTemplate(base,id));
      await db.query("insert into rst_progetti values ($1,$2)",[company,JSON.stringify(snapshot)]);
    }
    await db.exec("insert into rst_progetti select * from rst_progetti");
    expect((await db.query("select count(*)::int as n from rst_progetti")).rows).toEqual([{n:36}]);
    await expect(db.query("insert into rst_progetti select $1, modello_snapshot from rst_progetti",[other])).rejects.toThrow(/rst_progetti_modello_valido/);
  } finally { await db.close(); }
},30000);

it.each([
  ["sport-padel", 200, 38200],
  ["sport-calcio-rinnovo", 800, 34890],
  ["sport-indoor", 600, 37430],
] as const)("verifica superfici e imponibile di esempio per %s", (id, mq, imponibile) => {
  const { progetto, computo } = buildRstModulePreview(company,createFullRstTemplate(base,id),id);
  expect(computo.some(r => r.unita_misura === "mq" && r.quantita === mq)).toBe(true);
  expect(progetto.totale_imponibile).toBe(imponibile);
});
