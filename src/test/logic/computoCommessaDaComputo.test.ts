import { describe, expect, it } from "vitest";
import { bozzaVuota, voceVuota } from "@/lib/computo/editorNativo";
import { fasiDaRate, righeDaComputo, prezzoConcordatoComputo } from "@/lib/computo/commessaDaComputo";
import { applicaCostiListino, codiciSenzaCosto } from "@/lib/computo/costiDalListino";

/** Dal preventivo con computo alla commessa (29/10/2026): voci → righe del preventivo, piano → fasi di pagamento. */
/** Una rata senza condizioni: i campi che il piano riempie solo quando servono. */
const vuota = { descrizione: "Rata", percentuale: null as number | null, importo: null as number | null,
  aMisura: false, evento: "firma_contratto", numero: null as number | null,
  soglia: null as number | null, fase: null as string | null, termineGiorni: 0, termineFineMese: false };

describe("commessa dal computo", () => {
  const bozza = { ...bozzaVuota(), voci: [
    { ...voceVuota(), tariffa: "NP.01", descrizione: "Scavo di sbancamento\nfino a 40 cm", unita: "mc", quantita: "259,2", prezzo: "12", costo: "8" },
  ] };
  it("una riga per voce: nome dalla prima riga, quantità e prezzo, codice", () => {
    const [r] = righeDaComputo({ bozza, aliquotaIva: 10, conCosti: true, companyId: "c" }, "q");
    expect(r).toMatchObject({ name: "Scavo di sbancamento", description: "fino a 40 cm", quantity: 259.2, unit_price: 12, unit_of_measure: "mc", vat_rate: 10, codice_prezzario: "NP.01", prezzo_acquisto: 8 });
  });
  it("il capitolo passa alla commessa: diventa la fase, la voce la sua sottofase", () => {
    expect(righeDaComputo({ bozza, aliquotaIva: 10, conCosti: true, companyId: "c" }, "q")[0].custom_field_values).toEqual({ computo: { capitolo: "Opere edili" } });
  });
  it("senza il permesso dei costi il costo non passa alla commessa", () => {
    expect(righeDaComputo({ bozza, aliquotaIva: 10, conCosti: false, companyId: "c" }, "q")[0].prezzo_acquisto).toBeNull();
  });
  it("voce in percentuale: anche il costo diventa l'importo a corpo", () => {
    const voci = [{ ...voceVuota(), descrizione: "Oneri", unita: "%", quantita: "21174,63", prezzo: "30", costo: "20" }];
    const [r] = righeDaComputo({ bozza: { ...bozzaVuota(), voci }, aliquotaIva: 10, conCosti: true, companyId: "c" }, "q");
    expect(r).toMatchObject({ quantity: 1, unit_price: 6352.39, prezzo_acquisto: 4234.93 });
  });
  it("le rate diventano fasi: l'ultima è il saldo, e il momento d'incasso arriva fino alla commessa", () => {
    const fasi = fasiDaRate([
      { ...vuota, descrizione: "Acconto", percentuale: 30, importo: 300, evento: "firma_contratto" },
      { ...vuota, descrizione: "2° SAL", percentuale: null, importo: null, aMisura: true, evento: "sal_numero", numero: 2 },
      { ...vuota, descrizione: "Saldo", percentuale: 70, importo: 700, evento: "fine_lavori" },
    ]);
    expect(fasi.map(f => f.type)).toEqual(["deposit", "deposit", "balance"]);
    // Prima erano tutte «acconto» senza momento: una rata al SAL 2 non si riconosceva più.
    expect(fasi.map(f => f.evento)).toEqual(["firma_contratto", "sal_numero", "fine_lavori"]);
    expect(fasi[1]).toMatchObject({ numero: 2, a_misura: true, amount: 0, percent: 0 });
  });

  // 12/11/2026: «al 30% dei lavori» e «a completamento di una fase» arrivano con la loro condizione.
  it("la condizione del contratto arriva intera, non schiacciata su un SAL generico", () => {
    const fasi = fasiDaRate([
      { ...vuota, descrizione: "A metà", percentuale: 40, importo: 400, evento: "sal_percentuale", soglia: 50 },
      { ...vuota, descrizione: "Strutture", percentuale: 30, importo: 300, evento: "fase_completata", fase: "Strutture in elevazione" },
      { ...vuota, descrizione: "Saldo", percentuale: 30, importo: 300, evento: "collaudo", termineGiorni: 45, termineFineMese: true },
    ]);
    expect(fasi.map(f => f.evento)).toEqual(["sal_percentuale", "fase_completata", "collaudo"]);
    expect(fasi[0].soglia).toBe(50);
    expect(fasi[1].fase).toBe("Strutture in elevazione");
    expect(fasi[2]).toMatchObject({ termine_giorni: 45, termine_fine_mese: true });
  });
});

