import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import type { Scadenza } from "@/hooks/useScadenzario";
import { generaPdf, generaXlsx, type MetaExport } from "@/lib/scadenzario/esportaScadenzario";
import { colonneRiba, meseRibaCorrente, perScadenza, periodoRiba, righeRiba, spostaMeseRiba, totaleRiba } from "@/lib/scadenzario/ribaFineMese";

const riga = (id: string, x: Record<string, unknown> = {}) => ({
  id, direction: "uscita", status: "da_pagare", amount: 100, paid_amount: 0, due_date: "2026-12-31",
  payment_method: "riba", suppliers: { name: "BETA SRL" }, auto_source: "fonte_costo", cost_id: id, ...x,
}) as unknown as Scadenza;

describe("il giro delle Ri.Ba. di fine mese", () => {
  it("dicembre arriva al 10 gennaio dell'anno dopo", () => {
    expect(periodoRiba({ anno: 2026, mese: 12 })).toEqual({ dal: "2026-12-11", al: "2027-01-10" });
  });
  it("fino al 10 si lavora ancora sul mese prima", () => {
    expect(meseRibaCorrente("2027-01-10")).toEqual({ anno: 2026, mese: 12 });
    expect(meseRibaCorrente("2027-01-11")).toEqual({ anno: 2027, mese: 1 });
    expect(meseRibaCorrente("2026-12-22")).toEqual({ anno: 2026, mese: 12 });
  });
  it("i giri si toccano: nessun giorno resta fuori e nessuno sta in due", () => {
    let m = { anno: 2026, mese: 1 };
    for (let i = 0; i < 24; i++) {
      const dopo = spostaMeseRiba(m, 1);
      const fine = new Date(`${periodoRiba(m).al}T00:00:00Z`);
      fine.setUTCDate(fine.getUTCDate() + 1);
      expect(periodoRiba(dopo).dal).toBe(fine.toISOString().slice(0, 10));
      expect(spostaMeseRiba(dopo, -1)).toEqual(m);
      m = dopo;
    }
  });
});

describe("righe, totali e file", () => {
  const scadenze = [
    riga("a", { amount: 0.1 }), riga("b", { amount: 0.2, suppliers: { name: "ALFA SPA" } }),
    riga("c", { due_date: "2027-01-10", status: "parziale", paid_amount: 40 }),
    riga("d", { due_date: "2027-01-10", auto_source: "fonte_fattura", cost_id: null, fattura_ricevuta_id: "f", suppliers: null, numero_fattura_ricevuta: "98/EL", fornitore_fattura: "GAMMA" }),
  ];
  const righe = righeRiba(scadenze, "2026-12-22");

  it("la fattura non registrata è compresa, con numero e fornitore, e si riconosce", () => {
    const d = righe.find(r => r.id === "d")!;
    expect(d).toMatchObject({ daRegistrare: true, numero: "98/EL", controparte: "GAMMA", residuo: 100 });
    expect(d.stato).toMatch(/da registrare$/);
    expect(righe.filter(r => r.daRegistrare)).toHaveLength(1);
  });
  it("somma quello che resta da pagare, al centesimo", () => {
    expect(totaleRiba(righe)).toBe(160.3);
    const g = perScadenza(righe);
    expect(g.map(x => [x.data, x.totale])).toEqual([["2026-12-31", 0.3], ["2027-01-10", 160]]);
    expect(g[0].righe.map(r => r.controparte)).toEqual(["ALFA SPA", "BETA SRL"]);
  });
  it("il residuo si vede solo se una rata è pagata in parte", () => {
    expect(colonneRiba(righe)).toContain("residuo");
    expect(colonneRiba(righe.filter(r => r.id !== "c"))).not.toContain("residuo");
  });

  const meta: MetaExport = { titolo: "Ri.Ba. da pagare", filtri: [], ordine: "data", soloPagamenti: true };
  const testi = async (m: MetaExport) => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await generaXlsx(righe, m, colonneRiba(righe)));
    const fuori: string[] = []; let totale: unknown;
    wb.worksheets[0].eachRow(r => r.eachCell(c => {
      fuori.push(String(c.text));
      if (c.formula && String(c.text) !== "" && totale === undefined) totale = c.result;
    }));
    return { testo: fuori.join("|"), totale };
  };
  it("nell'Excel un totale solo, quello dei pagamenti", async () => {
    const { testo, totale } = await testi(meta);
    expect(testo).toContain("Totale pagamenti");
    expect(testo).not.toMatch(/Totale incassi|Saldo/);
    expect(totale).toBe(200.3);
  });
  it("l'esportazione di sempre tiene incassi, pagamenti e saldo", async () => {
    const { testo } = await testi({ ...meta, soloPagamenti: false });
    expect(testo).toMatch(/Totale incassi.*Totale pagamenti.*Saldo/);
  });
  it("il PDF esce", async () => {
    const pdf = Buffer.from(await generaPdf(righe, meta, colonneRiba(righe))).toString("latin1");
    expect(pdf.startsWith("%PDF")).toBe(true);
    expect(pdf).toContain("98/EL");
    expect(pdf).not.toContain("-100,00");
  });
});
