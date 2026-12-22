// I due colori di «Marchio e colori» nei documenti: titoli nel marchio, evidenze nel secondario. La regola che non si
// tocca: chi non ha scelto un secondario ritrova i documenti identici a prima.
import { describe, expect, it } from "vitest";
import { accentoDocumento, cssDocumento, evidenzaDocumento } from "../../../supabase/functions/_shared/stileDocumenti";
import { coloriHtml } from "../../../supabase/functions/_shared/vesteHtml";
import { COLORE_FATTURA_DI_SERIE, contrasto, testoSuChiaro } from "../../../supabase/functions/_shared/temaColori";
import { temaFattura } from "../../../supabase/functions/_shared/documentoFiscaleVista";
import { intestazioneDa } from "../../../supabase/functions/_shared/datiSocietari";
import { TAVOLOZZA_DI_SERIE, tavolozzaPdf } from "@/components/orders/generali/pdf/tavolozza";

const BLU = "#1E3A8A";
const VERDE = "#16A34A";

describe("senza un secondario non cambia niente", () => {
  it("fattura: il colore scelto in Fatturazione, o l'azzurro di serie", () => {
    for (const colore of [null, COLORE_FATTURA_DI_SERIE, "#dc2626"]) {
      const prima = temaFattura(colore);
      expect(temaFattura(colore, { brand_primary_color: BLU, brand_secondary_color: null })).toEqual(prima);
      expect(prima.evidenza).toBe(prima.accento);
    }
  });
  it("verbali e contratti: evidenza e accento coincidono", () => {
    expect(evidenzaDocumento({ coloreAzienda: BLU })).toBe(accentoDocumento({ coloreAzienda: BLU }));
    const c = coloriHtml("azienda", { colore_primario: "#0F766E", colore_marchio: BLU, colore_secondario: null });
    expect(c.evidenza).toBe(c.accento);
    expect(cssDocumento(BLU)).toBe(cssDocumento(BLU, BLU));
  });
  it("commessa generale e uscite di magazzino: blu e arancio di serie", () => {
    expect(tavolozzaPdf(null)).toEqual(TAVOLOZZA_DI_SERIE);
    expect(tavolozzaPdf({ colore: BLU, coloreSecondario: null })).toEqual(TAVOLOZZA_DI_SERIE);
  });
  it("la testata unica porta i colori solo quando c'è la coppia", () => {
    expect(intestazioneDa({ name: "A", brand_primary_color: BLU, brand_secondary_color: null }, null)).not.toHaveProperty("colore");
    expect(intestazioneDa({ name: "A", brand_primary_color: BLU, brand_secondary_color: VERDE }, null))
      .toMatchObject({ colore: BLU, coloreSecondario: VERDE });
  });
});

describe("con due colori", () => {
  const marchio = { brand_primary_color: BLU, brand_secondary_color: VERDE };
  it("la fattura segue l'azienda solo se lì nessuno ha scelto un altro colore", () => {
    expect(temaFattura(COLORE_FATTURA_DI_SERIE, marchio)).toMatchObject({ accento: BLU, evidenza: VERDE });
    expect(temaFattura(BLU, marchio)).toMatchObject({ accento: BLU, evidenza: VERDE });
    expect(temaFattura("#DC2626", marchio)).toMatchObject({ accento: "#DC2626", evidenza: "#DC2626" });
  });
  it("il secondario si scurisce quanto serve per leggersi su bianco", () => {
    const e = evidenzaDocumento({ coloreAzienda: BLU, secondarioAzienda: "#FACC15" });
    expect(e).toBe(testoSuChiaro("#FACC15"));
    expect(contrasto(e, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
  });
  it("un modello con un colore suo, o una veste propria, resta a un colore", () => {
    const proprio = "#7E22CE";
    expect(evidenzaDocumento({ coloreModello: proprio, coloreAzienda: BLU, secondarioAzienda: VERDE })).toBe(proprio);
    expect(evidenzaDocumento({ coloreVeste: "#B91C1C", coloreAzienda: BLU, secondarioAzienda: VERDE })).toBe("#B91C1C");
  });
  it("sulle fasce piene il testo bianco e le evidenze si leggono", () => {
    const t = tavolozzaPdf({ colore: "#FACC15", coloreSecondario: "#1E293B" });
    expect(contrasto(t.navy, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
    expect(contrasto(t.orangeSuFascia, t.navy)).toBeGreaterThanOrEqual(3);
  });
});
