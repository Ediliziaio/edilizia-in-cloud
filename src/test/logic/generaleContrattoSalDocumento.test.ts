import { describe, expect, it } from "vitest";
import { buildSalHtml, type ContrattoSal, type SalRecord } from "../../../supabase/functions/generate-sal-pdf/render";

/**
 * Il documento di un SAL di contratto (31/10/2026): stessa funzione dei SAL di commessa
 * (generate-sal-pdf), con in più periodo, dati del contratto e lordo → ritenuta → anticipazione → netto.
 * Numeri del SAL n. 2 della prova a secco in produzione.
 */
const sal: SalRecord = {
  id: "s2", numero_sal: 2, data_emissione: "2026-10-31", stato: "emesso", importo_totale: 62_530, note: null,
  order_id: "g", company_id: "c",
  sal_voci: [
    { id: "v1", descrizione: "O-0025 · A.01 Scavo — 70 m³ × 9 €", importo_contrattuale: 630, percentuale_avanzamento: 100, importo_sal: 630, note: null },
    { id: "v2", descrizione: "ORD-DEM-RIS01 · Ristrutturazione", importo_contrattuale: 85_000, percentuale_avanzamento: 70, importo_sal: 59_500, note: null },
    { id: "v3", descrizione: "Oneri della sicurezza (non soggetti a ribasso)", importo_contrattuale: 30_000, percentuale_avanzamento: 8, importo_sal: 2_400, note: null },
  ],
};
const totale = 630 + 59_500 + 2_400;
const azienda = { ragione_sociale: "Azienda DEMO", partita_iva: null as null, colore_primario: "#1e3a5f", logo_url: null as null };
const contratto = (p: Partial<ContrattoSal> = {}): ContrattoSal => ({
  periodo_dal: "2026-10-21", periodo_al: "2026-10-31", lordo: 17_634, ritenuta_pct: 0.5, ritenuta: 88.17,
  recupero_pct: 20, recupero_anticipazione: 3_526.8, netto: 14_019.03, riferimento_contratto: "Rep. 12/2027",
  cig: "CIG123", cup: "CUP456", split_payment: false, reverse_charge: false, ...p,
});
const html = (c: ContrattoSal | null, precedente = 44_896) =>
  buildSalHtml({ ...sal, importo_totale: totale }, { description: "Appalto scuole", order_code: "C-014", total_amount: 0 }, azienda, null, "DEMO", precedente, c);

describe("il documento del SAL di contratto", () => {
  it("dice periodo e contratto, poi dal lordo al netto da liquidare", () => {
    const h = html(contratto());
    expect(h).toContain("Lavori dal 21/10/2026 al 31/10/2026");
    expect(h).toContain("Contratto Rep. 12/2027 · CIG CIG123 · CUP CUP456");
    expect(h).toContain("Ritenuta di garanzia 0,5%");
    expect(h).toContain("Recupero dell'anticipazione 20%");
    expect(h).toContain("Netto da liquidare");
    expect(h).toContain("14.019,03");
  });

  it("un SAL di commessa resta com'era", () => {
    const h = html(null);
    expect(h).not.toContain("Netto da liquidare");
    expect(h).not.toContain("CIG");
    expect(h).toContain("Quota nuova di questo SAL");
  });

  it("dice come va la fattura con scissione dei pagamenti o inversione contabile", () => {
    expect(html(contratto({ split_payment: true }))).toContain("scissione dei pagamenti");
    expect(html(contratto({ reverse_charge: true }))).toContain("inversione contabile");
  });

  it("si ferma se lordo, ritenuta e netto non tornano o non sono la quota nuova", () => {
    expect(() => html(contratto({ netto: 14_000 }))).toThrow(/Netto/);
    expect(() => html(contratto(), 40_000)).toThrow(/quota nuova/);
  });

  it("senza recupero dell'anticipazione la riga non c'è", () => {
    expect(html(contratto({ recupero_anticipazione: 0, recupero_pct: 0, netto: 17_545.83 }))).not.toContain("anticipazione");
  });
});

