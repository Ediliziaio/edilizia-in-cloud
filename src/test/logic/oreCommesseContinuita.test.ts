import { describe, it, vi, expect, beforeEach } from "vitest";
import { oreCommesse } from "@/lib/orders/rateEOre";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
beforeEach(() => rpc.mockReset());
describe("Lettura ore per commessa", () => {
  it("richiede una sola volta gli ID distinti e conserva le frazioni", async () => {
    rpc.mockResolvedValue({ data: { a: "3.75", b: 0 }, error: null });
    expect(await oreCommesse("A", ["a", "b", "a"])).toEqual(
      new Map([
        ["a", 3.75],
        ["b", 0],
      ]),
    );
    expect(rpc).toHaveBeenCalledExactlyOnceWith("ore_commesse", {
      p_company_id: "A",
      p_commesse: ["a", "b"],
    });
  });
  it("non avvia la lettura dopo il cambio di pagina", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      oreCommesse("B", ["b"], controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("non trasforma il timeout in un margine calcolato con ore zero", async () => {
    const error = { code: "57014" };
    rpc.mockResolvedValue({ data: null, error });
    await expect(oreCommesse("B", ["b"])).rejects.toBe(error);
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});
