import { describe, it, expect, afterEach } from "vitest";
import { fireEvent, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Dashboard } from "@/pages/azienda/marketing/AnalisiPreventivi";
import {
  chiaveMotivo,
  conPerditeUfficio,
  leggiPagine,
  mediana,
  filtroRighe,
  riepilogo,
  simulaSconto,
  mesiPrima,
  mesiDelPeriodo,
  raggruppa,
  type RigaAnalisi,
} from "@/lib/preventivi/hubAnalisi";
const make = (i: number, fields: Partial<RigaAnalisi> = {}): RigaAnalisi => ({
  id: String(i),
  quote_number: "PRV-" + i,
  status: "accettata",
  created_at: "2026-03-03T00:00:00Z",
  total: 100,
  approval_status: null,
  salesperson_id: i % 2 ? "a" : null,
  tipo_lavoro: "bagno_chiavi_in_mano",
  template_id: null,
  viewed_at: null,
  sent_at: null,
  signed_at: null,
  refused_motivo: null,
  refused_reason: null,
  ai_close_probability_pct: null,
  discount_percent: null,
  commission_amount_snapshot: null,
  totale_costo_interno: 70,
  margine_totale_percentuale: 30,
  ...fields,
});
afterEach(cleanup);
describe("Preventivi · report e simulazioni", () => {
  it.each([0, 1, 30, 31, 134, 500, 1001, 5000])("legge %i documenti senza tagli né doppioni", async (n) => {
    const rows = Array.from({ length: n }, (_, i) => make(i));
    const result = await leggiPagine(async (a, b) => ({ data: rows.slice(a, b + 1), error: null }));
    expect(result).toHaveLength(n);
    expect(new Set(result.map((r) => r.id)).size).toBe(n);
    expect(riepilogo(result).total).toBe(n * 100);
    expect(raggruppa(result, (r) => r.tipo_lavoro!).reduce((s, g) => s + g.total, 0)).toBe(n * 100);
  });
  it("non presenta un report parziale se fallisce una pagina", async () => {
    await expect(
      leggiPagine(
        async (a) => (a ? { data: null, error: new Error("stop") } : { data: [1], error: null }),
        1,
      ),
    ).rejects.toThrow("stop");
  });
  it("applica insieme i filtri di commerciale e approvazione", () => {
    const rows = [
      make(0),
      make(1),
      make(2, { approval_status: "pending" }),
      make(3, { approval_status: "pending", total: 0 }),
    ];
    expect(filtroRighe(rows, "none", "not_required")).toEqual([rows[0]]);
    expect(riepilogo(filtroRighe(rows, "a", "pending")).total).toBe(0);
    expect(filtroRighe(rows, "tutti", "pending")).toHaveLength(2);
  });
  it("non confonde assenza, pareggio e perdita", () => {
    const stats = riepilogo([
      make(0, { margine_totale_percentuale: null }),
      make(1, { margine_totale_percentuale: 0, totale_costo_interno: 0 }),
      make(2, { margine_totale_percentuale: 0 }),
      make(3, { margine_totale_percentuale: -20 }),
    ]);
    expect(stats.coverage).toBe(2);
    expect(stats.margin).toBe(-10);
    expect(mediana([])).toBeNull();
    expect(mediana([1, 60, 2])).toBe(2);
  });
  it("distingue le chiuse dalla previsione pesata senza inventare probabilità", () => {
    const stats = riepilogo([
      make(1),
      make(2, { status: "rifiutata" }),
      make(3, { status: "inviata", ai_close_probability_pct: 35 }),
      make(4, { status: "inviata" }),
      make(5, { status: "bozza" }),
    ]);
    expect(stats).toMatchObject({ total: 100, closed: 2, conversion: 50, forecast: 35, countForecast: 1 });
    expect(riepilogo([]).conversion).toBeNull();
  });
  it("uno scaduto non è una perdita: resta fuori dalla conversione e si conta a parte", () => {
    const stats = riepilogo([make(1), make(2, { status: "rifiutata" }), make(3, { status: "scaduta" }), make(4, { status: "scaduto" })]);
    expect(stats).toMatchObject({ closed: 2, conversion: 50, scaduti: 2 });
  });
  it("il perso segnato dall'ufficio vale anche se il documento è rimasto «inviata»", () => {
    const perso = (id: string) => ({ id, source: "modulo:bagni:" + id, numero: "B-" + id, totale: 50, created_at: "2026-03-03T00:00:00Z" });
    const { rows, senzaDocumento } = conPerditeUfficio(
      [make(1, { id: "q1", source: "modulo:bagni:p1", status: "inviata" }), make(2, { id: "q2", status: "rifiutata" }), make(3, { id: "q3", status: "rifiutata", refused_motivo: "tempi" }), make(4, { id: "q4", source: "modulo:bagni:p4", status: "convertita" })],
      [perso("p1"), perso("p4"), perso("p9")],
      new Map([["p1", { motivo: "prezzo" }], ["q2", { motivo: "Misure sbagliate" }], ["q3", { motivo: "prezzo" }], ["p9", { motivo: "timing" }]]),
    );
    expect(rows.map((r) => [r.status, chiaveMotivo(r)])).toEqual([["rifiutata", "prezzo"], ["rifiutata", "Misure sbagliate"], ["rifiutata", "timing"], ["convertita", ""]]);
    expect(senzaDocumento.map((r) => [r.id, chiaveMotivo(r), r.total])).toEqual([["p9", "timing", 50]]);
  });
  it("simula in centesimi e non divide per zero", () => {
    expect(simulaSconto(20000, 14000, 10)).toMatchObject({ netto: 18000, utile: 4000 });
    expect(simulaSconto(20000, 14000, 100)?.margine).toBeNull();
    expect(simulaSconto(20114, 17097, 9.1)?.netto).toBe(18283.63);
    expect(simulaSconto(100, null, 5)?.utile).toBeNull();
    expect(simulaSconto(100, 50, 101)).toBeNull();
  });
  it("rispetta la fine del mese", () =>
    expect(mesiPrima(new Date("2024-03-31T12:00Z"), 1)).toBe("2024-02-29T12:00:00.000Z"));
  it("mostra anche i mesi senza preventivi, a cavallo d'anno", () => {
    expect(mesiDelPeriodo("2025-11-23T10:00:00Z", "2026-02-01T00:00:00Z")).toEqual([
      "2025-11",
      "2025-12",
      "2026-01",
      "2026-02",
    ]);
    expect(mesiDelPeriodo("2026-05-01", "2026-04-01")).toEqual([]);
  });
  it("il mese vuoto resta visibile, quello pieno apre i suoi preventivi in un pop-up", () => {
    render(
      <MemoryRouter>
        <Dashboard
          showCosts
          showMargins
          start="2026-02-01"
          end="2026-04-30"
          people={new Map()}
          models={new Map()}
          min={18}
          target={30}
          filtro="tutti / Tutti"
          rows={[make(0), make(1, { created_at: "2026-04-10T00:00:00Z" })]}
        />
      </MemoryRouter>,
    );
    const mese = (nome: RegExp) => screen.getByRole("button", { name: nome }) as HTMLButtonElement;
    expect(mese(/^febbraio 2026/).disabled).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(mese(/^aprile 2026/));
    expect(screen.getByRole("dialog").textContent).toContain("PRV-1");
    expect(screen.getByRole("dialog").textContent).not.toContain("PRV-0");
  });
  it.each([true, false])("soglie aziendali e permessi margini %s", (visible) => {
    render(
      <MemoryRouter>
        <Dashboard
          showCosts={false}
          showMargins={visible}
          start="2026-01-01"
          end="2026-12-01"
          people={new Map()}
          models={new Map()}
          min={18}
          target={30}
          filtro="tutti / Tutti"
          rows={[
            make(0, { margine_totale_percentuale: 16, commission_amount_snapshot: 555 }),
            make(1, { margine_totale_percentuale: null }),
          ]}
        />
      </MemoryRouter>,
    );
    expect(screen.queryByText(/70,00/)).toBeNull();
    if (!visible) {
      expect(screen.queryByText(/555,00|16%|Margine mediano/)).toBeNull();
      return;
    }
    fireEvent.click(screen.getByRole("button", { name: /Sotto il minimo/ }));
    expect(screen.queryByText("PRV-1")).toBeNull();
    expect(screen.getByText("PRV-0")).toBeTruthy();
  });
});
