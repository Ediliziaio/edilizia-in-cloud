/** Dal telefono si dice «salvato» solo quando il database ha risposto, e due telefoni insieme non si cancellano il lavoro. */
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSalvaLavoro } from "@/components/programmazione/telefono/useSalvaLavoro";
import type { Giornata, Intervento } from "@/lib/programmazione/giornata";

const avvisi = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), loading: vi.fn(() => "avviso"), dismiss: vi.fn() }));
vi.mock("sonner", () => ({ toast: avvisi }));

const G = "2027-01-07";
const lavoro = (o: Partial<Intervento>): Intervento => ({ id: "x", tipo: "commessa", indirizzo: null, mezzi: [], attrezzature: [], esterni: [], note: null, orderId: "verdi", codice: "C-456", titolo: "Famiglia Verdi", inizio: "08:00", fine: "12:00", persone: ["andrea"], ...o }) as Intervento;
const VUOTA: Giornata = { giorno: G, interventi: [] };
const dallAltro = (o: Partial<Intervento> = {}) => lavoro({ id: "altro", orderId: "rossi", codice: "C-1", titolo: "Rossi", persone: ["sara"], ...o });

function monta(sua?: Giornata & { versione: number }) {
  const dati = { giornata: VUOTA, salvataggio: "salvato", nelDatabase: true, server: { versione: 1 }, erroreSalvataggio: null, leggiGiorno: vi.fn(async () => sua ?? null), ricarica: vi.fn(async () => {}), cambia: vi.fn((f: (g: Giornata) => Giornata) => { dati.giornata = f(dati.giornata); }) } as Record<string, unknown> & { giornata: Giornata; salvataggio: string; server: { versione: number } };
  const h = renderHook(() => useSalvaLavoro({ giorno: G, dati: dati as never, cambia: dati.cambia as never, copia: vi.fn() } as never));
  const passa = (o: object) => act(() => { Object.assign(dati, o); h.rerender(); });
  return { dati, h, passa };
}
const salva = async (m: ReturnType<typeof monta>, pubblica = false) => { await act(async () => { await m.h.result.current.salva(lavoro({ id: "nuovo" }), [], [G], pubblica); }); m.passa({}); };

describe("salvare dal telefono", () => {
  beforeEach(() => Object.values(avvisi).forEach((f) => f.mockClear()));

  it("dice salvato solo dopo la risposta del database", async () => {
    const m = monta(); await salva(m);
    expect(avvisi.loading).toHaveBeenCalled();
    m.passa({ salvataggio: "in_corso" });
    expect(avvisi.success).not.toHaveBeenCalled();
    m.passa({ salvataggio: "salvato" });
    expect(avvisi.success).toHaveBeenCalledTimes(1);
  });

  it("«Salva e pubblica» pubblica dopo la conferma, mai prima", async () => {
    const m = monta(), pubblica = vi.fn(); m.h.result.current.quandoPubblica(pubblica); await salva(m, true);
    m.passa({ salvataggio: "in_corso" }); await new Promise((r) => setTimeout(r, 5)); expect(pubblica).not.toHaveBeenCalled();
    m.passa({ salvataggio: "salvato" }); await waitFor(() => expect(pubblica).toHaveBeenCalledTimes(1));
  });

  it("senza rete lo dice, e quando torna non pubblica da solo", async () => {
    const m = monta(), pubblica = vi.fn(); m.h.result.current.quandoPubblica(pubblica); await salva(m, true);
    m.passa({ salvataggio: "in_corso" }); m.passa({ salvataggio: "errore", erroreSalvataggio: new TypeError("Failed to fetch") });
    expect(avvisi.warning).toHaveBeenCalledTimes(1); expect(avvisi.success).not.toHaveBeenCalled();
    m.passa({ salvataggio: "in_corso" }); m.passa({ salvataggio: "salvato", erroreSalvataggio: null });
    await new Promise((r) => setTimeout(r, 5));
    expect(avvisi.success).toHaveBeenCalledTimes(1); expect(pubblica).not.toHaveBeenCalled();
  });

  it("un collega ha salvato un altro cantiere: restano tutti e due", async () => {
    const sua = { giorno: G, versione: 2, interventi: [dallAltro()] }, m = monta(sua); await salva(m);
    m.passa({ salvataggio: "in_corso" }); m.passa({ salvataggio: "conflitto" });
    await waitFor(() => expect(m.dati.ricarica).toHaveBeenCalled());
    m.passa({ giornata: sua, server: { versione: 2 }, salvataggio: "salvato" });
    expect(m.dati.giornata.interventi.map((i) => i.orderId).sort()).toEqual(["rossi", "verdi"]);
    m.passa({ salvataggio: "in_corso" }); m.passa({ salvataggio: "salvato" });
    expect(avvisi.success).toHaveBeenCalledTimes(1); expect(avvisi.error).not.toHaveBeenCalled();
  });

  it.each([
    ["ha messo la stessa persona altrove", dallAltro({ persone: ["andrea"] })],
    ["ha cambiato lo stesso cantiere", lavoro({ id: "suo", persone: ["sara"] })],
  ])("un collega %s: non si sceglie al posto suo", async (_n, i) => {
    const m = monta({ giorno: G, versione: 2, interventi: [i] }); await salva(m);
    m.passa({ salvataggio: "in_corso" }); m.passa({ salvataggio: "conflitto" });
    await waitFor(() => expect(avvisi.error).toHaveBeenCalledTimes(1));
    expect(m.dati.ricarica).not.toHaveBeenCalled(); expect(avvisi.success).not.toHaveBeenCalled();
  });
});