describe("il committente nel documento del SAL", () => {
  const conCliente = (order: Record<string, unknown>) =>
    buildSalHtml({ ...sal, importo_totale: totale }, { description: "Appalto scuole", order_code: "C-014", total_amount: 0, ...order }, azienda, null, "DEMO", 44_896, contratto());
  const cu = { first_name: "Marco", last_name: "Rossi", business_name: "Edil Costruzioni Rossi S.r.l.", address: "Via Manzoni 45", postal_code: "20121", city: "Milano", province: "MI", vat_number: "03998710960" };

  it("una società si intesta con la ragione sociale, indirizzo completo e partita IVA", () => {
    const h = conCliente({ customer: cu });
    expect(h).toContain("Edil Costruzioni Rossi S.r.l.");
    expect(h).not.toContain("Marco Rossi");
    expect(h).toContain("Via Manzoni 45, 20121 Milano (MI) · P.IVA 03998710960");
  });

  it("il nome scritto sulla commessa vince; una persona resta nome e cognome", () => {
    expect(conCliente({ client_name: "Comune di Esempio", customer: cu })).toContain("Comune di Esempio");
    expect(conCliente({ customer: { first_name: "Anna", last_name: "Bianchi", address: null } })).toContain("Anna Bianchi");
  });
});

describe("quanto resta del contratto", () => {
  it("si misura sul valore aggiornato del contratto, non sulle voci del SAL", () => {
    const h = html(contratto({ valore_contratto: 100_000 }));
    expect(h).toContain("37.470,00");
    expect(h).toContain("di valore aggiornato del contratto");
  });
  it("oltre il valore del contratto lo dice, invece di scrivere 0", () => {
    const h = html(contratto({ valore_contratto: 60_000 }));
    expect(h).toContain("Oltre il valore del contratto");
    expect(h).toContain("2.530,00");
  });
  it("senza valore resta sulle voci, come prima", () => {
    expect(html(contratto())).toContain("di voci del contratto");
  });
});

describe("le voci a misura nel documento del SAL di contratto (08/12/2026)", () => {
  const conMisure = (vociAMisura: Record<string, { quantita: number | null; unita: string | null }> | null) =>
    buildSalHtml({ ...sal, importo_totale: totale }, { description: "Appalto scuole", order_code: "C-014", total_amount: 0 },
      azienda, null, "DEMO", 44_896, contratto(), { vociAMisura });
  const riga = (h: string, testo: string) => h.slice(h.indexOf(testo), h.indexOf("</tr>", h.indexOf(testo)));

  it("dicono «a misura» e la quantità, non un importo di contratto e il 100%", () => {
    const r = riga(conMisure({ v1: { quantita: 70, unita: "m³" } }), "A.01 Scavo");
    expect(r).toContain("a misura");
    expect(r).toContain("70 m³");
    expect(r).not.toContain("100%");
    expect(r).toContain("630,00");  // l'importo a tutto il SAL resta
  });

  it("le voci ad avanzamento restano con importo e percentuale", () => {
    const r = riga(conMisure({ v1: { quantita: 70, unita: "m³" } }), "Ristrutturazione");
    expect(r).toContain("85.000,00");
    expect(r).toContain("70%");
  });

  it("con voci a misura il totale non somma importi di contratto e misure", () => {
    const h = conMisure({ v1: { quantita: 70, unita: "m³" } });
    expect(h).not.toContain("115.630,00");
    expect(h).toContain("Avanzamento o quantità");
  });

  it("senza il dato sulle misure il documento resta com'era", () => {
    expect(conMisure(null)).toContain("115.630,00");
  });
});

describe("il residuo con le voci a misura", () => {
  const doc = (valore: number | null) => buildSalHtml({ ...sal, importo_totale: totale }, { description: "Appalto scuole", order_code: "C-014", total_amount: 0 },
    azienda, null, "DEMO", 44_896, contratto({ valore_contratto: valore }), { vociAMisura: { v1: { quantita: 70, unita: "m³" } } });

  it("si misura sul valore del contratto", () => {
    expect(doc(200_000)).toMatch(/su 200\.000,00\s€ di valore aggiornato del contratto/);
  });

  it("senza il valore del contratto non si inventa", () => {
    expect(doc(null)).not.toContain("Resta da eseguire");
  });
});
