import { describe, expect, it } from "vitest";
import { giorniDelPeriodo, giorniScrittiAMano, unisciAssenze, type RichiestaAssenza } from "@/lib/personale/assenzeUnite";
import type { HrAssenza } from "@/types/hrDocumenti";

const evento = (id: string, data_inizio: string) => ({ id, tipo: "malattia", data_inizio, data_fine: null }) as HrAssenza;
const richiesta = (id: string, tipo: string, data_inizio: string) =>
  ({ id, tipo, stato: "approvata", data_inizio, data_fine: data_inizio, ore_richieste: null }) as RichiestaAssenza;

describe("unisciAssenze", () => {
  it("mette insieme le due letture, le più recenti prima", () => {
    const voci = unisciAssenze(
      [evento("e1", "2026-03-01"), evento("e2", "2026-11-10")],
      [richiesta("r1", "ferie", "2026-08-03"), richiesta("r2", "permesso", "2026-12-01")],
    );
    expect(voci.map((v) => v.chiave)).toEqual(["richiesta-r2", "evento-e2", "richiesta-r1", "evento-e1"]);
  });

  it("tiene solo le richieste che sono un'assenza", () => {
    const fuori = ["straordinario", "cambio_turno", "rimborso", "altro", "formazione", "trasferta", "smart_working", "rettifica_timbratura", "segnalazione"];
    const dentro = ["ferie", "permesso", "rol", "malattia", "infortunio", "maternita", "paternita", "lutto", "legge_104", "sciopero", "congedo_studio"];
    const voci = unisciAssenze([], [...fuori, ...dentro].map((tipo) => richiesta(tipo, tipo, "2026-01-01")));
    expect(voci.map((v) => v.chiave).sort()).toEqual(dentro.map((t) => `richiesta-${t}`).sort());
  });
});

describe("giorni", () => {
  it("conta gli estremi, anche a cavallo del cambio d'ora", () => {
    expect(giorniDelPeriodo("2026-03-28", "2026-03-30")).toBe(3);
    expect(giorniDelPeriodo("2026-10-24", "2026-10-26")).toBe(3);
    expect(giorniDelPeriodo("2026-05-10", "2026-05-09")).toBeNull();
    expect(giorniDelPeriodo("2026-05-10", null)).toBeNull();
  });

  it("riconosce il numero messo a mano", () => {
    expect(giorniScrittiAMano({ giorni: 3, data_inizio: "2026-05-01", data_fine: "2026-05-03" })).toBe(false);
    expect(giorniScrittiAMano({ giorni: 0.5, data_inizio: "2026-05-01", data_fine: "2026-05-01" })).toBe(true);
    expect(giorniScrittiAMano({ giorni: null, data_inizio: "2026-05-01", data_fine: "2026-05-03" })).toBe(false);
  });
});
