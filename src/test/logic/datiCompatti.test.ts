// «Chi lavora domani?» (07/12/2026): 12.700 caratteri, al modello arrivava solo una parte.
import { describe, expect, it } from "vitest";
import { datiCompatti } from "../../../supabase/functions/whatsapp-ai-processor/datiCompatti";

const evento = {
  title: "Lavoro in corso", address: "Via Manzoni 8, 00187 Roma", cliente: "Costruzioni Rossi Srl",
  details: { stato: "Lavori in corso", operai: [{ id: "a", nome: "Giovanni Colombo" }, { id: "g", nome: "Giacomo" }, { id: "g", nome: "Giacomo" }], subappaltatori: [] as Array<{ id: string; nome: string }>, avanzamento_pct: 45, valore_eur: 28000 },
  end_date: "2027-01-21", order_id: "3dcf", priority: 10, event_date: "2026-12-08", event_type: "lavoro", order_code: "ORD-2026-001",
  start_date: "2026-01-15", customer_id: "daf4", description: "Ristrutturazione bagno e cucina",
};

describe("lavori del periodo compatti", () => {
  it("operai una volta sola, niente id inutili, valore commerciale fuori", () => {
    const r = datiCompatti("lista_lavori_pose_periodo", { count: 1, eventi: [evento] }) as { count: number; eventi: Record<string, unknown>[] };
    expect(r.count).toBe(1);
    expect(r.eventi[0]).toEqual({ giorno: "2026-12-08", tipo: "lavoro", codice: "ORD-2026-001", cliente: "Costruzioni Rossi Srl",
      indirizzo: "Via Manzoni 8, 00187 Roma", lavoro: "Ristrutturazione bagno e cucina", stato: "Lavori in corso", avanzamento_pct: 45,
      operai: ["Giovanni Colombo", "Giacomo"], fine_lavori: "2027-01-21", order_id: "3dcf" });
  });
  it("molto più corto dell'originale", () => {
    const orig = { count: 20, eventi: Array.from({ length: 20 }, () => evento) };
    expect(JSON.stringify(datiCompatti("lista_lavori_pose_periodo", orig)).length).toBeLessThan(JSON.stringify(orig).length * 0.6);
  });
  it("gli altri strumenti restano come sono", () => {
    const d = { x: 1 };
    expect(datiCompatti("quadro_commessa", d)).toBe(d);
  });
});
