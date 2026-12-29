import { describe, expect, it } from "vitest";
import { chiaveSimile } from "@/lib/costi/tipiUscita";
import { leggiImportiUscite, nellImporto, confrontaDocumenti, totaliVista, FILTRI_VUOTI, SENZA_COMMESSA, csvUscite, filtraUscite, usciteSimili, filtriAttivi, opzioniUscite, totaleUscite, type RigaUscitaFiltrabile } from "@/lib/costi/filtriUscite";

const riga = (o: Partial<RigaUscitaFiltrabile>): RigaUscitaFiltrabile => ({ name: "x", amount: 1, category: "altro", documento_data: "2026-12-10", due_date: "2026-12-10", is_paid: true, notes: null, order_id: null, allocations: null, documento_riferimento: null, ...o });
const B = "[BANCA:e4369482-b849-4099-b156-fdd0a95778a6]";
const dati = [
  riga({ name: "Commissioni bonifico", amount: 0.5, category: "spese_bancarie", notes: B }),
  riga({ name: "Bollo furgone", amount: 16, category: "tasse_imposte", documento_data: "2025-03-01", due_date: "2025-03-01", is_paid: false, order_id: "o1", mezzi: { nome: "Furgone Ducato" } }),
  riga({ name: "Imposta di bollo", amount: 9.83, category: "altro", notes: B, documento_data: "2026-11-30", due_date: "2026-11-30", allocations: [{ order_id: "o1" }, { order_id: "o2" }] }),
];
const f = (o: Partial<typeof FILTRI_VUOTI>) => ({ ...FILTRI_VUOTI, ...o });

describe("filtri delle uscite senza fattura", () => {
  it("senza filtri tutto, dalla più recente", () => expect(filtraUscite(dati, FILTRI_VUOTI).map((r) => r.name)).toEqual(["Commissioni bonifico", "Imposta di bollo", "Bollo furgone"]));
  it("trova anche le categorie storiche senza accorpare i conti", () => {
    const conti = [dati[0], riga({ category: "Spese bancarie" })];
    expect(filtraUscite(conti, f({ cerca: "spese_bancarie" }))).toHaveLength(2);
    expect(filtraUscite(conti, f({ conto: "spese_bancarie" }))).toEqual([dati[0]]);
  });
  it("anno e mese", () => {
    expect(filtraUscite(dati, f({ anno: "2025" }))).toHaveLength(1);
    expect(filtraUscite(dati, f({ anno: "2026", mese: "11" })).map((r) => r.name)).toEqual(["Imposta di bollo"]);
  });
  it("conto e «da classificare»", () => {
    expect(filtraUscite(dati, f({ conto: "spese_bancarie" }))).toHaveLength(1);
    expect(filtraUscite(dati, f({ soloDaClassificare: true })).map((r) => r.name)).toEqual(["Imposta di bollo"]);
  });
  it("commessa: una, divisa su più, nessuna", () => {
    expect(filtraUscite(dati, f({ commessa: "o1" }))).toHaveLength(2);
    expect(filtraUscite(dati, f({ commessa: "o2" }))).toHaveLength(1);
    expect(filtraUscite(dati, f({ commessa: SENZA_COMMESSA })).map((r) => r.name)).toEqual(["Commissioni bonifico"]);
  });
  it("origine e pagamento", () => {
    expect(filtraUscite(dati, f({ origine: "banca" }))).toHaveLength(2);
    expect(filtraUscite(dati, f({ origine: "mano" }))).toHaveLength(1);
    expect(filtraUscite(dati, f({ pagamento: "da_pagare" })).map((r) => r.name)).toEqual(["Bollo furgone"]);
  });
  it("ricerca per parole, senza accenti né maiuscole, anche sul nome della commessa", () => {
    expect(filtraUscite(dati, f({ cerca: "BOLLO furgone" }))).toHaveLength(1);
    expect(filtraUscite(dati, f({ cerca: "ducato" }))).toHaveLength(1);
    expect(filtraUscite(dati, f({ cerca: "villa" }), (id) => (id === "o2" ? "Villa Rossi" : ""))).toHaveLength(1);
    expect(filtraUscite(dati, f({ cerca: "e4369482" }))).toHaveLength(0);
  });
  it("importo: estremi compresi, sul totale IVA inclusa e senza badare al segno", () => {
    const righe = [39.99, 40, 40.01, -39.99, -40].map((amount) => riga({ amount, name: String(amount) }));
    const nomi = (o: Partial<typeof FILTRI_VUOTI>) => filtraUscite(righe, f(o)).map((r) => r.amount).sort((a, b) => a - b);
    expect(nomi({ importoDa: "40" })).toEqual([-40, 40, 40.01]);
    expect(nomi({ importoDa: "40,01" })).toEqual([40.01]);
    expect(nomi({ importoA: "39,99" })).toEqual([-39.99, 39.99]);
    expect(nellImporto({ amount: 35, vat_rate: 22 }, { importoDa: "40" })).toBe(true);
    expect(nellImporto({ amount: 1200 }, { importoDa: "1.250,50" })).toBe(false);
  });
  it("importo: vuoto o illeggibile non nasconde niente e non conta come filtro", () => {
    for (const importoDa of ["", "  ", "abc", "-"]) {
      expect(filtraUscite(dati, f({ importoDa }))).toHaveLength(3);
      expect(filtriAttivi(f({ importoDa }))).toBe(0);
    }
    expect(filtriAttivi(f({ importoDa: "40", importoA: "90" }))).toBe(2);
  });
  it("importo ricordato: un valore guasto nel dispositivo non filtra", () => {
    const originale = globalThis.localStorage;
    const con = (v: string | null) => { Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => v } }); return leggiImportiUscite("k"); };
    try {
      expect(con('{"importoDa":"40","importoA":7}')).toEqual({ importoDa: "40", importoA: "" });
      for (const v of [null, "{rotto", "null"]) expect(con(v)).toEqual({ importoDa: "", importoA: "" });
    } finally { Object.defineProperty(globalThis, "localStorage", { configurable: true, value: originale }); }
  });
  it("ordinamenti", () => {
    expect(filtraUscite(dati, f({ ordine: "importo_desc" })).map((r) => r.amount)).toEqual([16, 9.83, 0.5]);
    expect(filtraUscite(dati, f({ ordine: "nome" }))[0].name).toBe("Bollo furgone");
  });
  it("totale al centesimo, conteggio filtri, opzioni", () => {
    expect(totaleUscite(dati)).toBe(26.33);
    expect(filtriAttivi(f({ anno: "2026", cerca: " " }))).toBe(1);
    expect(opzioniUscite(dati)).toMatchObject({ anni: ["2026", "2025"], daClassificare: 1, senzaCommessa: 1 });
  });
  it("le spese piccole si nascondono o si vedono da sole; uno storno grande non è piccolo", () => {
    const righe = [...dati, riga({ name: "Storno", amount: -500 }), riga({ name: "Giusto alla soglia", amount: 5 })];
    expect(filtraUscite(righe, f({ piccole: "nascondi" })).map((r) => r.name).sort()).toEqual(["Bollo furgone", "Imposta di bollo", "Storno"]);
    expect(filtraUscite(righe, f({ piccole: "solo" })).map((r) => r.name).sort()).toEqual(["Commissioni bonifico", "Giusto alla soglia"]);
    expect(filtraUscite(righe, f({ piccole: "" }))).toHaveLength(5);
    expect(opzioniUscite(righe).piccole).toBe(2);
  });
  it("il CSV ha le colonne giuste e gli importi all'italiana", () => {
    const righe = csvUscite(filtraUscite(dati, f({ origine: "banca" })), (id) => id).split("\r\n");
    expect(righe[0]).toBe("Data;Descrizione;Conto di costo;Imponibile;Fornitore o ente;Commesse;Mezzo;Riferimento;Origine;Pagamento;Protocollo interno;IVA;Totale;Scadenza;Pagata il;Competenza;Prima nota;Saldo prima nota;Contabilità generale;Prot. cantiere;Pagato;Residuo;Modalità;Stato;Lettura;Verifica;Allegati;Scritture");
    expect(righe).toHaveLength(3);
    expect(righe[1]).toBe("2026-12-10;Commissioni bonifico;spese_bancarie;0,50;;;;;Banca;Pagata;;0,00;0,50;2026-12-10;;;;;;;;;;;;;;");
    expect(righe[2]).toContain("o1 + o2");
  });
  it("le commissioni di banca con codici diversi sono «simili»", () => {
    expect(chiaveSimile("Comm. richiesta incasso SEPA B2C · e4369482")).toBe("comm. richiesta incasso sepa bc");
    const a = { ...riga({ name: "Comm. richiesta incasso SEPA B2C · e4369482", category: "spese_bancarie" }), id: "a" };
    const b = { ...riga({ name: "Comm. richiesta incasso SEPA B2C · 51f81715" }), id: "b" };
    const c = { ...riga({ name: "Comm. richiesta incasso SEPA B2C · 603dced3", category: "tasse_imposte" }), id: "c" };
    const d = { ...riga({ name: "Bollo furgone" }), id: "d" };
    expect(usciteSimili([a, b, c, d], a).map((r) => r.id)).toEqual(["b"]);
  });
});

