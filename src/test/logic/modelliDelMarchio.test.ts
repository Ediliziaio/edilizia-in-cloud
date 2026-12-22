import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { coloriPerSeguire, coloriSuoi, FAMIGLIA_CLASSICI, FAMIGLIE_MODULI, modelliDelMarchio } from "@/lib/marchio/modelliDelMarchio";
import { coloreDelDocumento, secondarioDelDocumento } from "@/components/preventivi/pdf/adattatoreEdile";
import { coloriFotovoltaico, coloreDelDocumento as coloreComune } from "../../../supabase/functions/_shared/temaColori";
import { colorePreventivo } from "../../../supabase/functions/_shared/blocchiModelloPreventivo";

const marchio = { primario: "#166534", secondario: "#CA8A04" };
const famiglia = (tabella: string) => FAMIGLIE_MODULI.find((f) => f.tabella === tabella)!;
const bagni = famiglia("bgn_template_pdf");

describe("quali modelli seguono il marchio", () => {
  it("un modello mai toccato, vuoto o già del colore del marchio lo segue", () => {
    expect(coloriSuoi(bagni, { color_primary: "#1E3A5F", color_secondary: "#F97316" }, marchio)).toEqual([]);
    expect(coloriSuoi(bagni, { color_primary: null, color_secondary: null }, marchio)).toEqual([]);
    expect(coloriSuoi(bagni, { color_primary: "#166534", color_secondary: "#ca8a04" }, marchio)).toEqual([]);
  });

  it("un colore scelto nel modello si vede, principale o secondario, e una volta sola se è lo stesso", () => {
    expect(coloriSuoi(bagni, { color_primary: "#1F4E5F", color_secondary: "#1F4E5F" }, marchio)).toEqual(["#1F4E5F"]);
    expect(coloriSuoi(bagni, { color_primary: "#1E3A5F", color_secondary: "#DC2626" }, marchio)).toEqual(["#DC2626"]);
  });

  it("dopo «Usa i colori del marchio» nessuna famiglia ha più colori suoi", () => {
    for (const f of [FAMIGLIA_CLASSICI, ...FAMIGLIE_MODULI]) expect(coloriSuoi(f, coloriPerSeguire(f), marchio), f.nome).toEqual([]);
  });

  it("e i PDF escono davvero coi colori del marchio", () => {
    const azienda = { colore_marca: marchio.primario, colore_secondario: marchio.secondario };
    const edile = coloriPerSeguire(bagni);
    expect(coloreDelDocumento(edile.color_primary, marchio.primario)).toBe("#166534");
    expect(secondarioDelDocumento({ primario: edile.color_primary, secondario: edile.color_secondary }, azienda)).toBe("#CA8A04");
    const sr = famiglia("sr_template_pdf");
    expect(coloreComune(coloriPerSeguire(sr).colore_primario, marchio.primario, "#2D7D5C")).toBe("#166534");
    const fv = coloriFotovoltaico(coloriPerSeguire(famiglia("fv_template_pdf")), { brand_primary_color: marchio.primario, brand_secondary_color: "#B45309" });
    expect(fv).toEqual({ colore_primario: "#166534", colore_accento: "#B45309" });
    expect(colorePreventivo(coloriPerSeguire(FAMIGLIA_CLASSICI).primary_color, marchio.primario, [])).toBe("#166534");
  });

  it("tiene da parte com'era il modello, per annullare", () => {
    const [m] = modelliDelMarchio([{ famiglia: bagni, righe: [{ id: "1", color_primary: "#1F4E5F", color_secondary: null, pdf_cover_bg_color: "#143640" }] }], marchio);
    expect(m.prima).toEqual({ color_primary: "#1F4E5F", color_secondary: null, pdf_cover_bg_color: "#143640" });
    expect(m).toMatchObject({ nome: "Bagni", daTradurre: true });
  });

  it("ogni colonna chiesta esiste davvero nel database", () => {
    const tipi = readFileSync("src/integrations/supabase/types.ts", "utf8");
    for (const f of [FAMIGLIA_CLASSICI, ...FAMIGLIE_MODULI]) {
      const riga = tipi.split(`\n      ${f.tabella}: {\n        Row: {`)[1]?.split("\n        }")[0] ?? "";
      for (const c of Object.keys(coloriPerSeguire(f))) expect(riga, `${f.tabella}.${c}`).toContain(`\n          ${c}: `);
    }
  });
});
