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
it("riapre le 133 proposte, conserva unità e modello e rifiuta lo scambio di azienda", async () => {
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
    await db.exec(readFileSync("supabase/migrations/20291213120000_sport_modelli_rst.sql", "utf8"));
    await db.exec(
      readFileSync(
        "supabase/migrations/20291213121000_settori_modelli_rst.sql",
        "utf8",
      ),
    );
    expect(new Set(specialita.map((s) => s.id)).size).toBe(133);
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
