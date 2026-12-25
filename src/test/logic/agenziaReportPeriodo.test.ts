import { describe, expect, it } from "vitest";
import { intervalloReport, leggiPeriodoReport, periodoChiuso } from "@/lib/agenzia/periodo";
import { righeReportCsv } from "@/lib/agenzia/reportCsv";
import type { DatiReport } from "@/lib/agenzia/lavoro";
import type { ClienteAgenzia } from "@/lib/agenzia/riepilogo";

describe("periodi del report al cliente", () => {
  const giovedi = new Date(2026, 11, 17); // 17/12/2026 è giovedì
  it("questa settimana: da lunedì a oggi", () => expect(intervalloReport("settimana", giovedi)).toEqual({ dal: "2026-12-14", al: "2026-12-17" }));
  it("settimana scorsa: lunedì–domenica", () => expect(intervalloReport("settimana-scorsa", giovedi)).toEqual({ dal: "2026-12-07", al: "2026-12-13" }));
  it("di domenica la settimana è ancora quella cominciata lunedì", () => expect(intervalloReport("settimana", new Date(2026, 11, 20)).dal).toBe("2026-12-14"));
  it("i periodi comuni restano quelli di sempre", () => {
    expect(intervalloReport("mese-scorso", giovedi)).toEqual({ dal: "2026-11-01", al: "2026-11-30" });
    expect(leggiPeriodoReport("boh")).toBe("mese");
    expect(periodoChiuso("settimana-scorsa")).toBe(true);
    expect(periodoChiuso("settimana")).toBe(false);
  });
});

describe("CSV del report", () => {
  const c = { company_id: "c1", nome: "X", logo_url: null, citta: null, propria: false, livello: "completo", lead: 40, lead_prec: 20, lead_meta: 40, lead_google: 0, lead_sito: 0, lead_altri: 0, opportunita: 10, lavorate: 10, ferme: 0, ore_primo_contatto: 2,
    appuntamenti: 8, vendite: 2, vendite_prec: 1, valore_vendite: 20000, valore_vendite_prec: 9000, trattative_aperte: 4, spesa_meta: 0, spesa_google: 0, spesa_altro: 0, giorni_senza_lead: 0, meta_stato: "connected", lead_giorni: [] } as ClienteAgenzia;
  const imb = { lead: 40, contattati: 30, appuntamenti: 8, preventivi: 4, vendite: 2, persi: 1 };
  const d: DatiReport = { cliente: c, prima: { ...c, lead: 20 }, imbuto: imb, imbuto_prima: imb, campagne: [{ chiave: "k", campagna: "Bagni", lead: 40, vendite: 2, valore: 20000, spesa: null }], obiettivi: null };
  it("spesa assente: cella vuota e nota, mai zero", () => {
    const r = righeReportCsv(d);
    expect(r.find((x) => x[1] === "Spesa pubblicitaria")?.slice(2, 4)).toEqual([null, null]);
    expect(r.find((x) => x[0] === "Campagne")?.[4]).toContain("spesa non registrata");
  });
  it("contiene confronto, percorso e campagne", () => {
    const sezioni = new Set(righeReportCsv(d).map((x) => x[0]));
    expect([...sezioni]).toEqual(expect.arrayContaining(["Confronto", "Dal lead alla vendita", "Campagne"]));
  });
});

describe("CSV del report: formati", () => {
  it("importi ai centesimi e variazioni senza segni da formula", async () => {
    const { righeReportCsv: r } = await import("@/lib/agenzia/reportCsv");
    const c = { company_id: "c1", nome: "X", livello: "completo", lead: 32, lead_prec: 40, lead_meta: 32, lead_google: 0, lead_sito: 0, lead_altri: 0, ferme: 0, appuntamenti: 1, vendite: 1, vendite_prec: 1, valore_vendite: 1, valore_vendite_prec: 1, spesa_meta: 2290.5, spesa_google: 0, spesa_altro: 0, meta_stato: "connected", lead_giorni: [] } as unknown as ClienteAgenzia;
    const imb = { lead: 1, contattati: 1, appuntamenti: 1, preventivi: 1, vendite: 1, persi: 0 };
    const righe = r({ cliente: c, prima: { ...c, lead: 40, spesa_meta: 2106.45 }, imbuto: imb, imbuto_prima: imb, campagne: [], obiettivi: null });
    const cpl = righe.find((x) => x[1] === "Costo per lead")!;
    expect(cpl[2]).toBe(71.58);
    expect(righe.find((x) => x[1] === "Lead")![4]).toBe("20% in meno");
  });
});