it("incrocia fornitore e mezzo e somma IVA per riga", () => {
  const u = { ...dati[1], suppliers: { name: "Alfa" }, vat_rate: 22, amount: 10.01 };
  expect(filtraUscite([u, ...dati], f({ mezzo: "Furgone Ducato", fornitore: "Alfa" }))).toEqual([u]);
  expect(totaliVista([u, dati[0]])).toEqual({ iva: 2.2, totale: 12.71, saldate: 0.5, aperte: 12.21 });
});
it("segnala solo fatture coincidenti, senza contare storni o fornitori diversi", () => {
  const u = { ...dati[0], id: "c", supplier_id: "s", vat_rate: 22 };
  const doc = { numero_fattura: "7", totale_documento: 0.61, data_fattura: u.due_date, fornitore_id: "s", tipo_documento: "TD01", stato: "ricevuta" };
  expect(confrontaDocumenti([u], [doc,{ ...doc, fornitore_id: "b" },{ ...doc, tipo_documento: "TD04" },{ ...doc, totale_documento: 0.62 }]).get("c")).toEqual(["7"]);
});

it("isola le colonne per profilo e recupera impostazioni non valide", async () => {
  const {leggiColonneUscite,ordineUscite} = await import("@/lib/costi/colonneUscite");
  localStorage.setItem("profilo-a",JSON.stringify({ordine:[...ordineUscite].reverse(),nascoste:[3]}));
  expect(leggiColonneUscite("profilo-a").nascoste).toEqual([3]);
  expect(leggiColonneUscite("profilo-b").ordine).toEqual(ordineUscite);
  localStorage.setItem("profilo-a",JSON.stringify({ordine:ordineUscite,nascoste:[0]}));
  expect(leggiColonneUscite("profilo-a").nascoste).not.toContain(0);
  localStorage.removeItem("profilo-a");
});
