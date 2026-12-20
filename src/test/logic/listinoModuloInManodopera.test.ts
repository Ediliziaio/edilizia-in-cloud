import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  campiConCapitoloListino,
  capitoloDellaTariffa,
  listinoModuloDellaTariffa,
  moduloDaSlug,
  moduloDiArea,
  percorsoManodoperaDelModulo,
} from "@/lib/tariffe/listinoModulo";

/**
 * Il listino lavorazioni dei moduli (ristrutturazione, bagni…) è lo specchio di «Manodopera e
 * servizi» (migrazioni 20291221163742 e 20291221191742): una sola pagina, divisa per area e
 * capitolo. Qui la parte del browser, più i punti fermi delle migrazioni.
 */
describe("listino dei moduli dentro Manodopera e servizi", () => {
  it("riconosce le aree di modulo con gli stessi sinonimi del database", () => {
    expect(moduloDiArea("ristrutturazione")).toBe("rst");
    expect(moduloDiArea("Ristrutturazioni")).toBe("rst");
    expect(moduloDiArea("bagno")).toBe("bgn");
    expect(moduloDiArea("pompe_calore")).toBe("idr");
    expect(moduloDiArea("serramentista")).toBeNull();
    expect(moduloDiArea(null)).toBeNull();
  });

  it("legge la marcatura e il capitolo", () => {
    const t = { custom_field_values: { _listino_modulo: { modulo: "rst", capitolo: "DEMOLIZIONE", unita: "m²" } } };
    expect(listinoModuloDellaTariffa(t)).toEqual({ modulo: "rst", capitolo: "DEMOLIZIONE", unita: "m²" });
    expect(capitoloDellaTariffa(t)).toBe("DEMOLIZIONE");
    expect(listinoModuloDellaTariffa({ custom_field_values: { _listino_modulo: { modulo: "xyz" } } })).toBeNull();
    expect(capitoloDellaTariffa({ custom_field_values: { _prezzario: { capitolo_nome: "Scavi" } } })).toBe("Scavi");
  });

  it("le vecchie pagine del listino portano a Manodopera e servizi filtrata sull'area", () => {
    expect(percorsoManodoperaDelModulo("rst")).toBe("/azienda/impostazioni/tariffe?area=ristrutturazione");
    expect(percorsoManodoperaDelModulo("bgn")).toBe("/azienda/impostazioni/tariffe?area=bagni");
    expect(moduloDaSlug("piscine")).toBe("pis");
    expect(moduloDaSlug("serramenti")).toBeNull();
  });

  it("il capitolo si salva sulla voce nuova, sul cambio d'area e sulle voci già nel listino", () => {
    const nuova = campiConCapitoloListino({ _gruppo_lavorazione: "posa" }, { area: "ristrutturazione", nuova: true, areaCambiata: false, capitolo: "Finiture" });
    expect(nuova).toEqual({ _gruppo_lavorazione: "posa", _listino_modulo: { modulo: "rst", capitolo: "Finiture", unita: null } });

    const marcata = { _listino_modulo: { modulo: "rst", capitolo: "A", unita: "m²" } };
    expect(campiConCapitoloListino(marcata, { area: "ristrutturazione", nuova: false, areaCambiata: false, capitolo: "B" }))
      .toEqual({ _listino_modulo: { modulo: "rst", capitolo: "B", unita: "m²" } });
  });

  it("una voce vecchia non marcata, salvata senza cambiare area, non entra nel listino", () => {
    const vecchia = { _gruppo_lavorazione: "posa" };
    expect(campiConCapitoloListino(vecchia, { area: "ristrutturazione", nuova: false, areaCambiata: false, capitolo: "" })).toBe(vecchia);
    expect(campiConCapitoloListino(vecchia, { area: "serramentista", nuova: true, areaCambiata: false, capitolo: "X" })).toBe(vecchia);
  });

  it("le migrazioni tengono lo specchio, la marcatura sull'area e le funzioni chiuse ad anon", () => {
    const sql = readFileSync("supabase/migrations/20291221191742_listino_moduli_specchio_manodopera.sql", "utf8");
    expect(sql).toMatch(/create trigger listino_moduli_segue_tariffa\s+after insert or update or delete on public\.tariffe_aziendali/);
    expect(sql).toMatch(/create trigger listino_modulo_marca_area\s+before insert or update of vertical_associato/);
    // Una voce vecchia salvata senza cambiare area non entra nel listino.
    expect(sql).toContain("new.vertical_associato is not distinct from old.vertical_associato");
    expect(sql).toContain("revoke all on function public.listino_modulo_porta_in_manodopera(text, uuid) from public, anon;");
    expect(sql).toContain("revoke all on function public.listini_moduli_da_portare(uuid) from public, anon;");
  });

  it("le rotte /azienda/<modulo>/listino reindirizzano e non caricano più le pagine", () => {
    const rotte = readFileSync("src/routes/companyRoutes.tsx", "utf8");
    for (const [slug, modulo] of [["ristrutturazione", "rst"], ["bagni", "bgn"], ["tetti", "tet"], ["climatizzazione", "clm"], ["elettrico", "ele"], ["termoidraulico", "idr"], ["pavimenti", "pav"], ["piscine", "pis"]]) {
      expect(rotte).toContain(`<Route path="${slug}/listino" element={<Navigate to={percorsoManodoperaDelModulo("${modulo}")} replace />} />`);
    }
    expect(rotte).not.toMatch(/RistrutturazioneListino|BagniListino\b/);
  });
});
