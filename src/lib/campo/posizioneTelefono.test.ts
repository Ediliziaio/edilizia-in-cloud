import { afterEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ nativa: false, leggi: vi.fn() }));
vi.mock("@/lib/mobile/platform", () => ({ get isNative() { return m.nativa; } }));
vi.mock("@capacitor/geolocation", () => ({ Geolocation: { getCurrentPosition: m.leggi } }));
import { leggiPosizioneTelefono, motivoDaCodice } from "./posizioneTelefono";

const coords = { latitude: 45.4, longitude: 9.2, accuracy: 12 };
const delBrowser = vi.fn();
Object.defineProperty(navigator, "geolocation", { configurable: true, value: { getCurrentPosition: delBrowser } });
afterEach(() => { m.nativa = false; vi.clearAllMocks(); });

describe("perché manca la posizione", () => {
  it.each([
    [1, "permesso_negato"], [2, "non_disponibile"], [3, "tempo_scaduto"],
    ["OS-PLUG-GLOC-0003", "permesso_negato"], ["OS-PLUG-GLOC-0008", "permesso_negato"],
    ["OS-PLUG-GLOC-0007", "localizzazione_spenta"], ["OS-PLUG-GLOC-0009", "localizzazione_spenta"], ["OS-PLUG-GLOC-0017", "localizzazione_spenta"],
    ["OS-PLUG-GLOC-0010", "tempo_scaduto"], ["OS-PLUG-GLOC-0002", "non_disponibile"], [undefined, "non_disponibile"],
  ])("codice %s → %s", (codice, motivo) => expect(motivoDaCodice(codice)).toBe(motivo));

  it("nell'app installata chiede al telefono, non alla pagina", async () => {
    m.nativa = true; m.leggi.mockResolvedValue({ coords });
    expect(await leggiPosizioneTelefono()).toEqual({ ok: true, posizione: { lat: 45.4, lng: 9.2, accuracy: 12 } });
    expect(delBrowser).not.toHaveBeenCalled();
  });
  it("nell'app installata riporta il motivo del rifiuto", async () => {
    m.nativa = true; m.leggi.mockRejectedValue(Object.assign(new Error("x"), { code: "OS-PLUG-GLOC-0007" }));
    expect(await leggiPosizioneTelefono()).toEqual({ ok: false, motivo: "localizzazione_spenta" });
  });
  it("sul sito usa il browser", async () => {
    delBrowser.mockImplementation((_ok, no) => no({ code: 1 }));
    expect(await leggiPosizioneTelefono()).toEqual({ ok: false, motivo: "permesso_negato" });
    expect(m.leggi).not.toHaveBeenCalled();
  });
});
