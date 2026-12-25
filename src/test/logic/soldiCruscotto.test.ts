/**
 * Economico, i soldi in arrivo e in uscita (23/12/2026): gli stessi numeri con cui si apre il
 * Previsionale, e un elenco «da guardare oggi» che li usa. Prima la pagina ne aveva due versioni:
 * la sua (rate e costi del Cruscotto) e quella del Previsionale.
 */
import { describe, expect, it } from "vitest";
import { projectForecast, type ForecastMovement } from "@/lib/finance/forecastLedger";
import { SCENARIO_PREVISIONALE, soldiInArrivo } from "@/lib/cruscotto/soldiInArrivo";
import { attenzioniEconomiche } from "@/lib/cruscotto/attenzioniEconomiche";

const OGGI = "2026-12-23";
let n = 0;
const m = (over: Partial<ForecastMovement>): ForecastMovement => ({
  id: `m${n++}`, description: "", counterparty: "", category: "clienti",
  direction: "in", cents: 100_00, date: OGGI, source: "Rate", href: "", estimated: false, ...over,
});
const movimenti = [
  m({ date: "2026-12-01", cents: 500_00 }),                                    // incasso scaduto
  m({ date: "2026-12-30", cents: 1_000_00 }),                                  // entro 30
  m({ date: "2027-02-10", cents: 2_000_00 }),                                  // entro 60
  m({ direction: "out", category: "fornitori", date: "2026-12-10", cents: 300_00 }),  // uscita scaduta
  m({ direction: "out", category: "fornitori", date: "2026-12-29", cents: 400_00 }),  // entro 7 giorni
  m({ direction: "out", category: "fornitori", date: "2027-03-15", cents: 700_00 }),  // entro 90
  m({ direction: "out", category: "fisco", date: "2027-01-16", cents: 9_999_00, estimated: true, source: "Stima IVA" }),
  m({ date: "2026-12-28", cents: 8_888_00, possibleDuplicate: true } as Partial<ForecastMovement>),
];

describe("soldi in arrivo e in uscita", () => {
  const colonne = soldiInArrivo({ movements: movimenti, today: OGGI, opening: { cents: 10_000_00 } });
  const per = (id: string) => colonne.find((c) => c.id === id)!;

  it("già scaduto a parte, poi 30, 60 e 90 giorni", () => {
    expect(colonne.map((c) => c.id)).toEqual(["scaduto", "30", "60", "90"]);
    expect(per("scaduto")).toMatchObject({ entrate: 500, uscite: 300, resta: 200 });
    expect(per("30")).toMatchObject({ entrate: 1000, uscite: 400, resta: 600 });
    expect(per("60")).toMatchObject({ entrate: 3000, uscite: 400, resta: 2600 });
    expect(per("90")).toMatchObject({ entrate: 3000, uscite: 1100, resta: 1900 });
  });

  it("sono i numeri con cui si apre il Previsionale: stesso scenario, stesso saldo", () => {
    const pagina = projectForecast(movimenti, 10_000_00, OGGI, 90, 0, SCENARIO_PREVISIONALE);
    expect(per("90").entrate * 100).toBe(pagina.days.reduce((s, d) => s + d.income, 0));
    expect(per("90").uscite * 100).toBe(pagina.days.reduce((s, d) => s + d.expense, 0));
    expect(per("90").saldo).toBe(pagina.days[89].balance! / 100);
  });

  it("senza un saldo in banca non ne inventa uno", () => {
    const senza = soldiInArrivo({ movements: movimenti, today: OGGI, opening: { cents: null } });
    expect(senza.every((c) => c.saldo === null)).toBe(true);
    expect(senza[1].resta).toBe(600);
  });
});

describe("da guardare oggi, i soldi", () => {
  const t = (testo: string, v?: Record<string, string | number>) => testo.replace(/\{(\w+)\}/g, (_, k) => String(v?.[k] ?? ""));
  const base = {
    scaduto: { totale: 0, quanti: 0, oltre90: 0, ritardoMedio: null as number | null, url: "/azienda/previsionale" },
    uscite: { scadute: 0, entroSetteGiorni: 0, url: "/azienda/scadenzario" },
    margini: { soglia: 0, sottoSoglia: [] as Array<{ nome: string; percento: number }>, senzaCosti: 0 },
    fatture: { bozze: 0, proforma: 0 },
  };

  it("niente da dire, niente voci", () => {
    expect(attenzioniEconomiche(base, t)).toEqual([]);
  });

  it("prima ciò che è scaduto, dal più caro; lo scaduto non ripete la cifra del riquadro ma dice quanto è vecchio", () => {
    const voci = attenzioniEconomiche({
      ...base,
      scaduto: { ...base.scaduto, totale: 9000, quanti: 3, oltre90: 4000, ritardoMedio: 40 },
      uscite: { ...base.uscite, scadute: 12_000, entroSetteGiorni: 800 },
      fatture: { bozze: 2, proforma: 1 },
    }, t);
    expect(voci.map((v) => v.id)).toEqual(["fornitori-scaduti", "scaduto", "fornitori", "fatture-da-emettere"]);
    const scaduto = voci.find((v) => v.id === "scaduto")!;
    expect(scaduto.titolo).toBe("3 incassi scaduti da sollecitare");
    expect(scaduto.dettaglio).toContain("oltre 90 giorni");
    expect(scaduto.dettaglio).not.toContain("9.000");
  });

  it("al singolare parla al singolare", () => {
    const [voce] = attenzioniEconomiche({ ...base, scaduto: { ...base.scaduto, totale: 10, quanti: 1, ritardoMedio: 5 } }, t);
    expect(voce.titolo).toBe("1 incasso scaduto da sollecitare");
    expect(voce.dettaglio).toBe("In ritardo di 5 giorni");
  });

  it("i cantieri sotto il margine minimo ci sono solo se il minimo è impostato", () => {
    const sotto = [{ nome: "C-1", percento: 4.2 }, { nome: "C-2", percento: 6 }];
    expect(attenzioniEconomiche({ ...base, margini: { ...base.margini, sottoSoglia: sotto } }, t)).toEqual([]);
    const [voce] = attenzioniEconomiche({ ...base, margini: { soglia: 15, sottoSoglia: sotto, senzaCosti: 0 } }, t);
    expect(voce.titolo).toBe("2 cantieri aperti sono sotto il margine minimo (15%)");
    expect(voce.dettaglio).toBe("C-1 al 4,2% · C-2 al 6%");
  });
});
