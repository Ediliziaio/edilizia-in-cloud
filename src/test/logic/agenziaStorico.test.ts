import { describe, expect, it } from "vitest";
import { BASE_MINIMA, confrontoStorico, giorniFra, periodiPrecedenti, periodoIntero, type Valori } from "@/lib/agenzia/storico";

const v = (x: Partial<Valori> = {}): Valori => ({ lead: 100, appuntamenti: 20, vendite: 5, valore: 50000, spesa: 2000, ...x });
const riga = (righe: ReturnType<typeof confrontoStorico>, k: string) => righe.find((r) => r.chiave === k)!;

describe("il cliente rispetto al proprio solito", () => {
  it("tre mesi o tre settimane prima, interi, dal più vicino", () => {
    expect(periodiPrecedenti("mese", "2026-03-01")).toEqual([{ dal: "2026-02-01", al: "2026-02-28" }, { dal: "2026-01-01", al: "2026-01-31" }, { dal: "2025-12-01", al: "2025-12-31" }]);
    expect(periodiPrecedenti("settimana", "2026-12-14")?.[0]).toEqual({ dal: "2026-12-07", al: "2026-12-13" });
    expect(periodiPrecedenti("trimestre", "2026-10-01")).toBeNull();
  });

  it("periodo intero contro media dei tre, a parità di giorni", () => {
    const prima = [v(), v({ lead: 80 }), v({ lead: 120 })].map((valori) => ({ valori, giorni: 30 }));
    const r = confrontoStorico(v({ lead: 70 }), 30, prima);
    expect(riga(r, "lead").solito).toBe(100);
    expect(riga(r, "lead").scarto).toBeCloseTo(-0.3);
  });

  it("periodo in corso: il solito è riportato ai giorni passati", () => {
    const prima = [v(), v(), v()].map((valori) => ({ valori, giorni: 30 }));
    const r = confrontoStorico(v({ lead: 50 }), 15, prima);
    expect(riga(r, "lead").solito).toBe(50);
    expect(riga(r, "lead").scarto).toBe(0);
  });

  it("su poca base niente percentuale, lo dice", () => {
    const prima = [v({ vendite: 1 }), v({ vendite: 2 }), v({ vendite: 0 })].map((valori) => ({ valori, giorni: 30 }));
    const r = riga(confrontoStorico(v({ vendite: 4 }), 30, prima), "vendite");
    expect(r.solito).toBe(1);
    expect(r.solito).toBeLessThan(BASE_MINIMA);
    expect(r).toMatchObject({ scarto: null, nota: "Base piccola" });
    expect(riga(confrontoStorico(v({ vendite: 4 }), 30, [v({ vendite: 0 }), v({ vendite: 0 }), v({ vendite: 0 })].map((valori) => ({ valori, giorni: 30 }))), "vendite").nota).toBe("Niente prima");
  });

  it("costo per lead sui totali, non media dei costi; salire è peggio", () => {
    // 1.000 €/100 lead e 3.000 €/100 lead: la media dei costi direbbe 20 €, i totali 4.000 ÷ 200 = 20 €; con lead diversi cambia.
    const prima = [v({ spesa: 1000, lead: 50 }), v({ spesa: 3000, lead: 150 }), v({ spesa: 2000, lead: 100 })].map((valori) => ({ valori, giorni: 30 }));
    const r = riga(confrontoStorico(v({ spesa: 3000, lead: 100 }), 30, prima), "cpl");
    expect(r.solito).toBe(20);
    expect(r.adesso).toBe(30);
    expect(r.scarto).toBeCloseTo(0.5);
    expect(r.menoEMeglio).toBe(true);
    expect(riga(confrontoStorico(v({ spesa: 0 }), 30, prima), "cpl").nota).toBe("Manca la spesa");
  });

  it("giorni e periodo intero", () => {
    expect(giorniFra("2026-02-01", "2026-02-28")).toBe(28);
    expect(periodoIntero("2026-02-01", "2026-02-28", "mese-scorso")).toBe(true);
    expect(periodoIntero("2026-12-01", "2026-12-17", "mese")).toBe(false);
    expect(periodoIntero("2026-12-14", "2026-12-17", "settimana")).toBe(false);
  });
});

import type { ClienteAgenzia } from "@/lib/agenzia/riepilogo";
import { solitoPortafoglio, testoScarto, versoScarto } from "@/lib/agenzia/storico";

const cli = (id: string, p: Partial<ClienteAgenzia> = {}): ClienteAgenzia => ({
  company_id: id, nome: id, logo_url: null, citta: null, propria: false, livello: "completo",
  lead: 100, lead_prec: 0, lead_meta: 100, lead_google: 0, lead_sito: 0, lead_altri: 0, opportunita: 0, lavorate: 0, ferme: 0, ore_primo_contatto: null,
  appuntamenti: 20, vendite: 10, vendite_prec: 0, valore_vendite: 1000, valore_vendite_prec: 0, trattative_aperte: 0,
  spesa_meta: 2000, spesa_google: 0, spesa_altro: 0, giorni_senza_lead: null, meta_stato: "connected", lead_giorni: [], ...p,
});

describe("rispetto al solito nella panoramica", () => {
  const prima = [0, 1, 2].map(() => ({ clienti: [cli("a"), cli("b"), cli("c", { livello: "senza_permesso" })], giorni: 30 }));

  it("lead, vendite e costo per lead per cliente; chi manca in un periodo non ha un solito", () => {
    const m = solitoPortafoglio([cli("a", { lead: 70, spesa_meta: 2100 }), cli("b"), cli("c"), cli("nuovo")], 30, prima);
    expect([...m.keys()].sort()).toEqual(["a", "b"]);
    expect(testoScarto(m.get("a")!.lead)).toBe("−30%");
    expect(versoScarto(m.get("a")!.lead)).toBe("male");
    expect(testoScarto(m.get("a")!.cpl)).toBe("+50%");
    expect(versoScarto(m.get("a")!.cpl)).toBe("male");
    expect(testoScarto(m.get("b")!.lead)).toBe("in linea");
    expect(versoScarto(m.get("b")!.lead)).toBeNull();
  });

  it("sotto il 10% niente colore; senza percentuale niente testo", () => {
    const m = solitoPortafoglio([cli("a", { lead: 108 })], 30, prima);
    expect(testoScarto(m.get("a")!.lead)).toBe("+8%");
    expect(versoScarto(m.get("a")!.lead)).toBeNull();
    const poco = solitoPortafoglio([cli("a", { vendite: 3 })], 30, prima.map((p) => ({ ...p, clienti: [cli("a", { vendite: 1 })] })));
    expect(testoScarto(poco.get("a")!.vendite)).toBeNull();
  });
});
