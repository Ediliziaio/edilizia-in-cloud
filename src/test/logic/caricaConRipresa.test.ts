import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ invia: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/commesse/caricaAllegatoConProgresso", async (originale) => ({
  ...await originale<typeof import("@/lib/commesse/caricaAllegatoConProgresso")>(), caricaAllegatoConProgresso: m.invia,
}));
import { caricaConRipresa } from "@/lib/commesse/caricaConRipresa";

const file = new File(["x"], "a.pdf");
const rete = (accesa: boolean) => vi.spyOn(navigator, "onLine", "get").mockReturnValue(accesa);
const carica = (opzioni = {}) => caricaConRipresa("b", "p", file, { progresso: vi.fn(), ...opzioni });
beforeEach(() => { m.invia.mockReset(); });
afterEach(() => vi.restoreAllMocks());

it("con la rete presente l'errore passa subito a chi chiama", async () => {
  rete(true); m.invia.mockRejectedValue(new Error("Network error"));
  await expect(carica()).rejects.toThrow("Network error");
  expect(m.invia).toHaveBeenCalledTimes(1);
});

it("senza rete aspetta, e quando torna rifà l'invio sullo stesso percorso", async () => {
  rete(false); m.invia.mockRejectedValueOnce(new Error("Network error")).mockResolvedValueOnce(undefined);
  const attesa = vi.fn(); const esito = carica({ inAttesaDiRete: attesa });
  await vi.waitFor(() => expect(attesa).toHaveBeenCalledTimes(1));
  expect(m.invia).toHaveBeenCalledTimes(1);
  window.dispatchEvent(new Event("online"));
  await expect(esito).resolves.toBeUndefined();
  expect(m.invia.mock.calls.map((c) => c[1])).toEqual(["p", "p"]);
});

it("se il primo invio era arrivato davvero, il doppione vale come riuscito", async () => {
  rete(false); m.invia.mockRejectedValueOnce(new Error("Network error"))
    .mockRejectedValueOnce(Object.assign(new Error("The resource already exists"), { statusCode: 409 }));
  const attesa = vi.fn(); const esito = carica({ inAttesaDiRete: attesa });
  await vi.waitFor(() => expect(attesa).toHaveBeenCalled());
  window.dispatchEvent(new Event("online"));
  await expect(esito).resolves.toBeUndefined();
});

it("un doppione al primo invio resta un errore", async () => {
  rete(true); m.invia.mockRejectedValue(Object.assign(new Error("The resource already exists"), { statusCode: 409 }));
  await expect(carica()).rejects.toThrow("already exists");
});

it("fermato mentre aspetta la rete, non riparte", async () => {
  rete(false); m.invia.mockRejectedValue(new Error("Network error"));
  const ferma = new AbortController(); const attesa = vi.fn(() => ferma.abort());
  await expect(carica({ inAttesaDiRete: attesa, segnale: ferma.signal })).rejects.toThrow("Network error");
  window.dispatchEvent(new Event("online"));
  expect(m.invia).toHaveBeenCalledTimes(1);
});
