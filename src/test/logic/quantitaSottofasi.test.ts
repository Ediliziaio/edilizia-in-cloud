import { expect, it, vi } from "vitest";
import { leggiQuantitaSottofasi } from "@/hooks/campo/useQuantitaSottofasi";
import { salvaAvanzamentoDelGiorno } from "@/lib/rendiconti/avanzamentoDelGiorno";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: {rpc} }));

it("distingue computo vuoto, risposta non valida ed errore temporaneo", async () => {
  rpc.mockResolvedValueOnce({data:[]}).mockResolvedValueOnce({data:null})
    .mockResolvedValueOnce({error:new Error("rete")})
    .mockResolvedValueOnce({data:[{subphase_id:"s1",quantita:"100",unita:"m²"}]});
  expect((await leggiQuantitaSottofasi("o")).size).toBe(0);
  await expect(leggiQuantitaSottofasi("o")).rejects.toThrow("non disponibili");
  await expect(leggiQuantitaSottofasi("o")).rejects.toThrow("rete");
  expect((await leggiQuantitaSottofasi("o")).get("s1")).toEqual({quantita:100,unita:"m²"});
});

it("invia alla RPC le quantità verificate per la sola lavorazione modificata", async () => {
  rpc.mockResolvedValueOnce({data:{scritti:1}});
  await salvaAvanzamentoDelGiorno({orderId:"o",origine:"rendiconto",documentoId:"r",data:"2026-12-13",
    righe:[{sottofase_id:"s",quantita:5}],verifica:new Map([["s",{prima:0,altrove:12}]])});
  expect(rpc).toHaveBeenLastCalledWith("avanzamento_del_giorno_salva",expect.objectContaining({
    p_righe:[{sottofase_id:"s",quantita:5,verifica:{prima:0,altrove:12}}],
  }));
});
