import { expect, it, vi } from "vitest";
import { isRapportinoQueryKey } from "@/lib/orders/refreshRapportinoQueries";
import { isPurchasingQuery } from "@/lib/orders/financialRefresh";
import { queryKeys } from "@/lib/queryKeys";
import { leggiRapportiniApprovati, leggiMaterialiDichiarati } from "@/lib/distinta/rapportiniApprovati";

const q = vi.hoisted(() => ({
  select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
  in: vi.fn().mockReturnThis(), neq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), range: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => q } }));

it.each(["consumi-materiali", "campo-materiali-gia-usati"])("aggiorna %s dopo il DDT e il rapportino della stessa commessa", (prefisso) => {
  const k = [prefisso, "a", "azienda", "utente", true];
  expect(isPurchasingQuery(k)).toBe(true);
  expect(isRapportinoQueryKey(k, "a", "azienda")).toBe(true);
  expect(isRapportinoQueryKey(k, "a", "altra")).toBe(false);
  expect(isRapportinoQueryKey(k, "b", "azienda")).toBe(false);
});

it("filtra gli annullati sul server per tutte le pagine del consuntivo", async () => {
  q.range.mockResolvedValueOnce({ data: Array(500).fill({}) }).mockResolvedValueOnce({ data: Array(500).fill({}) }).mockResolvedValueOnce({ data: [{}] });
  expect(await leggiRapportiniApprovati("azienda", "a")).toHaveLength(1001);
  expect(q.is).toHaveBeenCalledTimes(3);
  expect(q.is).toHaveBeenCalledWith("annullato_at", null);
  expect(q.range).toHaveBeenLastCalledWith(1000, 1499);
});

it("esclude il rapporto aperto su tutte le pagine e non restituisce totali parziali in caso di errore", async () => {
  q.range.mockResolvedValueOnce({ data: Array(500).fill({}) }).mockResolvedValueOnce({ error: new Error("offline") });
  await expect(leggiMaterialiDichiarati("azienda", "a", "corrente")).rejects.toThrow("offline");
  expect(q.neq).toHaveBeenCalledTimes(2);
  expect(q.neq).toHaveBeenCalledWith("id", "corrente");
  expect(q.in).toHaveBeenCalledWith("stato", ["approvato", "inviato"]);
});

it("aggiorna il piano e i fabbisogni dopo una variazione agli acquisti", () => {
  expect(isPurchasingQuery(["fabbisogno-materiali", "azienda", "tutte"])).toBe(true);
  expect(isPurchasingQuery(["piano-acquisti-computo", "azienda", "commessa"])).toBe(true);
  // La testata dell'ordine restava «Inviato» dopo aver confermato la consegna (23/12/2026).
  expect(isPurchasingQuery(queryKeys.purchaseOrders.detail("ordine"))).toBe(true);
});

it("il rapportino aggiorna la commessa e il totale della sola azienda interessata", () => {
  for (const k of ["piano-acquisti-computo", "fabbisogno-materiali"]) {
    expect(isRapportinoQueryKey([k,"azienda","a"],"a","azienda")).toBe(true);
    expect(isRapportinoQueryKey([k,"azienda","b"],"a","azienda")).toBe(false);
    expect(isRapportinoQueryKey([k,"azienda","a"],"a","altra")).toBe(false);
  }
  expect(isRapportinoQueryKey(["fabbisogno-materiali","azienda","tutte"],"a","azienda")).toBe(true);
  expect(isRapportinoQueryKey(["fabbisogno-materiali","azienda","tutte"],"a","altra")).toBe(false);
});
