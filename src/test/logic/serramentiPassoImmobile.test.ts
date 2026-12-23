/** Il passo «Immobile e contenuti» risulta fatto solo se qualcuno ci ha scritto qualcosa di questo lavoro. */
import { describe, expect, it } from "vitest";
import { isWizardStepComplete } from "@/pages/azienda/serramenti/SerramentiWizard/helpers";
import { nuovaAnalisiIntervento } from "@/lib/serramenti/analisiIntervento";
import type { SrProgettoRow } from "@/types/serramenti";

const DEL_MODELLO = [{ titolo: "Spifferi", descrizione: "Aria fredda" }];
const fatto = (form: Record<string, unknown>) =>
  isWizardStepComplete("immobile", { tipo_intervento: "sostituzione", ...form } as Partial<SrProgettoRow>);
const daModello = (form: Record<string, unknown>) =>
  fatto({ modello_snapshot: { template: { esigenze_default: DEL_MODELLO, soluzione_default: DEL_MODELLO, perche_noi_default: ["Posa nostra"] } }, ...form });

describe("passo Immobile dei Serramenti", () => {
  it("col solo tipo di partenza non è fatto", () => {
    expect(fatto({})).toBe(false);
    expect(fatto({ cantiere_piano: "  ", esigenze: [], soluzione: [{ titolo: "", descrizione: "" }] })).toBe(false);
  });
  it("le voci portate dal modello non bastano, quelle cambiate sì", () => {
    // Il database può restituire le chiavi in un altro ordine.
    const uguali = [{ descrizione: "Aria fredda", titolo: "Spifferi" }];
    expect(daModello({ esigenze: uguali, soluzione: uguali, perche_noi: ["Posa nostra"] })).toBe(false);
    expect(daModello({ esigenze: [...uguali, { titolo: "Rumore", descrizione: "" }] })).toBe(true);
    expect(daModello({ perche_noi: ["Posa nostra", "Garanzia 10 anni"] })).toBe(true);
  });
  it("piano, altro tipo, esigenze scelte o analisi attiva: è fatto", () => {
    expect(fatto({ cantiere_piano: "3°" })).toBe(true);
    expect(fatto({ tipo_intervento: "ristrutturazione" })).toBe(true);
    expect(fatto({ esigenze: DEL_MODELLO })).toBe(true);
    expect(fatto({ analisi_intervento: nuovaAnalisiIntervento() })).toBe(true);
    expect(fatto({ analisi_intervento: { ...nuovaAnalisiIntervento(), attiva: false } })).toBe(false);
  });
});
