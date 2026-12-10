import { beforeEach, expect, it, vi } from "vitest";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
import { leggiMemoriaCorrezioni, salvaMemoriaCorrezione, togliMemoriaCorrezione } from "@/lib/ddt/memoriaCorrezioniApi";
const regola = { id: "r", company_id: "a", supplier_id: "s", campo: "descrizione", originale: "Cem", corretto: "Cemento", chiave: "cem" };
beforeEach(() => { rpc.mockReset(); });
it("scarta risposte estranee al contesto o fuori allowlist", async () => {
  rpc.mockResolvedValue({ data: [regola, { ...regola, company_id: "altra" }, { ...regola, supplier_id: "altro" }, { ...regola, campo: "quantita" }], error: null });
  expect(await leggiMemoriaCorrezioni("a", "s")).toEqual([regola]);
  expect(rpc).toHaveBeenCalledWith("ocr_correzioni_elenca", { p_company: "a", p_supplier: "s", p_da: 0 });
});
it("legge anche oltre la prima pagina senza troncare le regole", async () => {
  rpc.mockResolvedValueOnce({ data: Array.from({ length: 250 }, (_, i) => ({ ...regola, id: String(i) })), error: null });
  rpc.mockResolvedValueOnce({ data: [{ ...regola, id: "ultima" }], error: null });
  expect(await leggiMemoriaCorrezioni("a", "s")).toHaveLength(251);
  expect(rpc).toHaveBeenLastCalledWith("ocr_correzioni_elenca", { p_company: "a", p_supplier: "s", p_da: 250 });
});
it("collega il segnale di annullamento alla richiesta", async () => {
  const abortSignal = vi.fn().mockResolvedValue({ data: [], error: null }); rpc.mockReturnValue({ abortSignal });
  const controller = new AbortController(); await leggiMemoriaCorrezioni("a", "s", controller.signal);
  expect(abortSignal).toHaveBeenCalledWith(controller.signal);
});
it("non considera riuscite risposte invalide o errori dal database", async () => {
  rpc.mockResolvedValueOnce({ data: null, error: null });
  await expect(leggiMemoriaCorrezioni("a", "s")).rejects.toThrow("non leggibile");
  rpc.mockResolvedValueOnce({ data: null, error: { message: "negato" } });
  await expect(leggiMemoriaCorrezioni("a", "s")).rejects.toThrow("negato");
});
it("il salvataggio invia soltanto testo e contesto esplicitamente confermati", async () => {
  rpc.mockResolvedValue({ data: "id", error: null });
  await salvaMemoriaCorrezione("a", "s", { campo: "descrizione", originale: "Cem", corretto: "Cemento", chiave: "descrizione:cem" });
  expect(rpc).toHaveBeenCalledWith("ocr_correzione_salva", { p_company: "a", p_supplier: "s", p_campo: "descrizione", p_originale: "Cem", p_corretto: "Cemento" });
});
it("la rimozione negata o già avvenuta viene comunicata come non riuscita", async () => {
  rpc.mockResolvedValueOnce({ data: false, error: null });
  await expect(togliMemoriaCorrezione("a", "s", "r")).rejects.toThrow("Regola non rimossa");
  rpc.mockResolvedValueOnce({ data: true, error: null });
  await expect(togliMemoriaCorrezione("a", "s", "r")).resolves.toBeUndefined();
});
