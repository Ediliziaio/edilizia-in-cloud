import { beforeEach, expect, it, vi } from "vitest";
import { collegaCommessaAllaGara, leggiGaraVinta } from "@/lib/orders/commessaDaGara";

const db = vi.hoisted(() => ({ riga: null as unknown, errore: null as unknown, rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: db.riga, error: db.errore }) };
  return { supabase: { from: () => q, rpc: db.rpc } };
});
const gara = { title: "Scuola Rodari", authority: "Comune di Monza", official_id: "B47" };
beforeEach(() => { db.riga = null; db.errore = null; db.rpc.mockReset(); });

it("la commessa parte dal nome della gara vinta", async () => {
  db.riga = { esito_tipo: "vinta", order_id: null, gare_tenders: gara };
  expect(await leggiGaraVinta("c", "p")).toEqual({ titolo: "Scuola Rodari", nota: "Comune di Monza · B47" });
});
it("una gara non vinta, o che ha già la commessa, non precompila niente", async () => {
  db.riga = { esito_tipo: "persa", order_id: null, gare_tenders: gara };
  expect(await leggiGaraVinta("c", "p")).toBeNull();
  db.riga = { esito_tipo: "vinta", order_id: "o", gare_tenders: gara };
  expect(await leggiGaraVinta("c", "p")).toBeNull();
});
it("se il collegamento fallisce l’errore arriva a chi crea la commessa", async () => {
  db.rpc.mockResolvedValue({ error: new Error("già collegata") });
  await expect(collegaCommessaAllaGara("p", "o")).rejects.toThrow("già collegata");
  expect(db.rpc).toHaveBeenCalledWith("gare_collega_commessa", { pid: "p", commessa: "o" });
});
