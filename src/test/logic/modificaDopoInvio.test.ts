import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ riga: null as null | { id: string; status: string }, aggiorna: vi.fn(), ritirate: [{ id: "q" }] as { id: string }[] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => {
  let scrive = false;
  const c: Record<string, unknown> = {};
  c.eq = () => c;
  c.select = () => (scrive ? Promise.resolve({ data: api.ritirate, error: null }) : c);
  c.update = (p: unknown) => { scrive = true; api.aggiorna(p); return c; };
  c.maybeSingle = async () => ({ data: api.riga, error: null as unknown as unknown });
  return c;
} } }));
import { cambiaCampi, cambianoVoci, ritiraOffertaSeCambia, stessaOfferta } from "@/lib/moduli/modificaDopoInvio";

beforeEach(() => { api.aggiorna.mockClear(); api.ritirate = [{ id: "q" }]; });
const voce = { descrizione: "Posa", unita_misura: "mq", quantita: 10, prezzo_unitario: 20, sconto_pct: 0, costo_materiali: 5, ordine: 0 };

describe("un preventivo modificato dopo l'invio", () => {
  it("non si ritira se si risalva uguale", () => {
    expect(stessaOfferta({ a: "10.00", b: null, c: { y: 1, x: "" } }, { a: 10, c: { y: 1 } })).toBe(true);
    expect(cambiaCampi({ sconto_pct: "5.00", note: null }, { sconto_pct: 5, note: "" })).toBe(false);
    expect(cambianoVoci([{ ...voce, id: "1", quantita: "10.00" }], [{ ...voce, analisi_riga_id: "nuovo" }])).toBe(false);
  });
  it("non si ritira per i costi interni o lo stato", () => {
    expect(cambiaCampi({ stato: "bozza", costo_totale: 1 }, { stato: "consegnato", costo_totale: 9 })).toBe(false);
    expect(cambianoVoci([voce], [{ ...voce, costo_materiali: 9 }])).toBe(false);
  });
  it("si ritira se cambia ciò che il cliente legge", () => {
    expect(cambiaCampi({ condizioni_nel_pdf: true }, { condizioni_nel_pdf: false })).toBe(true);
    expect(cambianoVoci([voce], [{ ...voce, prezzo_unitario: 21 }])).toBe(true);
    expect(cambianoVoci([voce], [voce, voce])).toBe(true);
    expect(cambianoVoci([voce, { ...voce, descrizione: "B", ordine: 1 }], [{ ...voce, descrizione: "B" }, { ...voce, ordine: 1 }])).toBe(true);
  });
  it.each(["inviata", "scaduta", "scaduto"])("da %s torna in bozza", async (status) => {
    api.riga = { id: "q", status };
    expect(await ritiraOffertaSeCambia("a", "bagni", "p", () => true)).toBe(true);
    expect(api.aggiorna).toHaveBeenCalledWith({ status: "bozza" });
  });
  it.each(["bozza", "accettata", "convertita"])("%s resta com'è e non si confronta niente", async (status) => {
    api.riga = { id: "q", status };
    const confronta = vi.fn(() => true);
    expect(await ritiraOffertaSeCambia("a", "bagni", "p", confronta)).toBe(false);
    expect(confronta).not.toHaveBeenCalled();
  });
  it("se il cliente firma nel frattempo, non si salva sopra", async () => {
    api.riga = { id: "q", status: "inviata" }; api.ritirate = [];
    await expect(ritiraOffertaSeCambia("a", "bagni", "p", () => true)).rejects.toThrow(/ritirarlo/);
  });
});
