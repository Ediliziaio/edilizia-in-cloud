// Vocale di rapportino finito sullo scontrino in sospeso (07/12/2026).
import { describe, expect, it } from "vitest";
import { parlaDiSpesa, datiScontrino, scontrinoGiaRegistrato } from "../../../supabase/functions/whatsapp-ai-processor/scontriniInConversazione";

describe("lo scontrino solo se si parla di soldi", () => {
  it("il vocale del rapportino non è una spesa", () => {
    expect(parlaDiSpesa("[Audio trascritto]: Buongiorno! Oggi ho lavorato sette ore nel cantiere di Via Manzoni. Ho finito il massetto nel bagno. Domani ci servono ancora due sacchi di adesivo.", false)).toBe(false);
  });
  it("le spese vere sì", () => {
    for (const t of ["Ho speso 45 euro di gasolio", "L'ho pagato io", "scontrino della ferramenta", "25,00 di viti", "ricevuta del parcheggio", "€ 12 di nastro"]) {
      expect(parlaDiSpesa(t, false)).toBe(true);
    }
  });
  it("con una foto vale sempre (la legge la lettura del documento)", () => {
    expect(parlaDiSpesa(null, true)).toBe(true);
  });
});

describe("dettoScontrino: la parola di chi manda la foto", () => {
  it("scontrino o pagato da me → scontrino, non bolla", async () => {
    const { dettoScontrino } = await import("../../../supabase/functions/whatsapp-ai-processor/scontriniInConversazione");
    expect(dettoScontrino("scontrino del ferramenta, pagato da me")).toBe(true);
    expect(dettoScontrino("l'ho pagato io")).toBe(true);
    expect(dettoScontrino("Ricevuta fiscale del benzinaio")).toBe(true);
    expect(dettoScontrino("bolla della ferramenta")).toBe(false);
    expect(dettoScontrino("scontrino e bolla insieme")).toBe(false);
    expect(dettoScontrino("ha pagato l'azienda")).toBe(false);
    expect(dettoScontrino("materiale arrivato in cantiere")).toBe(false);
  });
});

describe("scontrino già caricato (08/12/2026)", () => {
  const filtri: string[] = [];
  const ctx = (righe: unknown[]) => {
    filtri.length = 0;
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "not", "ilike", "gt", "order", "or"]) q[m] = (...a: unknown[]) => { filtri.push(`${m}:${a.join("=")}`); return q; };
    q.limit = async () => ({ data: righe, error: null as unknown });
    return { supabase: { from: () => q }, company_id: "c", user_id: "u", employee_id: null } as never;
  };
  it("porta il numero del documento letto dalla foto", () => {
    expect(datiScontrino({ totale: 25, fornitore: "FERRAMENTA ROSSI", data: "2026-12-07", numero: " 0045-0123 " } as never, "").numero).toBe("0045-0123");
  });
  it("con il numero cerca lo stesso documento di chiunque, senza limite di tempo", async () => {
    const testo = await scontrinoGiaRegistrato(ctx([{ created_at: "2026-12-08T06:40:00Z" }]),
      { importo: 25, esercente: "FERRAMENTA ROSSI", data: "2026-12-07", numero: "0045-0123" });
    expect(testo).toMatch(/già caricato il 08\/12/);
    expect(filtri).toContain('or:numero_documento.eq."0045-0123",and(numero_documento.is.null,totale.eq.25)');
    expect(filtri.some((f) => f.startsWith("eq:user_id"))).toBe(false);
  });
  it("senza numero guarda solo la stessa persona nelle ultime 6 ore", async () => {
    expect(await scontrinoGiaRegistrato(ctx([]), { importo: 25, esercente: "FERRAMENTA ROSSI" })).toBeNull();
    expect(filtri).toContain("eq:user_id=u");
    expect(filtri.some((f) => f.startsWith("gt:created_at"))).toBe(true);
  });
});
