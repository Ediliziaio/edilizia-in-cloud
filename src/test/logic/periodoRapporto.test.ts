import { describe, expect, it } from "vitest";
import { assenzeDopoLaFine, eCessato, fuoriDalRapporto, periodoRapporto } from "@/lib/personale/periodoRapporto";

const giorni = [
  { data: "2026-12-10", stato: "non_timbrato" },
  { data: "2026-12-11", stato: "presente" },
  { data: "2026-12-29", stato: "non_timbrato" },
];

describe("il periodo del rapporto di lavoro", () => {
  it("senza data di assunzione parte dal giorno italiano in cui è nata la scheda", () => {
    expect(periodoRapporto({ created_at: "2026-12-27T23:30:00Z" }).dal).toBe("2026-12-28");
    expect(periodoRapporto({ data_assunzione: "2026-01-02", created_at: "2026-12-28T10:00:00Z" }).dal).toBe("2026-01-02");
  });

  it("prima dell'assunzione e dopo la fine niente è da controllare; le presenze restano", () => {
    const esito = fuoriDalRapporto(giorni, { dal: "2026-12-28", al: "2026-12-28" });
    expect(esito.map((g) => g.stato)).toEqual(["", "presente", ""]);
    expect(fuoriDalRapporto(giorni, undefined)).toBe(giorni);
  });

  it("la persona cessata è chi non è attivo o ha la fine già passata", () => {
    expect(eCessato({ attivo: true, data_cessazione: "2026-12-27" }, "2026-12-28")).toBe(true);
    expect(eCessato({ attivo: true, data_cessazione: "2026-12-28" }, "2026-12-28")).toBe(false);
    expect(eCessato({ attivo: false }, "2026-12-28")).toBe(true);
  });

  it("trova le ferie dopo la fine del rapporto", () => {
    const r = [
      { stato: "approvata", data_inizio: "2027-01-11", data_fine: "2027-01-15" },
      { stato: "rifiutata", data_inizio: "2027-02-01", data_fine: "2027-02-02" },
      { stato: "approvata", data_inizio: "2026-12-01", data_fine: "2026-12-02" },
    ];
    expect(assenzeDopoLaFine(r, "2026-12-27")).toEqual([r[0]]);
  });
});
