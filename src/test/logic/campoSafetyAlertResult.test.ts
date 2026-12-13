import { describe, expect, it, vi } from "vitest";
import { registerSafetyAlert } from "../../../supabase/functions/parse-rapportino-ai/safetyAlert";

describe("Esito reale dell'alert sicurezza vocale", () => {
  it("senza rilevazione non chiama la RPC", async () => {
    const rpc = vi.fn(); expect(await registerSafetyAlert(false, rpc)).toBe("not_detected"); expect(rpc).not.toHaveBeenCalled();
  });
  it("conferma solo un ID restituito dalla RPC senza errore", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: "00000000-0000-4000-8000-000000000001", error: null });
    expect(await registerSafetyAlert(true, rpc)).toBe("registered"); expect(rpc).toHaveBeenCalledTimes(1);
  });
  it.each([{ data: null, error: null }, { data: "", error: null }, { data: true, error: null }, { data: {}, error: null }, { data: "00000000-0000-4000-8000-000000000001", error: { code: "42501" } }])("un risultato non riuscito %j non diventa avviso registrato", async result => {
    expect(await registerSafetyAlert(true, async () => result)).toBe("failed");
  });
  it("un'eccezione non diventa successo e non produce un secondo invio", async () => {
    const rpc = vi.fn().mockRejectedValue(new Error("timeout"));
    expect(await registerSafetyAlert(true, rpc)).toBe("failed"); expect(rpc).toHaveBeenCalledTimes(1);
  });
});
