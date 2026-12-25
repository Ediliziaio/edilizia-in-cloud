/** Fotovoltaico: prima della firma il documento si rigenera se il contratto ha campi (22/12/2026). */
import { beforeEach, expect, it, vi } from "vitest";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
import { contrattoConCampi } from "@/lib/condizioni/letturaPreventivo";

const modello = (testo: string) => ({ id: "m", nome: "A", clausole: [{ titolo: "T", testo }] });
beforeEach(() => rpc.mockReset());

it("guarda il testo del preventivo, poi la versione fissata, poi i modelli", async () => {
  expect(await contrattoConCampi({ company_id: "c", condizioni_testo: "Penale {{contratto.importo_penale}}" })).toBe(true);
  expect(await contrattoConCampi({ company_id: "c", condizioni_testo: "Per {{cliente.nome_completo}}" })).toBe(false);
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValueOnce({ data: { modelli: [modello("{{ contratto.unita }}")], fissata: null }, error: null });
  expect(await contrattoConCampi({ company_id: "c" })).toBe(true);
  rpc.mockResolvedValueOnce({ data: { modelli: [modello("{{contratto.unita}}")], fissata: { modello_id: "m", versione: 1, nome: "A", clausole: [{ titolo: "T", testo: "semplice" }] } }, error: null });
  expect(await contrattoConCampi({ company_id: "c", condizioni_origine: { modello_id: "m", versione: 1 } })).toBe(false);
});
it("se le condizioni non si leggono non si manda in firma alla cieca", async () => {
  rpc.mockResolvedValueOnce({ data: null, error: { code: "500" } });
  await expect(contrattoConCampi({ company_id: "c" })).rejects.toThrow("riprova");
});