describe("costi dal listino", () => {
  const voce = (tariffa: string, costo: string, opzionale = false) => ({ ...voceVuota(), tariffa, costo, opzionale });
  it("cerca solo i codici delle voci senza costo, una volta", () => {
    expect(codiciSenzaCosto([voce("A.1", ""), voce("A.1", "0"), voce("B.2", "12"), voce("", ""), voce("C.3", "", true)])).toEqual(["A.1"]);
  });
  it("mette il costo del listino alle voci che non l'hanno, e lascia quelle già scritte", () => {
    const { voci, trovate } = applicaCostiListino([voce("A.1", ""), voce("B.2", "9"), voce("Z.9", "")], [{ codice: "A.1", costo: 12.345 }, { codice: "B.2", costo: 20 }]);
    expect(voci.map(v => v.costo)).toEqual(["12,35", "9", ""]);
    expect(trovate).toBe(1);
  });
});

 it("BUG-81: trasferisce gli acconti IVA inclusa e conserva il netto se IVA assente", () => {
    // Dall'11/11/2026 l'importo della rata è già quello che paga il cliente, IVA inclusa.
    const rata = (descrizione: string, percentuale: number, importo: number) =>
      ({ ...vuota, descrizione, percentuale, importo, evento: "firma_contratto" });
    const fasi = fasiDaRate([rata("Acconto", 30, 237.17), rata("SAL", 40, 316.22), rata("Saldo", 30, 237.17)]);
    expect(fasi.map(f => f.amount)).toEqual([237.17, 316.22, 237.17]);
    expect(fasiDaRate([rata("Saldo", 100, 648)])[0].amount).toBe(648);
 });

 describe("BUG-81: prezzo concordato del computo", () => {
   it("mantiene il netto scontato senza ricalcolarlo dalle righe a prezzo pieno", () => {
     expect(prezzoConcordatoComputo({ subtotal: 648, vatAmount: 142.56, total: 790.56, aliquotaIva: 22 }))
       .toEqual({ prezzo_manuale: 648, prezzo_manuale_iva_pct: 22, discount_percent: 0 });
   });
   it("conserva i centesimi di uno sconto fisso e il caso senza IVA", () => {
     expect(prezzoConcordatoComputo({ subtotal: 93.17, vatAmount: 20.50, total: 113.67, aliquotaIva: 22 }).prezzo_manuale).toBe(93.17);
     expect(prezzoConcordatoComputo({ subtotal: 93.17, vatAmount: 0, total: 93.17, aliquotaIva: null }).prezzo_manuale_iva_pct).toBe(0);
   });
   it("preserva zero e blocca importi incoerenti prima di scrivere", () => {
     expect(prezzoConcordatoComputo({ subtotal: 0, vatAmount: 0, total: 0, aliquotaIva: 22 }).discount_percent).toBe(100);
     expect(() => prezzoConcordatoComputo({ subtotal: 648, vatAmount: 142.56, total: 878.4, aliquotaIva: 22 })).toThrow(/riconciliati/);
   });
 });

// 17/11/2026: simulazione col computo PriMus vero di Genzano (riqualificazione, 182 voci di lavoro).
describe("commessa dal computo PriMus di Genzano", () => {
  it("la voce in percentuale passa a corpo con l'importo giusto, non quantità × prezzo", () => {
    const bozza = { ...bozzaVuota(), voci: [
      { ...voceVuota(), descrizione: "Sovrapprezzo 4+ ante", unita: "%", quantita: "21174,63", prezzo: "30" },
    ] };
    const [r] = righeDaComputo({ bozza, aliquotaIva: 0, conCosti: false, companyId: "c" }, "q");
    expect(r).toMatchObject({ quantity: 1, unit_price: 6352.39, unit_of_measure: "a corpo" });
    expect(r.description).toContain("30% di 21.174,63 €");
  });

  it("le righe sommano il totale del documento e le detrazioni restano negative", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const { leggiComputoPrimus } = await import("@/lib/computo/primusPdf");
    const { bozzaDaComputoStrutturato } = await import("@/lib/computo/importaComputo");
    const pagine: { page: number; items: { x: number; right: number; y: number; text: string }[] }[] = [];
    for (const riga of readFileSync(resolve(__dirname, "../fixtures/computoPrimusGenzano.tsv"), "utf8").split("\n")) {
      if (!riga || riga.startsWith("# ")) continue;
      if (riga.startsWith("### ")) { pagine.push({ page: Number(riga.slice(4)), items: [] }); continue; }
      const [x, right, y, ...testo] = riga.split("\t");
      pagine.at(-1)!.items.push({ x: Number(x), right: Number(right), y: Number(y), text: testo.join("\t") });
    }
    const letto = leggiComputoPrimus(pagine);
    const esito = bozzaDaComputoStrutturato(letto);
    // Solo i lavori, come fa l'impresa: senza oneri tecnici, IVA e visto.
    const voci = esito.voci.filter((_, i) => letto.voci[i].super_categoria?.nome?.trim() === "ECO");
    const righe = righeDaComputo({ bozza: { ...bozzaVuota(), voci }, aliquotaIva: 0, conCosti: false, companyId: "c" }, "q");
    // Come il database: ogni riga arrotondata al centesimo (line_total), poi la somma.
    const totale = Math.round(righe.reduce((s, r) => s + Math.round(r.quantity * r.unit_price * 100), 0)) / 100;
    expect(totale).toBe(1948331.82);
    expect(righe.filter(r => r.quantity * r.unit_price < 0)).toHaveLength(5);
    // Sette capitoli = sette fasi della commessa.
    const fasi = new Set(righe.map(r => r.custom_field_values.computo.capitolo));
    expect(fasi.size).toBe(7);
    // Senza gli oneri tecnici la super-categoria davanti non serve più.
    expect(fasi.has("IMPIANTO TERMICO")).toBe(true);
    expect([...fasi].some(f => f.includes(" · "))).toBe(false);
  });
});
