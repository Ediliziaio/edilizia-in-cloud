import { beforeEach, expect, it, vi } from "vitest";
import {
  leggiFasiCommessa,
  chiaveFasiCommessa,
} from "@/lib/campo/fasiCommessa";
const rpc = vi.hoisted(() => vi.fn());
const from = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc, from } }));
beforeEach(() => {
  vi.clearAllMocks();
});
it("keeps the shared report/detail cache shape through the canonical operational read", async () => {
  rpc.mockResolvedValue({
    data: [
      {
        id: "p",
        name: "Posa",
        status: "in_corso",
        percentuale: 42,
        end_date: "2026-12-10",
      },
    ],
    error: null,
  });
  expect(await leggiFasiCommessa("order")).toEqual([
    {
      id: "p",
      name: "Posa",
      status: "in_corso",
      percentuale: 42,
      end_date: "2026-12-10",
    },
  ]);
  expect(rpc).toHaveBeenCalledWith("authorization_field_phases", {
    _order: "order",
  });
  expect(from).not.toHaveBeenCalled();
  expect(chiaveFasiCommessa("order")).toEqual(["campo-fasi-commessa", "order"]);
});
it("preserves empty phase lists and the old nullable-value normalization", async () => {
  rpc.mockResolvedValueOnce({ data: [], error: null });
  expect(await leggiFasiCommessa("order")).toEqual([]);
  rpc.mockResolvedValueOnce({
    data: [
      { id: "p", name: null, status: null, percentuale: null, end_date: null },
    ],
    error: null,
  });
  expect(await leggiFasiCommessa("order")).toEqual([
    {
      id: "p",
      name: "",
      status: "da_iniziare",
      percentuale: 0,
      end_date: null,
    },
  ]);
});
it("does not fall back to a broader raw read after an authorization error", async () => {
  const denied = {
    code: "42501",
    message: "Non puoi consultare queste fasi operative.",
  };
  rpc.mockResolvedValue({ data: null, error: denied });
  await expect(leggiFasiCommessa("order")).rejects.toEqual(denied);
  expect(from).not.toHaveBeenCalled();
});
it("does not hide network failures as a successful empty list", async () => {
  const failed = new Error("Connessione interrotta");
  rpc.mockRejectedValue(failed);
  await expect(leggiFasiCommessa("order")).rejects.toBe(failed);
});
it.each(
  [null, {}, [{ id: "p" }, { id: "p" }], [null]].map((data) => ({ data })),
)("rejects a malformed or duplicate projection %j", async ({ data }) => {
  rpc.mockResolvedValue({ data, error: null });
  await expect(leggiFasiCommessa("order")).rejects.toThrow(
    /Risposta delle fasi/,
  );
});
