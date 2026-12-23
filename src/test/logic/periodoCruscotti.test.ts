import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Rileggere il modulo da capo aprirebbe ogni volta un collegamento nuovo al database.
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const CHIAVE = "cruscotti-periodo";

/** Il modulo riletto da capo, come dopo un ricaricamento della pagina. */
async function apri() {
  vi.resetModules();
  return import("@/lib/cruscotto/periodoCruscotti");
}

describe("un periodo solo per le quattro dashboard", () => {
  beforeEach(() => window.sessionStorage.clear());

  it("parte dagli ultimi 30 giorni, oggi compreso", async () => {
    const { usePeriodoCruscotti } = await apri();
    const { result } = renderHook(() => usePeriodoCruscotti());
    expect(result.current.preset).toBe("last30");
    const giorni = Math.round((result.current.a.getTime() - result.current.da.getTime()) / 86_400_000);
    expect(giorni).toBe(30);
  });

  it("scelto in una dashboard, vale anche nelle altre", async () => {
    const { usePeriodoCruscotti } = await apri();
    const economico = renderHook(() => usePeriodoCruscotti());
    const marketing = renderHook(() => usePeriodoCruscotti());
    act(() => economico.result.current.scegli("month"));
    expect(marketing.result.current.preset).toBe("month");
    expect(marketing.result.current.da.getDate()).toBe(1);
  });

  it("resta dopo un ricaricamento, anche se scelto dal calendario: giorni interi, ultimo compreso", async () => {
    const prima = await apri();
    const { result } = renderHook(() => prima.usePeriodoCruscotti());
    act(() => result.current.scegliGiorni(new Date(2026, 9, 1), new Date(2026, 9, 15)));

    const dopo = await apri();
    const riaperto = renderHook(() => dopo.usePeriodoCruscotti());
    expect(riaperto.result.current.preset).toBe("custom");
    expect(riaperto.result.current.da).toEqual(new Date(2026, 9, 1, 0, 0, 0, 0));
    expect(riaperto.result.current.a).toEqual(new Date(2026, 9, 15, 23, 59, 59, 999));
  });

  it("un valore salvato che non si capisce non rompe la pagina: si riparte dai 30 giorni", async () => {
    for (const guasto of ['{"state":{"preset":"secolo"}}', '{"state":{"preset":"custom","dal":"boh","al":null}}', "non è json"]) {
      window.sessionStorage.setItem(CHIAVE, guasto);
      const { usePeriodoCruscotti } = await apri();
      const { result } = renderHook(() => usePeriodoCruscotti());
      expect(result.current.preset, guasto).toBe("last30");
      expect(Number.isNaN(result.current.da.getTime())).toBe(false);
    }
  });

  it("gli stessi giorni danno le stesse date: le letture non ripartono a ogni disegno", async () => {
    const { usePeriodoCruscotti } = await apri();
    const { result, rerender } = renderHook(() => usePeriodoCruscotti());
    const { da, a } = result.current;
    rerender();
    expect(result.current.da).toBe(da);
    expect(result.current.a).toBe(a);
  });
});

describe("il periodo di prima, per dire se un numero sale o scende", () => {
  it("sono gli stessi giorni, subito prima", async () => {
    const { periodoPrima } = await apri();
    const giorni = (da: string, a: string) => {
      const p = periodoPrima(new Date(`${da}T00:00:00`), new Date(`${a}T23:59:59`));
      return [p.da, p.a].map((d) => d.toLocaleDateString("en-CA"));
    };
    expect(giorni("2026-11-24", "2026-12-23")).toEqual(["2026-10-25", "2026-11-23"]);
    expect(giorni("2026-12-23", "2026-12-23")).toEqual(["2026-12-22", "2026-12-22"]);
    // a cavallo dell'ora legale: giorni di calendario, non ore
    expect(giorni("2026-10-20", "2026-10-29")).toEqual(["2026-10-10", "2026-10-19"]);
  });
});

describe("il periodo scritto in parole", () => {
  it("date corte, senza ripetere il mese", async () => {
    const { intervalloInParole } = await apri();
    expect(intervalloInParole(new Date(2026, 9, 1), new Date(2026, 9, 21))).toBe("1–21 ott");
    expect(intervalloInParole(new Date(2026, 8, 28), new Date(2026, 9, 4))).toBe("28 set – 4 ott");
    expect(intervalloInParole(new Date(2026, 9, 21), new Date(2026, 9, 21))).toBe("21 ott");
  });

  it("a cavallo di due anni l'anno si scrive", async () => {
    const { intervalloInParole } = await apri();
    expect(intervalloInParole(new Date(2025, 11, 20), new Date(2026, 0, 5))).toBe("20 dic 2025 – 5 gen 2026");
  });
});
