import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: m.rpc } }));
import { etichettaContoDocumento, leggiContiDocumenti } from "@/hooks/useContiDocumenti";
beforeEach(() => { m.rpc.mockReset(); });
describe("Conti delle liste senza letture per riga", () => {
 it("deduplica gli ID, limita i lotti e legge tutta la selezione", async () => {
  m.rpc.mockImplementation(async (_n, p) => ({ data: p.p_ricevute.map((id: string) => ({ id, tipo: "ricevuta", conto: null as null })), error: null }));
  const ids = Array.from({ length: 205 }, (_, i) => String(i)); const d = await leggiContiDocumenti("company", { ricevute: [...ids, ...ids] });
  expect(d).toHaveLength(205); expect(m.rpc).toHaveBeenCalledTimes(3); for (const [, p] of m.rpc.mock.calls) expect(p.p_ricevute.length + p.p_emesse.length + p.p_costi.length).toBeLessThanOrEqual(100);
 });
 it("un errore del secondo lotto non pubblica dati parziali", async () => {
  m.rpc.mockResolvedValueOnce({ data: [{ id: "first", tipo: "ricevuta" }], error: null }).mockResolvedValueOnce({ data: null, error: new Error("Seconda pagina") });
  await expect(leggiContiDocumenti("company", { ricevute: Array.from({ length: 101 }, (_, i) => String(i)) })).rejects.toThrow("Seconda pagina");
 });
 it("l’annullamento arriva al trasporto SDK e non continua su un’altra azienda", async () => {
  const controller = new AbortController(); const abortSignal = vi.fn(async (signal: AbortSignal) => { expect(signal).toBe(controller.signal); controller.abort(); return { data: [], error: null }; });
  m.rpc.mockReturnValue({ abortSignal }); await expect(leggiContiDocumenti("company", { ricevute: ["1"] }, controller.signal)).rejects.toThrow(); expect(abortSignal).toHaveBeenCalledOnce(); expect(m.rpc).toHaveBeenCalledOnce();
 });
 it("nessun documento non avvia chiamate e risposte malformate danno errore", async () => {
  expect(await leggiContiDocumenti("company", {})).toEqual([]); expect(m.rpc).not.toHaveBeenCalled(); m.rpc.mockResolvedValue({ data: {}, error: null }); await expect(leggiContiDocumenti("company", { ricevute: ["x"] })).rejects.toThrow();
 });
 it("distingue il piano, le righe e le vecchie categorie senza inventare un conto", () => {
  expect(etichettaContoDocumento({ id: "1", tipo: "ricevuta", categoria_storica: "Vecchia" })).toBe("Vecchia · categoria storica");
  expect(etichettaContoDocumento({ id: "1", tipo: "ricevuta", per_riga: true, conto: { id: "a", codice: "30.03", descrizione: "Servizi" } })).toBe("Conti per riga · generale 30.03 · Servizi");
  expect(etichettaContoDocumento({ id: "2", tipo: "emessa", conti: [{ id: "r", codice: "70", descrizione: "Ricavi" }] })).toBe("70 · Ricavi");
 });
});
